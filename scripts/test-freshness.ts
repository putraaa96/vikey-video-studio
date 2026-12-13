/**
 * Fase 3 — isolasi per-beat + semantic freshness gate.
 *   npx tsx scripts/test-freshness.ts   (murni + DB; jalankan di container)
 *
 * (a) scriptBeatHash berubah saat teks beat berubah; stabil untuk teks sama.
 * (b) matrix SEMANTIC_STALE.
 * (c) staleScenes mendeteksi scene basi; legacy (null) dikecualikan.
 * (d) commit v1 menyimpan scriptBeatHash+pattern; scene ikut ter-update.
 * (e) teks beat berubah tapi concept+pattern identik -> SEMANTIC_STALE.
 * (f) pola berbeda -> lolos; versi tanpa freshness -> legacy null.
 * Fixture [TEST] dihapus di finally.
 */
import "./helpers/mock-guard.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prisma } from "../core/db.js";
import { scriptBeatHashOf, isSemanticallyStale, staleScenes, extractConcept, type FreshnessRef } from "../core/storyboard/freshness.js";
import { commitStoryboardVersion } from "../core/storyboard/commit.js";
import { StyleBibleSchema, VoiceAssetSchema, StoryboardSchema } from "../core/storyboard/schema.js";
import { createFontkitMetrics, loadStoryboardFonts } from "../core/storyboard/font-metrics.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const json = async (p: string) => JSON.parse(await readFile(path.join(root, p), "utf8"));

let passed = 0;
const ok = (label: string) => { passed++; console.log(`   [PASSED] ${label}`); };

function pureChecks() {
  const h = scriptBeatHashOf(2, "Konten ramai, tapi calon pembeli cuma lewat.");
  assert.equal(h, scriptBeatHashOf(2, "Konten ramai, tapi calon pembeli cuma lewat."));
  assert.notEqual(h, scriptBeatHashOf(2, "Konten edukasi datangkan pengunjung."));
  assert.notEqual(h, scriptBeatHashOf(3, "Konten ramai, tapi calon pembeli cuma lewat."));
  ok("(a) scriptBeatHash: stabil utk teks sama; berubah utk teks/index beda");

  const ref = (scriptBeatHash: string, pattern: string, noun: string, verb: string | null): FreshnessRef => ({ scriptBeatHash, pattern, concept: { noun, verb } });
  assert.equal(isSemanticallyStale(null, ref(h, "statement", "konten", null)), false, "tanpa prev");
  assert.equal(isSemanticallyStale(ref(h, "statement", "konten", null), ref(h, "statement", "konten", null)), false, "teks sama");
  assert.equal(isSemanticallyStale(ref(scriptBeatHashOf(0, "teks lama"), "statement", "konten", null), ref(h, "statement", "konten", null)), true, "teks beda, visual identik");
  assert.equal(isSemanticallyStale(ref(scriptBeatHashOf(0, "teks lama"), "checklist", "konten", null), ref(h, "statement", "konten", null)), false, "pola beda");
  assert.equal(isSemanticallyStale(ref(scriptBeatHashOf(0, "teks lama"), "statement", "pengunjung", null), ref(h, "statement", "konten", null)), false, "noun beda");
  assert.equal(isSemanticallyStale(ref(scriptBeatHashOf(0, "teks lama"), "statement", "konten", "lewat"), ref(h, "statement", "konten", null)), false, "verb beda");
  assert.equal(isSemanticallyStale({ scriptBeatHash: null, pattern: "statement", concept: { noun: "konten", verb: null } }, ref(h, "statement", "konten", null)), false, "prev legacy (null hash)");
  ok("(b) matrix SEMANTIC_STALE: hanya teks-beda + noun/verb/pola identik yang stale");

  assert.deepEqual(
    staleScenes([
      { sceneIndex: 0, voiceOver: "teks A", scriptBeatHash: scriptBeatHashOf(0, "teks A") },
      { sceneIndex: 1, voiceOver: "teks baru", scriptBeatHash: scriptBeatHashOf(1, "teks lama") },
      { sceneIndex: 2, voiceOver: "teks C", scriptBeatHash: null },
    ]),
    [1],
  );
  ok("(c) staleScenes: scene basi terdeteksi; legacy (null) dikecualikan");

  assert.deepEqual(extractConcept({ concept: { noun: "konten", verb: "lewat" } }), { noun: "konten", verb: "lewat" });
  assert.equal(extractConcept({}), null);
  ok("(d) extractConcept dari intentJson");
}

async function dbChecks() {
  const jobId = randomUUID();
  const bible = StyleBibleSchema.parse(await json("core/storyboard/style-bible.example.json"));
  await loadStoryboardFonts(bible);
  const metrics = createFontkitMetrics(bible);
  const voice = VoiceAssetSchema.parse(await json("core/storyboard/voice-tokens.example.json"));
  const source = StoryboardSchema.parse(await json("core/storyboard/beat-03.example.json"));

  const voA = source.beat.vo;
  const voB = voA + " (revisi)";
  const hashA = scriptBeatHashOf(1, voA);
  const hashB = scriptBeatHashOf(1, voB);
  const concept = extractConcept(source);
  assert.ok(concept, "fixture beat-03 harus punya concept");

  await prisma.videoJob.create({ data: { id: jobId, title: "[TEST] freshness", topic: `topik ${jobId}`, state: "CREATED" } });
  const scene = await prisma.scene.create({
    data: { videoJobId: jobId, sceneIndex: 1, startSecond: 1, endSecond: 2, visualDirection: "uji", voiceOver: voA, assetQuery: "uji" },
  });

  try {
    const ctx = { bible, voice, metrics, alignmentSource: "heuristic" as const };
    // (e) v1: komit pertama dengan freshness — PASS + hash/pattern tersimpan.
    const v1 = await prisma.$transaction((tx) => commitStoryboardVersion({
      db: tx, videoJobId: jobId, sceneId: scene.id, version: 1, value: source, context: ctx,
      freshness: { scriptBeatHash: hashA, pattern: "statement", prev: null },
    }));
    assert.equal(v1.result.status, "PASS", `v1 harus PASS, dapat ${v1.result.status}/${v1.result.reason}`);
    assert.equal(v1.version.scriptBeatHash, hashA);
    assert.equal(v1.version.pattern, "statement");
    const sceneAfterV1 = await prisma.scene.findUniqueOrThrow({ where: { id: scene.id } });
    assert.equal(sceneAfterV1.scriptBeatHash, hashA);
    ok("(e) v1 PASS: scriptBeatHash+pattern tersimpan; scene ikut ter-update");

    // (f) v2: teks beat berubah (hash B) tapi concept+pattern identik -> SEMANTIC_STALE.
    const v2 = await prisma.$transaction((tx) => commitStoryboardVersion({
      db: tx, videoJobId: jobId, sceneId: scene.id, version: 2, value: source, context: ctx,
      freshness: { scriptBeatHash: hashB, pattern: "statement", prev: { scriptBeatHash: hashA, pattern: "statement", concept } },
    }));
    assert.equal(v2.result.status, "NEEDS_REVISION", `v2 harus ditolak, dapat ${v2.result.status}`);
    assert.equal(v2.result.reason, "SEMANTIC_STALE", `reason=${v2.result.reason}`);
    ok("(f) v2: teks berubah + visual identik -> NEEDS_REVISION/SEMANTIC_STALE");

    // (g) v3: pola berbeda -> lolos (komposisi ulang mengganti pola).
    const v3 = await prisma.$transaction((tx) => commitStoryboardVersion({
      db: tx, videoJobId: jobId, sceneId: scene.id, version: 3, value: source, context: ctx,
      freshness: { scriptBeatHash: hashB, pattern: "checklist", prev: { scriptBeatHash: hashA, pattern: "statement", concept } },
    }));
    assert.equal(v3.result.status, "PASS", `v3 harus PASS, dapat ${v3.result.status}/${v3.result.reason}`);
    ok("(g) v3: pola berbeda -> lolos gate");

    // (h) versi tanpa freshness = legacy -> scriptBeatHash null.
    const v4 = await prisma.$transaction((tx) => commitStoryboardVersion({
      db: tx, videoJobId: jobId, sceneId: scene.id, version: 4, value: source, context: ctx,
    }));
    assert.equal(v4.version.scriptBeatHash, null);
    assert.equal(v4.version.pattern, null);
    ok("(h) komit tanpa freshness (jalur legacy) -> hash/pattern null");
  } finally {
    await prisma.videoJob.delete({ where: { id: jobId } }).catch(() => undefined);
    console.log("   (fixture [TEST] dihapus, cascade bersih)");
  }
}

async function main() {
  console.log("=== Uji Fase 3: freshness per beat ===");
  pureChecks();
  await dbChecks();
  console.log(`=== Semua ${passed} kelompok uji freshness lolos ===`);
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error("Uji freshness GAGAL:", err);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
