import "./helpers/mock-guard.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile, rm, stat, utimes } from "node:fs/promises";
import path from "node:path";
import { Redis } from "ioredis";
import { buildApp } from "../apps/api/src/app.js";
import { prisma } from "../core/db.js";
import { env } from "../core/env.js";
import { scrubSecrets, logJobEvent } from "../core/studio/job-logs.js";
import { heartbeatKey, readHeartbeat, writeHeartbeat } from "../core/studio/health.js";
import { backupDir, listBackups, pruneBackups } from "../core/studio/backup.js";
import { dryRunCleanup, executeCleanup, diskStats } from "../core/studio/maintenance.js";

/**
 * Uji offline keandalan & perawatan (Tahap F) — tanpa LLM berbayar:
 *   A) scrubSecrets: kunci/token disaring, teks normal utuh
 *   B) log per job: ditulis, dibaca via API, ikut terhapus (cascade)
 *   C) health: komponen lengkap; simulasi worker mati (heartbeat kadaluarsa)
 *      lalu pulih tanpa kehilangan data; gateway tidak membocorkan kunci
 *   D) backup: run + list + hapus + prune (dry-run & eksekusi); traversal 400
 *   E) cleanup: dry-run menemukan kandidat (final.mp4 tua + folder yatim),
 *      eksekusi hanya dengan confirm + signature dry-run yang cocok
 *      (tanpa signature 400, signature salah 409 tanpa menghapus apa pun),
 *      menghapus file + set finalVideoPath null
 * Fixture [TEST] dihapus di finally.
 */

const jobIds: string[] = [];
const fixtureFiles: string[] = [];

async function redisExec(fn: (r: Redis) => Promise<unknown>): Promise<void> {
  const r = new Redis(env.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 });
  try {
    await r.connect();
    await fn(r);
  } finally {
    r.disconnect();
  }
}

async function main() {
  console.log("=== Uji offline keandalan & perawatan (Tahap F) ===");
  let passed = 0;
  const ok = (label: string) => {
    passed++;
    console.log(`   [PASSED] ${label}`);
  };

  try {
    // ---- A) scrub -------------------------------------------------------------
    const scrubbed = scrubSecrets("request gagal dengan api_key=ABC123XYZ dan Authorization: Bearer eyJhbGci.eyJ9.sig, token: rahasia");
    assert.ok(!scrubbed.includes("ABC123XYZ"), "nilai api_key harus disaring");
    assert.ok(!scrubbed.includes("eyJhbGci"), "token JWT harus disaring");
    assert.ok(!/token:\s*rahasia/i.test(scrubbed), "token= harus disaring");
    assert.ok(scrubSecrets("pesan normal: job 1234 selesai") === "pesan normal: job 1234 selesai");
    const longTok = "A".repeat(48);
    assert.ok(!scrubSecrets(`id ${longTok} selesai`).includes(longTok), "token panjang >=40 char disaring");
    ok("scrubSecrets: api_key/bearer/token/token panjang disaring, teks normal utuh");

    // ---- B) log per job ---------------------------------------------------------
    const jobId = randomUUID();
    jobIds.push(jobId);
    await prisma.videoJob.create({
      data: { id: jobId, title: "[TEST] sistem job", topic: "topik uji sistem", state: "CREATED" },
    });
    await logJobEvent({ videoJobId: jobId, source: "api", message: "job dibuat (uji)" });
    await logJobEvent({ videoJobId: jobId, source: "batch", level: "error", message: `simulasi gagal api_key=XYZ987` });

    const app = buildApp({ enqueue: async () => ({ id: "unused" }) });
    let res = await app.inject({ method: "GET", url: `/videos/${jobId}/logs` });
    assert.equal(res.statusCode, 200);
    const logs = res.json().logs;
    assert.equal(logs.length, 2);
    assert.ok(!JSON.stringify(logs).includes("XYZ987"), "log tersimpan harus tersaring");
    assert.equal(logs[0].source, "batch", "urutan terbaru dulu");
    ok("log per job: tersaring + terbaca via GET /videos/:id/logs (terbaru dulu)");

    res = await app.inject({ method: "GET", url: `/videos/${randomUUID()}/logs` });
    assert.equal(res.statusCode, 404);
    ok("log job tak dikenal -> 404");

    // cascade diuji di akhir (setelah health) supaya job masih ada.

    // ---- C) health + simulasi worker mati --------------------------------------
    res = await app.inject({ method: "GET", url: "/studio/system/health" });
    assert.equal(res.statusCode, 200);
    const health = res.json();
    for (const key of ["api", "database", "redis", "agentWorker", "renderWorker", "gateway", "disk"]) {
      assert.ok(key in health.components, `komponen ${key} harus ada`);
    }
    assert.equal(health.components.database.ok, true);
    assert.equal(health.components.redis.ok, true);
    ok("health: semua komponen dilaporkan; database + redis sehat");

    // simulasi worker MATI: pastikan tidak ada heartbeat -> down/unknown
    await redisExec((r) => r.del(heartbeatKey("agent-worker")));
    res = await app.inject({ method: "GET", url: "/studio/system/health" });
    const agentDown = res.json().components.agentWorker;
    assert.notEqual(agentDown.ok, true);
    // pulih: worker menulis heartbeat lagi (tanpa kehilangan data apa pun)
    await writeHeartbeat("agent-worker");
    const beat = await readHeartbeat("agent-worker");
    assert.equal(beat.alive, true);
    res = await app.inject({ method: "GET", url: "/studio/system/health" });
    assert.equal(res.json().components.agentWorker.ok, true);
    ok("simulasi worker mati -> down/unknown, pulih setelah heartbeat kembali (data tetap utuh)");

    // gateway: status ada, dan TIDAK memuat nilai kunci apa pun
    const bodyStr = res.body;
    if (env.openaiApiKey) {
      assert.ok(!bodyStr.includes(env.openaiApiKey), "respons health tidak boleh memuat kunci");
    }
    assert.ok(typeof health.components.gateway.status === "string");
    ok("health gateway: dicek tanpa panggilan LLM berbayar dan tidak membocorkan kunci");

    // disk: angka masuk akal + peringatan mengikuti ambang env
    const disk = health.components.disk;
    assert.ok(disk.freeGb >= 0);
    assert.equal(disk.alert, disk.freeGb > 0 && disk.freeGb < env.studioDiskAlertFreeGb);
    const ds = await diskStats();
    assert.ok(ds.freeGb >= 0 && ds.totalGb >= 0);
    ok(`disk: ${ds.freeGb}/${ds.totalGb} GB bebas, ambang ${env.studioDiskAlertFreeGb} GB`);

    // ---- D) backup ---------------------------------------------------------------
    const bdir = backupDir();
    await mkdir(bdir, { recursive: true });
    res = await app.inject({ method: "POST", url: "/studio/system/backups/run" });
    assert.equal(res.statusCode, 200);
    const run = res.json();
    assert.match(run.backup.file, /^backup-.*\.json$/);
    const st = await stat(path.join(bdir, run.backup.file));
    assert.ok(st.isFile() && st.size > 0);
    const list = await listBackups();
    assert.ok(list.some((b) => b.file === run.backup.file));
    ok("backup: dibuat di storage/backups dan terdaftar");

    // prune: 2 file tiruan dengan mtime DIBUAT SANGAT LAMA (2020) supaya
    // pasti jadi kandidat terlama untuk prune keep=1. Asersi RELATIF
    // terhadap isi folder saat ini (bisa memuat backup asli pra-eksisting):
    // dry-run = semua kecuali TERBARU, tanpa menghapus; eksekusi menghapus
    // tepat kandidat yang sama; tersisa tepat 1 backup terbaru.
    const fake1 = path.join(bdir, "backup-20200101-000000.json");
    const fake2 = path.join(bdir, "backup-20200102-000000.json");
    await writeFile(fake1, "{}");
    await writeFile(fake2, "{}");
    const ancient = new Date("2020-01-02T00:00:00Z");
    await utimes(fake1, ancient, ancient);
    await utimes(fake2, ancient, ancient);
    fixtureFiles.push(fake1, fake2);
    const orderedBefore = (await listBackups()).map((b) => b.file); // urut terbaru dulu
    const expectedRemoved = orderedBefore.slice(1).sort();
    assert.ok(
      expectedRemoved.includes(path.basename(fake1)) && expectedRemoved.includes(path.basename(fake2)),
      "2 fixture lama harus jadi kandidat prune",
    );
    const dry = await pruneBackups(1, true);
    assert.deepEqual(dry.removed.sort(), expectedRemoved, "dry-run melaporkan semua kecuali terbaru, tanpa menghapus");
    assert.ok(await stat(fake1).then(() => true).catch(() => false), "dry-run tidak menghapus");
    const exec = await pruneBackups(1);
    assert.deepEqual(exec.removed.sort(), expectedRemoved, "eksekusi menghapus tepat kandidat yang sama");
    assert.ok(await stat(fake1).then(() => false).catch(() => true), "eksekusi menghapus kelebihan backup");
    assert.deepEqual(
      (await listBackups()).map((b) => b.file),
      [orderedBefore[0]],
      "eksekusi menyimpan N terakhir (tersisa tepat backup terbaru)",
    );
    fixtureFiles.splice(fixtureFiles.indexOf(fake1), 1);
    fixtureFiles.splice(fixtureFiles.indexOf(fake2), 1);
    ok("retensi backup: dry-run hanya melaporkan; eksekusi menyimpan N terakhir");

    res = await app.inject({ method: "DELETE", url: "/studio/system/backups/..%2Fevil.json" });
    assert.equal(res.statusCode, 400, "nama traversal ditolak");
    res = await app.inject({ method: "DELETE", url: `/studio/system/backups/${encodeURIComponent(run.backup.file)}` });
    assert.equal(res.statusCode, 200);
    ok("hapus backup: nama aman saja; traversal -> 400");

    // ---- E) cleanup (dry-run + eksekusi) ------------------------------------------
    const oldId = randomUUID();
    jobIds.push(oldId);
    const oldDir = path.join(env.storageRoot, "renders", oldId);
    await mkdir(oldDir, { recursive: true });
    const oldFinal = path.join(oldDir, "final.mp4");
    await writeFile(oldFinal, Buffer.alloc(128, 9));
    fixtureFiles.push(oldFinal);
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 3600 * 1000);
    await prisma.videoJob.create({
      data: { id: oldId, title: "[TEST] job tua", topic: "topik tua", state: "DONE", finalVideoPath: path.join("storage", "renders", oldId, "final.mp4"), createdAt: twoDaysAgo },
    });
    await prisma.videoJob.update({ where: { id: oldId }, data: { updatedAt: twoDaysAgo } });

    const orphanDir = path.join(env.storageRoot, "renders", randomUUID());
    await mkdir(orphanDir, { recursive: true });
    fixtureFiles.push(orphanDir);

    res = await app.inject({ method: "GET", url: "/studio/system/cleanup?olderThanDays=1&maxStorageGb=0" });
    assert.equal(res.statusCode, 200);
    const plan = res.json();
    const foundOld = plan.candidates.find((c: { videoJobId: string | null }) => c.videoJobId === oldId);
    assert.ok(foundOld, "final.mp4 job tua harus jadi kandidat");
    assert.ok(plan.candidates.some((c: { reason: string }) => c.reason.includes("yatim")), "folder yatim harus jadi kandidat");
    // Bisa ada LEBIH dari satu folder yatim pra-eksisting di storage —
    // asersi: (a) folder yatim milik fixture TERDETEKSI sebagai kandidat,
    // (b) SEMUA kandidat yatim memakai path di bawah renders root.
    const yatim = plan.candidates.filter((c: { reason: string }) => c.reason.includes("yatim"));
    assert.ok(yatim.length >= 1, "folder yatim harus jadi kandidat");
    const rendersRootResolved = path.resolve(env.storageRoot, "renders");
    assert.ok(
      yatim.some((c: { path: string }) => path.resolve(c.path) === path.resolve(orphanDir)),
      "folder yatim milik fixture terdeteksi sebagai kandidat",
    );
    assert.ok(
      yatim.every((c: { path: string }) => path.resolve(c.path).startsWith(rendersRootResolved + path.sep)),
      "kandidat folder yatim memakai path di bawah renders",
    );
    ok("dry-run cleanup: job tua + folder yatim terdeteksi, tanpa menghapus");

    res = await app.inject({ method: "POST", url: "/studio/system/cleanup", payload: { olderThanDays: 1, maxStorageGb: 0 } });
    assert.equal(res.statusCode, 400, "tanpa confirm: true harus ditolak");
    res = await app.inject({
      method: "POST",
      url: "/studio/system/cleanup",
      payload: { olderThanDays: 1, maxStorageGb: 0, confirm: true },
    });
    assert.equal(res.statusCode, 400, "tanpa signature dari dry-run harus ditolak (400)");

    // signature SALAH (rencana sudah tidak sama) -> 409, TIDAK ada yang dihapus
    res = await app.inject({
      method: "POST",
      url: "/studio/system/cleanup",
      payload: { olderThanDays: 1, maxStorageGb: 0, confirm: true, signature: "tidak-asli-000" },
    });
    assert.equal(res.statusCode, 409, "signature salah harus 409 tanpa menghapus apa pun");
    assert.ok(await stat(oldFinal).then(() => true).catch(() => false), "file TIDAK boleh terhapus saat signature salah");

    // signature BENAR dari dry-run GET terakhir -> eksekusi
    res = await app.inject({ method: "GET", url: "/studio/system/cleanup?olderThanDays=1&maxStorageGb=0" });
    assert.equal(res.statusCode, 200);
    const freshPlan = res.json();
    assert.ok(freshPlan.signature && freshPlan.signature.length >= 16, "dry-run harus menyertakan signature rencana");
    res = await app.inject({
      method: "POST",
      url: "/studio/system/cleanup",
      payload: { olderThanDays: freshPlan.olderThanDays, maxStorageGb: freshPlan.maxStorageGb, confirm: true, signature: freshPlan.signature },
    });
    assert.equal(res.statusCode, 200);
    const cleanRes = res.json().result;
    assert.ok(cleanRes.removedFiles >= 2, `minimal 2 item dihapus, dapat ${cleanRes.removedFiles}`);
    assert.ok(await stat(oldFinal).then(() => false).catch(() => true), "file final.mp4 terhapus");
    assert.ok(await stat(orphanDir).then(() => false).catch(() => true), "folder yatim terhapus");
    const jobAfter = await prisma.videoJob.findUniqueOrThrow({ where: { id: oldId } });
    assert.equal(jobAfter.finalVideoPath, null, "data job tetap, hanya artefak yang hilang");
    fixtureFiles.splice(fixtureFiles.indexOf(oldFinal), 1);
    fixtureFiles.splice(fixtureFiles.indexOf(orphanDir), 1);
    ok("eksekusi cleanup: signature wajib (400) / salah (409, tanpa hapus) / cocok -> file dihapus, finalVideoPath -> null (data tidak hilang)");

    // ---- B2) cascade log saat job dihapus ------------------------------------------
    res = await app.inject({ method: "DELETE", url: `/videos/${jobId}` });
    assert.equal(res.statusCode, 200);
    const logsLeft = await prisma.jobLog.count({ where: { videoJobId: jobId } });
    assert.equal(logsLeft, 0, "log ikut terhapus bersama job (cascade)");
    jobIds.splice(jobIds.indexOf(jobId), 1);
    ok("hapus job: job_logs ikut bersih (cascade)");

    await app.close();
    console.log(`=== Semua ${passed} kelompok uji keandalan & perawatan lolos ===`);
  } finally {
    if (jobIds.length) {
      await prisma.videoJob.deleteMany({ where: { id: { in: jobIds } } }).catch(() => undefined);
    }
    for (const f of fixtureFiles) {
      await rm(f, { recursive: true, force: true }).catch(() => undefined);
    }
    await redisExec((r) => r.del(heartbeatKey("agent-worker"))).catch(() => undefined);
    console.log("   (fixture [TEST] dihapus)");
  }
}

main()
  .then(async () => prisma.$disconnect())
  .catch(async (err) => {
    console.error("Uji keandalan & perawatan GAGAL:", err);
    await prisma.$disconnect().catch(() => undefined);
    process.exit(1);
  });
