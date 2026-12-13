/**
 * Fase 8 — migrasi versi storyboard.
 *
 * Menemukan scene yang versi TERBARU-nya dibuat oleh resolver lama
 * (resolverVersion != RESOLVER_VERSION) dan, dengan --apply, menyelesaikan ulang
 * intent tersimpan memakai resolver sekarang sebagai VERSI BARU (riwayat utuh).
 *
 *   npx tsx scripts/migrate-storyboards.ts                 # dry-run semua job
 *   npx tsx scripts/migrate-storyboards.ts --job <id>      # satu job
 *   npx tsx scripts/migrate-storyboards.ts --job <id> --apply
 *
 * Aturan: scene LOCKED tidak disentuh (snapshot lama tetap dapat dirender
 * selama valid); versi baru yang gagal gate dilaporkan, tetapi tetap dicatat
 * sebagai NEEDS_REVISION oleh commit (bukan menimpa diam-diam).
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "../core/db.js";
import { RESOLVER_VERSION, commitStoryboardVersion } from "../core/storyboard/commit.js";
import { StyleBibleSchema, VoiceAssetSchema } from "../core/storyboard/schema.js";
import { createFontkitMetrics, loadStoryboardFonts } from "../core/storyboard/font-metrics.js";
import { buildTimeline } from "../video/timeline/index.js";
import { parsePresetSnapshot } from "../core/studio/presets.js";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const jobArg = args.includes("--job") ? args[args.indexOf("--job") + 1] : null;

const bible = StyleBibleSchema.parse(JSON.parse(await readFile(path.resolve("core/storyboard/style-bible.example.json"), "utf8")));
await loadStoryboardFonts(bible);
const metrics = createFontkitMetrics(bible);

const jobs = await prisma.videoJob.findMany({ where: jobArg ? { id: jobArg } : { state: "DONE" }, select: { id: true, title: true, stylePresetJson: true } });
let stale = 0, migrated = 0, skippedLocked = 0, failed = 0, needsRegenerate = 0;
for (const job of jobs) {
  const scenes = await prisma.scene.findMany({ where: { videoJobId: job.id }, orderBy: { sceneIndex: "asc" } });
  const latest = await Promise.all(scenes.map((s) => prisma.storyboardVersion.findFirst({ where: { sceneId: s.id }, orderBy: { version: "desc" } })));
  const todo = scenes.map((s, i) => ({ s, v: latest[i] })).filter((x) => x.v && x.v.resolverVersion !== RESOLVER_VERSION);
  if (!todo.length) continue;
  console.log(`\njob ${job.id.slice(0, 8)} "${job.title}": ${todo.length} scene memakai resolver lama`);
  stale += todo.length;
  let timeline: Awaited<ReturnType<typeof buildTimeline>> | null = null;
  for (const { s, v } of todo) {
    if (s.approvalStatus === "LOCKED") { skippedLocked++; console.log(`  scene ${s.sceneIndex}: ${v!.resolverVersion} → dilewati (LOCKED; snapshot lama tetap sah)`); continue; }
    // Intent lama (koordinat v1) bukan skema v2: tidak dapat diselesaikan ulang otomatis.
    if ((v!.intentJson as { version?: unknown } | null)?.version !== "2.0") {
      needsRegenerate++;
      console.log(`  scene ${s.sceneIndex}: ${v!.resolverVersion} → intent v1 (koordinat), tidak dapat dimigrasikan otomatis; regenerate beat`);
      continue;
    }
    if (!apply) { console.log(`  scene ${s.sceneIndex}: ${v!.resolverVersion} → ${RESOLVER_VERSION} (dry-run)`); continue; }
    timeline ??= await buildTimeline(job.id, parsePresetSnapshot(job.stylePresetJson));
    const ts = timeline.scenes.find((x) => x.sceneIndex === s.sceneIndex);
    if (!ts || !ts.wordTimings.length) { failed++; console.log(`  scene ${s.sceneIndex}: tidak ada word timing → dilewati`); continue; }
    const voiceAssetId = `vo${s.sceneIndex}`;
    const voice = VoiceAssetSchema.parse({
      voiceAssetId,
      tokens: ts.wordTimings.map((w, index) => ({ tokenId: `${voiceAssetId}:t${index}`, index, text: w.word, startMs: w.startMs, endMs: w.endMs })),
    });
    const committed = await prisma.$transaction((tx) =>
      commitStoryboardVersion({
        db: tx, videoJobId: job.id, sceneId: s.id, version: v!.version + 1, value: v!.intentJson,
        context: { bible, voice, metrics, alignmentSource: (ts.alignmentSource as "whisper" | "heuristic") ?? "heuristic" },
      }),
    );
    await prisma.storyboardEvent.create({
      data: { videoJobId: job.id, sceneId: s.id, storyboardVersionId: committed.version.id, requestId: `migrate-${s.id}-${committed.version.version}`, baseVersion: v!.version, action: "MIGRATE_RESOLVER", oldStoryboardHash: v!.storyboardHash, newStoryboardHash: committed.result.storyboardHash, result: committed.result.status, reason: `${v!.resolverVersion} → ${RESOLVER_VERSION}` },
    });
    if (committed.result.status === "PASS") migrated++; else failed++;
    console.log(`  scene ${s.sceneIndex}: v${v!.version} → v${committed.version.version} ${committed.result.status}${committed.result.reason ? " (" + committed.result.reason + ")" : ""}`);
  }
}
console.log(`\nresolver sekarang: ${RESOLVER_VERSION}`);
console.log(`stale=${stale} migrated=${migrated} lockedSkipped=${skippedLocked} needsRegenerate=${needsRegenerate} failed=${failed} mode=${apply ? "APPLY" : "dry-run"}`);
await prisma.$disconnect();
