import path from "node:path";
import assert from "node:assert/strict";
import { stat, rm } from "node:fs/promises";
import { resolveMediaForClip, renderWithFfmpegFallback } from "../video/renderer/index.js";
import type { Timeline, TimelineClip } from "../video/timeline/index.js";

async function runFixtureTest() {
  console.log("=== Menjalankan Uji Fixture P1 Langkah 2 ===");

  const testDir = path.resolve(process.cwd(), "storage/tmp/p1-fixture-test");
  const outputPath = path.join(testDir, "fixture-final.mp4");

  // Siapkan fixture timeline dengan 3 scene:
  // Scene 0: menunjuk media/01-hook.mp4
  // Scene 1: menunjuk media/02-penjelasan.jpeg
  // Scene 2: tanpa aset (harus memakai fallback latar netral)
  // Scene 3: menunjuk mock Picsum placeholder (harus memakai fallback latar netral)
  const clips: TimelineClip[] = [
    {
      sceneIndex: 0,
      startSecond: 0,
      endSecond: 2,
      assetUrl: "",
      assetLocalPath: "media/01-hook.mp4",
      assetType: "video",
      voiceOverPath: "",
      textOverlay: "SCENE 0: HOOK VIDEO",
    },
    {
      sceneIndex: 1,
      startSecond: 2,
      endSecond: 4,
      assetUrl: "",
      assetLocalPath: "media/02-penjelasan.jpeg",
      assetType: "image",
      voiceOverPath: "",
      textOverlay: "SCENE 1: GAMBAR PENJELASAN",
    },
    {
      sceneIndex: 2,
      startSecond: 4,
      endSecond: 6,
      assetUrl: "",
      assetType: "image",
      voiceOverPath: "",
      textOverlay: "SCENE 2: TANPA ASET",
    },
    {
      sceneIndex: 3,
      startSecond: 6,
      endSecond: 8,
      assetUrl: "https://picsum.photos/seed/test/1080/1920",
      assetProvider: "mock",
      assetType: "image",
      voiceOverPath: "",
      textOverlay: "SCENE 3: MOCK PICSUM",
    },
  ];

  const timeline: Timeline = {
    videoJobId: "fixture-p1-test",
    fps: 30,
    width: 576,
    height: 1024,
    totalDurationSeconds: 8,
    clips,
  };

  console.log("\n1. Menguji resolveMediaForClip secara terisolasi...");

  const media0 = await resolveMediaForClip(clips[0], testDir);
  console.log("   Scene 0 ->", media0);
  assert.equal(media0.source, "local");
  assert.ok(media0.file && media0.file.includes("01-hook.mp4"));
  assert.equal(media0.type, "video");

  const media1 = await resolveMediaForClip(clips[1], testDir);
  console.log("   Scene 1 ->", media1);
  assert.equal(media1.source, "local");
  assert.ok(media1.file && media1.file.includes("02-penjelasan.jpeg"));
  assert.equal(media1.type, "image");

  const media2 = await resolveMediaForClip(clips[2], testDir);
  console.log("   Scene 2 ->", media2);
  assert.equal(media2.source, "neutral_fallback");
  assert.equal(media2.fallbackReason, "no_asset");
  assert.equal(media2.path, "color=0x1a1a2e");

  const media3 = await resolveMediaForClip(clips[3], testDir);
  console.log("   Scene 3 ->", media3);
  assert.equal(media3.source, "neutral_fallback");
  assert.equal(media3.fallbackReason, "mock_picsum_placeholder");
  assert.equal(media3.path, "color=0x1a1a2e");

  console.log("   [PASSED] resolveMediaForClip berhasil untuk semua skenario.");

  console.log("\n2. Menguji renderWithFfmpegFallback pada timeline fixture...");
  const renderResult = await renderWithFfmpegFallback(timeline, outputPath);

  console.log("   Render result:", {
    outputPath: renderResult.outputPath,
    method: renderResult.method,
    durationSeconds: renderResult.durationSeconds,
    sceneCount: renderResult.scenes?.length,
  });

  assert.ok(renderResult.scenes);
  assert.equal(renderResult.scenes.length, 4);

  // Scene 0: local 01-hook.mp4
  assert.equal(renderResult.scenes[0].sceneIndex, 0);
  assert.equal(renderResult.scenes[0].mediaSource, "local");
  assert.ok(renderResult.scenes[0].mediaPath.includes("01-hook.mp4"));

  // Scene 1: local 02-penjelasan.jpeg
  assert.equal(renderResult.scenes[1].sceneIndex, 1);
  assert.equal(renderResult.scenes[1].mediaSource, "local");
  assert.ok(renderResult.scenes[1].mediaPath.includes("02-penjelasan.jpeg"));

  // Scene 2: neutral fallback (no asset)
  assert.equal(renderResult.scenes[2].sceneIndex, 2);
  assert.equal(renderResult.scenes[2].mediaSource, "neutral_fallback");
  assert.equal(renderResult.scenes[2].fallbackReason, "no_asset");

  // Scene 3: neutral fallback (mock picsum)
  assert.equal(renderResult.scenes[3].sceneIndex, 3);
  assert.equal(renderResult.scenes[3].mediaSource, "neutral_fallback");
  assert.equal(renderResult.scenes[3].fallbackReason, "mock_picsum_placeholder");

  // Periksa file video hasil render
  const fileStat = await stat(outputPath);
  console.log(`   File output dibuat: ${outputPath} (${fileStat.size} bytes)`);
  assert.ok(fileStat.size > 0, "File output tidak boleh kosong");

  // Bersihkan folder sementara fixture
  await rm(testDir, { recursive: true, force: true }).catch(() => {});

  console.log("\n=== Semua pengujian fixture berhasil lolos! ===");
}

runFixtureTest().catch((err) => {
  console.error("Uji fixture GAGAL:", err);
  process.exit(1);
});
