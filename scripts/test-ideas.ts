import "./helpers/mock-guard.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { buildApp } from "../apps/api/src/app.js";
import {
  buildIdeasPrompt,
  generateIdeas,
  normalizeIdeaTopic,
  parseIdeasOutput,
  processIdeaRequest,
  flagDuplicates,
} from "../core/studio/ideas.js";
import { mockGenerate } from "../providers/common/mock-generator.js";
import { prisma } from "../core/db.js";

/**
 * Uji offline pembuat ide topik (Tahap D) — SEMUA mock, tidak pernah
 * menyentuh Redis produksi maupun LLM berbayar:
 *   - enqueue ide -> spy (routes/ideas lewat BuildAppOptions.enqueueIdea)
 *   - LLM -> fungsi palsu + mock generator lokal (USE_MOCK_PROVIDERS=true)
 *
 * Cakupan:
 *   A) normalisasi + flag duplikat (dasar UI "sudah ada")
 *   B) prompt builder memuat marker mock + instruksi jumlah
 *   C) parser: {"topics":[...]}, array polos, trim, dedup, limit, skema salah
 *   D) mock generator lokal menghasilkan JSON yang lolos parser (jalur offline)
 *   E) API: POST /studio/ideas 202 + spy, validasi 400; GET detail + duplikat;
 *      DELETE; GET daftar
 *   F) processIdeaRequest: sukses (DONE), LLM error (FAILED), WAITING_BUDGET
 *      (FAILED dengan pesan ramah), request hilang (tidak meledak)
 * Fixture [TEST] dihapus di finally.
 */

const requestIds: string[] = [];
const jobIds: string[] = [];

const fakeAiOk = async (req: { prompt: string }) => {
  const niche = /niche:\s*([^\n]+)/i.exec(req.prompt)?.[1]?.trim().replace(/\.+$/, "") ?? "uji";
  return {
    text: JSON.stringify({
      topics: Array.from({ length: 20 }, (_, i) => `Ide ${niche} nomor ${i + 1} untuk uji`),
    }),
    provider: "mock",
    model: "mock-model",
    tier: "economy" as const,
  };
};

async function main() {
  console.log("=== Uji offline pembuat ide topik (Tahap D) ===");
  let passed = 0;
  const ok = (label: string) => {
    passed++;
    console.log(`   [PASSED] ${label}`);
  };

  try {
    // ---- A) normalisasi + duplikat ----------------------------------------
    assert.equal(normalizeIdeaTopic("  3 MANFAAT   tidur Cukup! "), "3 manfaat tidur cukup");
    assert.deepEqual(
      flagDuplicates(
        ["Kota terbesar di Indonesia?", "topik baru"],
        ["manakah kota terbesar di indonesia", "kota terbesar di indonesia"],
      ),
      [true, false],
      "kecocokan persis setelah normalisasi",
    );
    ok("normalisasi + flagDuplicates: duplikat tertandai, bukan dibuang diam-diam");

    // ---- B) prompt ---------------------------------------------------------
    const prompt = buildIdeasPrompt("keuangan UMKM", "pemilik toko", 20);
    assert.ok(prompt.includes('"topics"'), "marker mock harus ada");
    assert.ok(prompt.includes("EXACTLY 20") && prompt.includes("Niche: keuangan UMKM.") && prompt.includes("pemilik toko"));
    ok("buildIdeasPrompt: marker mock + niche + audiens + jumlah tercantum");

    // ---- C) parser ----------------------------------------------------------
    const p1 = parseIdeasOutput(JSON.stringify({ topics: [" A  b ", "A b", "x".repeat(301), ""] }), 20);
    assert.deepEqual(p1, ["A b"], "trim + dedup + buang kosong");
    const p2 = parseIdeasOutput(JSON.stringify(["satu di sini", "dua di sana"]), 20);
    assert.equal(p2.length, 2, "array polos diterima");
    const p3 = parseIdeasOutput(JSON.stringify({ topics: Array.from({ length: 40 }, (_, i) => `t${i}`) }), 20);
    assert.equal(p3.length, 20, "limit jumlah dihormati");
    assert.throws(() => parseIdeasOutput("bukan json"), /bukan JSON/);
    assert.throws(() => parseIdeasOutput(JSON.stringify({ salah: true })), /tidak sesuai skema/);
    ok("parseIdeasOutput: dua bentuk diterima, dedup/limit/skema salah tertangani");

    // ---- D) mock generator lokal --------------------------------------------
    const mockText = mockGenerate({ model: "m", prompt, jsonMode: true }).text;
    const mockTopics = parseIdeasOutput(mockText, 20);
    assert.ok(mockTopics.length >= 5, "mock harus menghasilkan cukup topik");
    assert.ok(mockTopics.every((t) => t.toLowerCase().includes("keuangan umkm".split(" ")[0]) || t.length > 3));
    ok(`mock generator (USE_MOCK_PROVIDERS) menghasilkan ${mockTopics.length} topik yang lolos parser`);

    const gen = await generateIdeas({ niche: "keuangan UMKM", audience: null, count: 20 }, fakeAiOk);
    assert.equal(gen.topics.length, 20);
    assert.equal(gen.model, "mock-model");
    ok("generateIdeas: injeksi LLM palsu berfungsi (tanpa panggilan berbayar)");

    // ---- E) API --------------------------------------------------------------
    const ideaCalls: string[] = [];
    const videoCalls: string[] = [];
    const app = buildApp({
      enqueueIdea: async (requestId) => { ideaCalls.push(requestId); return { id: "spy" }; },
      enqueue: async (videoJobId) => { videoCalls.push(videoJobId); return { id: "spy" }; },
    });

    let res = await app.inject({
      method: "POST",
      url: "/studio/ideas",
      payload: { niche: "  tanaman hias  ", audience: "pemula", count: 20 },
    });
    assert.equal(res.statusCode, 202);
    const created = res.json();
    requestIds.push(created.id);
    assert.deepEqual(ideaCalls, [created.id], "enqueue ide via spy tepat 1x");
    const row = await prisma.studioIdeaRequest.findUniqueOrThrow({ where: { id: created.id } });
    assert.equal(row.status, "PENDING");
    assert.equal(row.niche, "tanaman hias");
    assert.equal(row.requestedCount, 20);
    ok("POST /studio/ideas: 202, baris PENDING, enqueue via spy");

    res = await app.inject({ method: "POST", url: "/studio/ideas", payload: { niche: "ab" } });
    assert.equal(res.statusCode, 400, "niche terlalu pendek ditolak");
    res = await app.inject({ method: "POST", url: "/studio/ideas", payload: { niche: "sah", count: 99 } });
    assert.equal(res.statusCode, 400, "count di luar rentang ditolak");
    res = await app.inject({ method: "POST", url: "/studio/ideas", payload: {} });
    assert.equal(res.statusCode, 400);
    assert.equal(ideaCalls.length, 1, "payload invalid tidak boleh enqueue");
    ok("validasi POST: niche/count ditolak tanpa enqueue");

    // jalankan prosesor dengan LLM palsu, lalu cek detail + duplikat
    await processIdeaRequest(created.id, fakeAiOk);
    const afterRun = await prisma.studioIdeaRequest.findUniqueOrThrow({ where: { id: created.id } });
    assert.equal(afterRun.status, "DONE");
    assert.ok(afterRun.modelUsed === "mock-model");

    // job existing dengan topik yang sama (fixture) -> duplikat tertandai
    const dupJob = await prisma.videoJob.create({
      data: { id: randomUUID(), title: "[TEST] ide dup", topic: "Ide tanaman hias nomor 1 untuk uji", state: "DONE" },
    });
    jobIds.push(dupJob.id);

    res = await app.inject({ method: "GET", url: `/studio/ideas/${created.id}` });
    assert.equal(res.statusCode, 200);
    const detail = res.json();
    assert.equal(detail.status, "DONE");
    assert.equal(detail.ideas.length, 20);
    assert.equal(detail.ideas[0].duplicate, true, "topik yang sama dengan job existing tertandai");
    assert.equal(detail.ideas[1].duplicate, false);
    ok("GET /studio/ideas/:id: DONE + penanda duplikat vs job existing");

    res = await app.inject({ method: "GET", url: "/studio/ideas" });
    assert.equal(res.statusCode, 200);
    assert.ok(res.json().requests.some((r: { id: string }) => r.id === created.id));
    ok("GET /studio/ideas: daftar memuat permintaan");

    res = await app.inject({ method: "DELETE", url: `/studio/ideas/${created.id}` });
    assert.equal(res.statusCode, 200);
    assert.equal(await prisma.studioIdeaRequest.findUnique({ where: { id: created.id } }), null);
    requestIds.splice(requestIds.indexOf(created.id), 1);
    ok("DELETE /studio/ideas/:id: riwayat terhapus");

    res = await app.inject({ method: "GET", url: `/studio/ideas/${randomUUID()}` });
    assert.equal(res.statusCode, 404);
    ok("GET ide tak dikenal -> 404");

    // ---- F) processIdeaRequest: jalur gagal ----------------------------------
    const failId = randomUUID();
    requestIds.push(failId);
    await prisma.studioIdeaRequest.create({
      data: { id: failId, niche: "niche gagal", requestedCount: 20 },
    });
    await processIdeaRequest(failId, async () => { throw new Error("LLM meledak (simulasi)"); });
    const failed = await prisma.studioIdeaRequest.findUniqueOrThrow({ where: { id: failId } });
    assert.equal(failed.status, "FAILED");
    assert.match(failed.errorMessage ?? "", /LLM meledak/);
    ok("LLM error -> FAILED dengan pesan penyebab");

    const budgetId = randomUUID();
    requestIds.push(budgetId);
    await prisma.studioIdeaRequest.create({
      data: { id: budgetId, niche: "niche budget", requestedCount: 20 },
    });
    const budgetErr = new Error("WAITING_BUDGET") as Error & { code?: string };
    budgetErr.code = "WAITING_BUDGET";
    await processIdeaRequest(budgetId, async () => { throw budgetErr; });
    const budgetRow = await prisma.studioIdeaRequest.findUniqueOrThrow({ where: { id: budgetId } });
    assert.equal(budgetRow.status, "FAILED");
    assert.match(budgetRow.errorMessage ?? "", /budget harian habis/);
    ok("WAITING_BUDGET -> FAILED dengan pesan ramah");

    await processIdeaRequest(randomUUID(), fakeAiOk); // id tak dikenal: tidak meledak
    ok("request id tak dikenal di-skip tanpa error");

    console.log(`=== Semua ${passed} kelompok uji ide topik lolos ===`);
  } finally {
    // ---- Cleanup fixture ----------------------------------------------------
    if (requestIds.length) {
      await prisma.studioIdeaRequest.deleteMany({ where: { id: { in: requestIds } } });
    }
    if (jobIds.length) {
      await prisma.videoJob.deleteMany({ where: { id: { in: jobIds } } });
    }
    console.log("   (fixture [TEST] dihapus)");
  }
}

main()
  .then(async () => prisma.$disconnect())
  .catch(async (err) => {
    console.error("Uji ide topik GAGAL:", err);
    await prisma.$disconnect().catch(() => undefined);
    process.exit(1);
  });
