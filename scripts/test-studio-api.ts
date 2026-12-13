import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { buildApp, BuildAppOptions } from "../apps/api/src/app.js";
import { prisma } from "../core/db.js";
import { env } from "../core/env.js";

/**
 * Offline test lapisan Studio (Tahap B). Tidak pernah menyentuh Redis
 * produksi: `enqueue` di-spy, jadi worker kontainer (yang mungkin live)
 * tidak mungkin memproses job apa pun selama test.
 *
 * Cakupan:
 *   1) UI statis dilayani (GET /)
 *   2) GET /studio/jobs — daftar + total biaya per job
 *   3) GET /studio/budget — dua pool dengan limit > 0
 *   4) POST /videos — 202 + enqueue terpanggil via spy (bukan Redis asli);
 *      body invalid -> 400
 *   5) GET /videos/:id/media — inline + ?dl=1 (attachment), 404 tanpa file,
 *      path traversal ditolak
 *   6) DELETE /videos/:id — baris + file terhapus, 404 saat diulang
 * Fixture [TEST] dihapus di finally.
 */

const uuidA = randomUUID();
const uuidB = randomUUID();

const rendersRoot = path.resolve(env.storageRoot, "renders");
const fixtureDir = path.join(rendersRoot, uuidA);
const fixtureVideo = path.join(fixtureDir, "final.mp4");
// 64 KB dummy "mp4" (isi tidak perlu didekode; cukup untuk stream test)
const FIXTURE_BYTES = Buffer.alloc(64 * 1024, 7);

async function main() {
  console.log("=== Uji offline lapisan Studio (Tahap B) ===");
  let passed = 0;
  const ok = (label: string) => {
    passed++;
    console.log(`   [PASSED] ${label}`);
  };

  const enqueueCalls: string[] = [];
  const buildOpts: BuildAppOptions = {
    enqueue: async (videoJobId: string) => {
      enqueueCalls.push(videoJobId);
      return { id: "spy" };
    },
  };
  const app = buildApp(buildOpts);

  try {
    // ---- Fixture ---------------------------------------------------------
    await mkdir(fixtureDir, { recursive: true });
    await writeFile(fixtureVideo, FIXTURE_BYTES);
    await prisma.videoJob.create({
      data: {
        id: uuidA,
        title: "[TEST] studio job A",
        topic: "topik uji studio A",
        state: "DONE",
        finalVideoPath: path.join("storage", "renders", uuidA, "final.mp4"),
      },
    });
    await prisma.videoJob.create({
      data: { id: uuidB, title: "[TEST] studio job B", topic: "topik uji studio B", state: "FAILED", errorMessage: "uji gagal" },
    });
    await prisma.scene.create({
      data: {
        videoJobId: uuidA,
        sceneIndex: 0,
        startSecond: 0,
        endSecond: 4,
        visualDirection: "uji",
        voiceOver: "kalimat uji scene satu",
        assetQuery: "uji",
      },
    });
    await prisma.costEvent.create({
      data: { videoJobId: uuidA, type: "LLM_GENERATION", budgetPool: "economy", unitsUsed: 100, costUsd: 0.0123 },
    });
    await prisma.costEvent.create({
      data: { videoJobId: uuidA, type: "RENDER", budgetPool: "economy", unitsUsed: 1, costUsd: 0.0007 },
    });

    // ---- 1) UI statis ------------------------------------------------------
    let res = await app.inject({ method: "GET", url: "/" });
    assert.equal(res.statusCode, 200);
    assert.match(res.headers["content-type"] as string, /text\/html/);
    assert.ok(res.body.includes("Vikey Studio"), "index.html harus berisi judul UI");
    ok("GET / menyajikan UI statis (HTML berisi 'Vikey Studio')");

    res = await app.inject({ method: "GET", url: "/static/style.css" });
    assert.equal(res.statusCode, 200);
    assert.match(res.headers["content-type"] as string, /text\/css/);
    ok("GET /static/style.css menyajikan CSS");

    res = await app.inject({ method: "GET", url: "/static/..%2F..%2F.env.example" });
    assert.ok([403, 404].includes(res.statusCode), `traversal harus ditolak, dapat ${res.statusCode}`);
    ok("path traversal pada /static/* ditolak");

    // ---- 2) Daftar job -----------------------------------------------------
    res = await app.inject({ method: "GET", url: "/studio/jobs" });
    assert.equal(res.statusCode, 200);
    const list = res.json();
    const jobA = list.jobs.find((j: any) => j.id === uuidA);
    assert.ok(jobA, "job A harus ada di daftar");
    assert.equal(jobA.state, "DONE");
    assert.ok(jobA.hasVideo, "job A DONE dengan finalVideoPath harus hasVideo");
    assert.equal(jobA.costUsd, 0.013, `total biaya job A harus 0.013, dapat ${jobA.costUsd}`);
    ok("GET /studio/jobs: daftar + total biaya per job benar");

    // ---- 3) Budget ---------------------------------------------------------
    res = await app.inject({ method: "GET", url: "/studio/budget" });
    assert.equal(res.statusCode, 200);
    const budget = res.json();
    assert.deepEqual(
      budget.pools.map((p: any) => p.pool).sort(),
      ["economy", "premium"],
    );
    assert.ok(budget.pools.every((p: any) => p.limitUsd > 0), "semua pool harus punya limit > 0");
    assert.ok(budget.pools.every((p: any) => p.spentUsd >= 0 && p.remainingUsd >= 0));
    ok("GET /studio/budget: dua pool (economy/premium) dengan limit, terpakai, sisa");

    // ---- 4) POST /videos dengan enqueue spy --------------------------------
    enqueueCalls.length = 0;
    res = await app.inject({
      method: "POST",
      url: "/videos",
      payload: { title: "[TEST] studio job C", duration: "auto" },
    });
    assert.equal(res.statusCode, 202);
    const created = res.json();
    assert.ok(created.id, "POST harus mengembalikan id");
    assert.equal(created.state, "CREATED");
    assert.equal(enqueueCalls.length, 1, "enqueue (spy) harus terpanggil tepat 1x");
    assert.equal(enqueueCalls[0], created.id);
    const rowC = await prisma.videoJob.findUnique({ where: { id: created.id } });
    assert.ok(rowC && rowC.topic === "[TEST] studio job C", "topic harus fallback ke title");
    ok("POST /videos: 202, job CREATED, enqueue via spy (Redis produksi tidak disentuh)");

    res = await app.inject({ method: "POST", url: "/videos", payload: { audience: "tanpa judul" } });
    assert.equal(res.statusCode, 400);
    assert.equal(enqueueCalls.length, 1, "payload invalid tidak boleh enqueue");
    ok("POST /videos: body invalid -> 400 tanpa enqueue");

    // ---- 5) Media ----------------------------------------------------------
    res = await app.inject({ method: "GET", url: `/videos/${uuidA}/media` });
    assert.equal(res.statusCode, 200);
    assert.match(res.headers["content-type"] as string, /video\/mp4/);
    assert.equal(Number(res.headers["content-length"]), FIXTURE_BYTES.length);
    assert.match(res.headers["content-disposition"] as string, /inline/);
    assert.equal(res.rawPayload?.length, FIXTURE_BYTES.length);
    ok("GET /videos/:id/media: stream final.mp4 inline dengan ukuran benar");

    res = await app.inject({ method: "GET", url: `/videos/${uuidA}/media?dl=1` });
    assert.equal(res.statusCode, 200);
    assert.match(res.headers["content-disposition"] as string, /attachment/);
    ok("GET /videos/:id/media?dl=1: disposition attachment (unduh)");

    res = await app.inject({ method: "GET", url: `/videos/${uuidB}/media` });
    assert.equal(res.statusCode, 404);
    ok("job tanpa file video -> 404");

    // Traversal: DB diubah ke path di luar renders root -> harus ditolak.
    await prisma.videoJob.update({
      where: { id: uuidB },
      data: { finalVideoPath: "../../package.json", state: "DONE" },
    });
    res = await app.inject({ method: "GET", url: `/videos/${uuidB}/media` });
    assert.equal(res.statusCode, 404, "path di luar renders root tidak boleh dilayani");
    ok("guard path traversal: hanya final.mp4 di bawah renders root yang dilayani");

    // ---- 6) DELETE ---------------------------------------------------------
    res = await app.inject({ method: "DELETE", url: `/videos/${uuidA}` });
    assert.equal(res.statusCode, 200);
    const gone = await prisma.videoJob.findUnique({ where: { id: uuidA } });
    assert.equal(gone, null, "job A harus terhapus dari DB");
    const scenesLeft = await prisma.scene.count({ where: { videoJobId: uuidA } });
    assert.equal(scenesLeft, 0, "scene harus ikut terhapus (cascade)");
    res = await app.inject({ method: "DELETE", url: `/videos/${uuidA}` });
    assert.equal(res.statusCode, 404);
    ok("DELETE /videos/:id: job + scene terhapus (cascade), ulang -> 404");

    console.log(`=== Semua ${passed} kelompok uji Studio API lolos ===`);
  } finally {
    // ---- Cleanup fixture ---------------------------------------------------
    await prisma.videoJob.deleteMany({ where: { id: { in: [uuidA, uuidB] } } });
    const createdNow = await prisma.videoJob.findFirst({
      where: { title: "[TEST] studio job C" },
      select: { id: true },
    });
    if (createdNow) await prisma.videoJob.delete({ where: { id: createdNow.id } }).catch(() => undefined);
    await rm(fixtureDir, { recursive: true, force: true }).catch(() => undefined);
    await app.close();
    console.log("   (fixture [TEST] dihapus)");
  }

  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error("Uji Studio API GAGAL:", err);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
