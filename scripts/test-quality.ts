import "./helpers/mock-guard.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { buildApp } from "../apps/api/src/app.js";
import { prisma } from "../core/db.js";
import { rateJob } from "../core/studio/quality.js";

/**
 * Uji offline umpan balik kualitas (Tahap G) — Fastify inject + Prisma
 * sungguhan, TANPA LLM berbayar (tidak ada panggilan provider):
 *   A) job tak dikenal -> 404
 *   B) job belum DONE: canRate false, PUT -> 409
 *   C) validasi: rating 0/6/2.5/"4" -> 400; catatan > 500 -> 400
 *   D) versi diambil dari AgentOutput agent "script" isValid TERBARU
 *      (output isValid:false dan agent lain diabaikan)
 *   E) simpan + ubah + snapshot versi/preset TIDAK ditimpa
 *   F) ringkasan /studio/quality: per versi & per preset, best/lowSample,
 *      confidence clear
 *   G) hapus video -> rating tetap dengan videoJobId NULL (SET NULL)
 * Fixture [TEST] dihapus di finally.
 */

const jobIds: string[] = [];

async function makeJob(opts: { state: "CREATED" | "DONE"; presetKey?: string; title: string }): Promise<string> {
  const id = randomUUID();
  jobIds.push(id);
  await prisma.videoJob.create({
    data: {
      id,
      title: opts.title,
      topic: "topik uji kualitas",
      state: opts.state,
      stylePresetKey: opts.presetKey ?? null,
    },
  });
  return id;
}

/** AgentOutput agent "script" (atau agent lain) dengan versi tertentu. */
async function addAgentOutput(opts: {
  videoJobId: string;
  agentName: string;
  workflowVersion: string;
  promptVersion: string;
  schemaVersion: string;
  isValid: boolean;
}): Promise<void> {
  const taskHash = randomUUID().replace(/-/g, "");
  const task = await prisma.agentTask.create({
    data: { videoJobId: opts.videoJobId, agentName: opts.agentName, taskHash },
  });
  await prisma.agentOutput.create({
    data: {
      agentTaskId: task.id,
      taskHash,
      attemptNumber: 1,
      workflowVersion: opts.workflowVersion,
      promptVersion: opts.promptVersion,
      modelVersion: "mock/test",
      schemaVersion: opts.schemaVersion,
      outputJson: {},
      isValid: opts.isValid,
      errorMessage: opts.isValid ? null : "simulasi gagal",
    },
  });
}

async function main() {
  console.log("=== Uji offline umpan balik kualitas (Tahap G) ===");
  let passed = 0;
  const ok = (label: string) => {
    passed++;
    console.log(`   [PASSED] ${label}`);
  };

  const videoCalls: string[] = [];
  const app = buildApp({ enqueue: async (id) => { videoCalls.push(id); return { id: "spy" }; } });

  try {
    // ---- A) job tak dikenal -> 404 --------------------------------------------
    let res = await app.inject({ method: "GET", url: `/videos/${randomUUID()}/rating` });
    assert.equal(res.statusCode, 404);
    res = await app.inject({ method: "PUT", url: `/videos/${randomUUID()}/rating`, payload: { rating: 5 } });
    assert.equal(res.statusCode, 404);
    assert.equal(videoCalls.length, 0, "tidak ada job dibuat/enqueue oleh test ini");
    ok("job tak dikenal -> 404 (GET & PUT)");

    // ---- B) job belum DONE -> 409 ------------------------------------------------
    const youngJob = await makeJob({ state: "CREATED", title: "[TEST] belum done" });
    res = await app.inject({ method: "GET", url: `/videos/${youngJob}/rating` });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().rating, null);
    assert.equal(res.json().canRate, false);
    res = await app.inject({ method: "PUT", url: `/videos/${youngJob}/rating`, payload: { rating: 5 } });
    assert.equal(res.statusCode, 409, "rating hanya untuk job DONE");
    assert.equal(await prisma.videoRating.count({ where: { videoJobId: youngJob } }), 0);
    ok("job belum DONE: canRate false; PUT ditolak 409 tanpa menulis baris");

    // ---- C) validasi input ----------------------------------------------------
    const doneJob = await makeJob({ state: "DONE", title: "[TEST] done tanpa naskah", presetKey: "[TEST]senja" });
    for (const bad of [0, 6, 2.5, "4", null, undefined]) {
      res = await app.inject({ method: "PUT", url: `/videos/${doneJob}/rating`, payload: { rating: bad as unknown } });
      assert.equal(res.statusCode, 400, `rating ${JSON.stringify(bad)} harus 400`);
    }
    res = await app.inject({ method: "PUT", url: `/videos/${doneJob}/rating`, payload: { rating: 4, note: "x".repeat(501) } });
    assert.equal(res.statusCode, 400, "catatan > 500 karakter harus 400");
    assert.equal(await prisma.videoRating.count({ where: { videoJobId: doneJob } }), 0);
    ok("validasi: rating wajib bulat 1-5; catatan maks 500 (semua 400, tanpa baris ditulis)");

    // ---- D) versi dari AgentOutput script isValid TERBARU ------------------------
    const scriptedJob = await makeJob({ state: "DONE", title: "[TEST] done dengan naskah", presetKey: "[TEST]teks" });
    // output lama valid (harus terpilih karena lebih baru ditambahkan terakhir)
    await addAgentOutput({ videoJobId: scriptedJob, agentName: "script", workflowVersion: "v7.7", promptVersion: "script-v1", schemaVersion: "1.0", isValid: true });
    await new Promise((r) => setTimeout(r, 5));
    // output terbaru TIDAK valid -> diabaikan
    await addAgentOutput({ videoJobId: scriptedJob, agentName: "script", workflowVersion: "v8.8", promptVersion: "script-v9", schemaVersion: "9.9", isValid: false });
    // agent lain (planner) -> diabaikan
    await addAgentOutput({ videoJobId: scriptedJob, agentName: "planner", workflowVersion: "v6.6", promptVersion: "plan-v1", schemaVersion: "1.0", isValid: true });

    res = await app.inject({ method: "GET", url: `/videos/${scriptedJob}/rating` });
    assert.equal(res.statusCode, 200);
    const info = res.json();
    assert.equal(info.canRate, true);
    assert.equal(info.rating, null);
    assert.equal(info.versions.workflowVersion, "v7.7", "versi dari AgentOutput script isValid=true");
    assert.equal(info.versions.promptVersion, "script-v1");
    assert.equal(info.versions.schemaVersion, "1.0");
    assert.equal(info.presetKey, "[TEST]teks");

    // job DONE tanpa naskah -> label "tidak diketahui", tetap bisa dinilai
    res = await app.inject({ method: "GET", url: `/videos/${doneJob}/rating` });
    assert.equal(res.json().versions.workflowVersion, "tidak diketahui");
    ok("versi diambil dari AgentOutput 'script' tervalid terbaru; tanpa naskah -> tidak diketahui");

    // ---- E) simpan + ubah + snapshot tetap -----------------------------------------
    res = await app.inject({ method: "PUT", url: `/videos/${scriptedJob}/rating`, payload: { rating: 4, note: "bagus, naskah flow-nya enak" } });
    assert.equal(res.statusCode, 200);
    let body = res.json();
    assert.equal(body.created, true);
    assert.equal(body.rating, 4);
    const row1 = await prisma.videoRating.findUniqueOrThrow({ where: { videoJobId: scriptedJob } });
    assert.equal(row1.workflowVersion, "v7.7");
    assert.equal(row1.presetKey, "[TEST]teks");

    res = await app.inject({ method: "PUT", url: `/videos/${scriptedJob}/rating`, payload: { rating: 2, note: " setelah dipikir lagi kurang tajam " } });
    assert.equal(res.statusCode, 200);
    body = res.json();
    assert.equal(body.created, false, "rating kedua = update, bukan create");
    assert.equal(body.rating, 2);
    assert.equal(body.note, "setelah dipikir lagi kurang tajam", "catatan dipangkas");
    const row2 = await prisma.videoRating.findUniqueOrThrow({ where: { videoJobId: scriptedJob } });
    assert.equal(row2.id, row1.id, "tetap satu baris (upsert)");
    assert.equal(row2.rating, 2);
    assert.equal(row2.workflowVersion, "v7.7", "snapshot versi TIDAK ditimpa saat update");
    assert.equal(row2.presetKey, "[TEST]teks", "snapshot preset TIDAK ditimpa saat update");

    // GET mencerminkan rating tersimpan
    res = await app.inject({ method: "GET", url: `/videos/${scriptedJob}/rating` });
    assert.equal(res.json().rating.rating, 2);
    assert.equal(res.json().rating.note, "setelah dipikir lagi kurang tajam");
    ok("simpan -> created; ubah -> update baris sama; snapshot versi/preset tetap");

    // ---- F) ringkasan /studio/quality ----------------------------------------------
    const summaryBefore = (await app.inject({ method: "GET", url: "/studio/quality" })).json();
    const totalBefore = summaryBefore.total;

    // grup versi A: 5 rating semua 5 (preset [TEST]P1); grup B: 5 rating semua 3
    // (preset [TEST]P2); grup C: 1 rating 5 (sampel kecil)
    for (let i = 0; i < 5; i++) {
      const jid = await makeJob({ state: "DONE", title: `[TEST] grup A ${i}`, presetKey: "[TEST]P1" });
      await addAgentOutput({ videoJobId: jid, agentName: "script", workflowVersion: "ujiA", promptVersion: "pa", schemaVersion: "sa", isValid: true });
      await rateJob(jid, 5, null);
    }
    for (let i = 0; i < 5; i++) {
      const jid = await makeJob({ state: "DONE", title: `[TEST] grup B ${i}`, presetKey: "[TEST]P2" });
      await addAgentOutput({ videoJobId: jid, agentName: "script", workflowVersion: "ujiB", promptVersion: "pb", schemaVersion: "sb", isValid: true });
      await rateJob(jid, 3, null);
    }
    {
      const jid = await makeJob({ state: "DONE", title: "[TEST] grup C (kecil)", presetKey: null });
      await addAgentOutput({ videoJobId: jid, agentName: "script", workflowVersion: "ujiC", promptVersion: "pc", schemaVersion: "sc", isValid: true });
      await rateJob(jid, 5, null);
    }

    res = await app.inject({ method: "GET", url: "/studio/quality" });
    assert.equal(res.statusCode, 200);
    const q = res.json();
    assert.equal(q.total, totalBefore + 11, "total bertambah tepat 11 (5+5+1)");
    assert.equal(q.byVersion.groups.find((g: { group: string }) => g.group.startsWith("ujiA"))?.best, true, "ujiA best (avg 5, n=5)");
    assert.equal(q.byVersion.groups.find((g: { group: string }) => g.group.startsWith("ujiB"))?.best, false);
    const ujiC = q.byVersion.groups.find((g: { group: string }) => g.group.startsWith("ujiC"));
    assert.equal(ujiC?.lowSample, true, "ujiC (n=1) lowSample, tak pernah best");
    assert.equal(ujiC?.best, false);
    assert.equal(ujiC?.avg, 5);
    assert.equal(q.byVersion.confidence, "clear", "CI ujiA [5,5] vs ujiB [3,3] terpisah");
    assert.equal(q.byPreset.groups.find((g: { group: string }) => g.group === "[TEST]P1")?.best, true, "per preset: P1 best");
    assert.equal(q.byPreset.groups.find((g: { group: string }) => g.group === "[TEST]P2")?.avg, 3);
    assert.ok(q.avgOverall !== null);
    ok("ringkasan /studio/quality: per versi & per preset, best/lowSample, confidence clear");

    // ---- G) hapus video -> rating tetap (videoJobId NULL) -----------------------------
    const totalWithRating = (await app.inject({ method: "GET", url: "/studio/quality" })).json().total;
    await prisma.videoJob.delete({ where: { id: scriptedJob } });
    jobIds.splice(jobIds.indexOf(scriptedJob), 1);
    const orphan = await prisma.videoRating.findUnique({ where: { id: row1.id } });
    assert.ok(orphan, "rating TETAP ada setelah video dihapus");
    assert.equal(orphan!.videoJobId, null, "video_job_id menjadi NULL (SET NULL)");
    assert.equal(orphan!.rating, 2, "nilai rating tetap");
    assert.equal(orphan!.workflowVersion, "v7.7", "snapshot versi tetap");
    const totalAfterDelete = (await app.inject({ method: "GET", url: "/studio/quality" })).json().total;
    assert.equal(totalAfterDelete, totalWithRating, "rating yatim tetap terhitung di statistik");
    ok("hapus video -> rating bertahan dengan videoJobId NULL dan tetap terhitung");

    await app.close();
    console.log(`=== Semua ${passed} kelompok uji umpan balik kualitas lolos ===`);
  } finally {
    // rating fixture: milik job fixture, atau sudah yatim dengan snapshot
    // versi khas test (ujiA/ujiB/ujiC/v7.7 tidak dipakai data nyata)
    await prisma.videoRating.deleteMany({
      where: {
        OR: [
          { videoJobId: { in: jobIds } },
          { workflowVersion: { in: ["ujiA", "ujiB", "ujiC", "v7.7"] } },
        ],
      },
    }).catch(() => undefined);
    if (jobIds.length) {
      await prisma.videoJob.deleteMany({ where: { id: { in: jobIds } } }).catch(() => undefined);
    }
    console.log("   (fixture [TEST] dihapus)");
  }
}

main()
  .then(async () => prisma.$disconnect())
  .catch(async (err) => {
    console.error("Uji umpan balik kualitas GAGAL:", err);
    await prisma.$disconnect().catch(() => undefined);
    process.exit(1);
  });
