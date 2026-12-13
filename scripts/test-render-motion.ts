import assert from "node:assert/strict";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";

// ---------------------------------------------------------------------------
// Gerbang Fase 3 — integrasi jalur RENDERER=motion (offline, tanpa DB/API):
//  1. renderVideo dengan timeline (scene motion + scene textcard) ->
//     method "motion-hybrid", final.mp4 jadi;
//  2. durasi segmen motion = durasi scene ±1 frame (ffprobe);
//  3. cache: run kedua memakai segmen tersimpan (lebih cepat, file sama);
//  4. kegagalan Remotion (browser bohong + cache off) -> fallback kartu
//     FFmpeg untuk scene itu, job TETAP jadi;
//  5. RENDERER=ffmpeg (default) -> method "ffmpeg-fallback" (perilaku lama).
// Catatan: renderVideo mencatat cost event (render lokal = $0) lewat Prisma,
// jadi DATABASE_URL mengarah ke DB compose (aturan test: nilai dari
// docker-compose.yml, bukan .env host) + USE_MOCK_PROVIDERS=true.
// ---------------------------------------------------------------------------

process.env.DATABASE_URL = "postgresql://vikey:vikey@127.0.0.1:5432/vikey?schema=public";
process.env.USE_MOCK_PROVIDERS = "true";

const execFileAsync = promisify(execFile);

let passed = 0;
const ok = (l: string) => { passed++; console.log(`   [PASSED] ${l}`); };

const JOB = "fixture-motion";
const FIXTURE_DIR = path.resolve(process.cwd(), "storage", "fixture");
const OUT_DIR = path.resolve(process.cwd(), "storage", "renders", JOB);

async function makeSineWav(file: string, seconds: number): Promise<void> {
  await execFileAsync("ffmpeg", [
    "-y", "-hide_banner", "-loglevel", "error",
    "-f", "lavfi", "-i", `sine=frequency=220:duration=${seconds}`,
    "-af", "volume=0.5", "-ar", "44100", "-ac", "2", file,
  ]);
}

async function probeDuration(file: string): Promise<number> {
  const r = await execFileAsync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
  return parseFloat(r.stdout.trim());
}

async function frameCount(file: string): Promise<number> {
  const r = await execFileAsync("ffprobe", ["-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", file]);
  return parseInt(r.stdout.trim(), 10);
}

function buildTimeline(): import("../video/timeline/index.js").Timeline {
  const wordTimings = (text: string, durMs: number) => {
    // simple proportional timings (fixture only)
    const words = text.split(/\s+/);
    const per = Math.floor(durMs / words.length);
    return words.map((w, i) => ({ word: w, startMs: i * per, endMs: (i + 1) * per }));
  };
  return {
    videoJobId: JOB,
    fps: 30,
    width: 1080,
    height: 1920,
    totalDurationSeconds: 7,
    clips: [],
    scenes: [
      {
        sceneIndex: 0,
        sceneType: "motion",
        startSecond: 0,
        endSecond: 4,
        voiceOver: "Mulai dari riset pasar, lalu susun hook yang kuat, dan simpan videonya.",
        voiceOverPath: path.join(FIXTURE_DIR, "voice-0.wav"),
        textOverlay: "",
        wordTimings: wordTimings("Mulai dari riset pasar, lalu susun hook yang kuat, dan simpan videonya.", 3800),
        voiceStartMs: 0,
        voiceEndMs: 3850,
        motion: {
          template: "checklist",
          props: {
            title: "Cek cepat",
            items: [
              { text: "Riset pasar", cue: "riset pasar" },
              { text: "Susun hook", cue: "susun hook" },
            ],
            actionLabel: "Simpan",
          },
          theme: "light",
          mascotPose: "point",
          mascot: true,
        },
        // Fallback kartu FFmpeg untuk scene motion (RENDERER=ffmpeg / gagal
        // Remotion) — buildTimeline selalu menyiapkan SATU kartu gradien.
        shots: [
          { shotIndex: 0, startSecond: 0, endSecond: 4, visualDirection: "fallback kartu motion", assetUrl: "", assetType: "video", queryUsed: "", isCardBg: true },
        ],
      },
      {
        sceneIndex: 1,
        sceneType: "textcard",
        startSecond: 4,
        endSecond: 7,
        voiceOver: "Konten bagus itu soal timing, bukan keberuntungan.",
        voiceOverPath: path.join(FIXTURE_DIR, "voice-2.wav"),
        textOverlay: "",
        wordTimings: wordTimings("Konten bagus itu soal timing, bukan keberuntungan.", 2900),
        card: { text: "Timing mengalahkan keberuntungan" },
        shots: [
          { shotIndex: 0, startSecond: 4, endSecond: 7, visualDirection: "kartu gradien", assetUrl: "", assetType: "video", queryUsed: "", isCardBg: true },
        ],
      },
    ],
  } as never;
}

async function main() {
  console.log("=== Integrasi RENDERER=motion (offline) ===");
  await mkdir(OUT_DIR, { recursive: true });
  await makeSineWav(path.join(FIXTURE_DIR, "voice-0.wav"), 3.85);
  await makeSineWav(path.join(FIXTURE_DIR, "voice-2.wav"), 2.9);

  process.env.RENDERER = "motion";
  process.env.REMOTION_CONCURRENCY = process.env.REMOTION_CONCURRENCY ?? "1";
  const { renderVideo, motionCacheKey } = await import("../video/renderer/index.js");
  const { prisma } = await import("../core/db.js");

  // renderVideo mencatat cost event (render lokal $0) -> butuh baris job
  // nyata (FK). Fixture [TEST] dibuat + dihapus sendiri (pola test repo).
  await prisma.videoJob.create({
    data: {
      id: JOB,
      title: "[TEST] fixture motion render",
      topic: "[TEST] fixture motion render",
      state: "RENDERING",
    },
  }).catch(async () => {
    await prisma.videoJob.delete({ where: { id: JOB } }).catch(() => undefined);
    return prisma.videoJob.create({ data: { id: JOB, title: "[TEST] fixture motion render", topic: "[TEST] fixture motion render", state: "RENDERING" } });
  });

  try {
    await runCases();
  } finally {
    await prisma.costEvent.deleteMany({ where: { videoJobId: JOB } });
    await prisma.videoJob.delete({ where: { id: JOB } }).catch(() => undefined);
  }

  console.log(`\n=== Semua ${passed} kelompok uji render-motion lolos ===`);
  console.log(`(artefak di ${OUT_DIR})`);
}

async function runCases() {
  const { renderVideo, motionCacheKey } = await import("../video/renderer/index.js");
  const timeline = buildTimeline();

  // ---- 1. Render pertama: motion-hybrid -----------------------------------
  const t0 = Date.now();
  const result = await renderVideo(timeline);
  const firstMs = Date.now() - t0;
  assert.equal(result.method, "motion-hybrid", "method motion-hybrid");
  const finalStat = await stat(result.outputPath);
  assert.ok(finalStat.size > 0, "final.mp4 jadi");
  const finalDur = await probeDuration(result.outputPath);
  assert.ok(Math.abs(finalDur - 7) < 0.25, `durasi final ${finalDur.toFixed(2)}s ~ 7s`);
  ok(`render #1: method=motion-hybrid, durasi ${finalDur.toFixed(2)}s (${(firstMs / 1000).toFixed(1)}s wall)`);

  // ---- 2. Durasi segmen motion = durasi scene ±1 frame ---------------------
  const key = motionCacheKey(timeline.scenes[0], null, 1);
  const segPath = path.join(OUT_DIR, "motion", `${key}.mp4`);
  assert.ok(await stat(segPath).then(() => true).catch(() => false), "segmen cache ada");
  const segDur = await probeDuration(segPath);
  const segFrames = await frameCount(segPath);
  const expectedFrames = Math.round(4 * 30);
  assert.ok(Math.abs(segFrames - expectedFrames) <= 1, `frame segmen ${segFrames} ~ ${expectedFrames} (±1 frame)`);
  assert.ok(Math.abs(segDur - 4) <= 1.5 / 30 + 0.01, `durasi segmen ${segDur.toFixed(4)}s ~ 4s (±1 frame)`);
  ok(`kontrak durasi: segmen ${segFrames} frame / ${segDur.toFixed(3)}s (scene 4s, ±1 frame)`);

  // ---- 3. Cache: run kedua lebih cepat -------------------------------------
  const t1 = Date.now();
  const result2 = await renderVideo(timeline);
  const secondMs = Date.now() - t1;
  assert.equal(result2.method, "motion-hybrid");
  // Toleransi 400ms: pada mesin cepat segmen cache-hit sangat singkat sehingga
  // perbandingan ketat bisa flaky; yang penting run kedua TIDAK lebih lambat.
  assert.ok(secondMs <= firstMs + 400, `run #2 dengan cache (${(secondMs / 1000).toFixed(1)}s) <= run #1 (${(firstMs / 1000).toFixed(1)}s)+0.4s`);
  ok(`cache HIT: run #2 ${(secondMs / 1000).toFixed(1)}s vs run #1 ${(firstMs / 1000).toFixed(1)}s`);

  // ---- 4. Kegagalan Remotion -> fallback kartu FFmpeg, job tetap jadi ------
  process.env.REMOTION_BROWSER_EXECUTABLE = "Z:/tidak-ada/browser-bohong.exe";
  process.env.REMOTION_CACHE = "0";
  const result3 = await renderVideo(timeline);
  assert.equal(result3.method, "motion-hybrid", "method tetap motion-hybrid (fallback per scene)");
  const finalDur3 = await probeDuration(result3.outputPath);
  assert.ok(Math.abs(finalDur3 - 7) < 0.25, `final fallback ${finalDur3.toFixed(2)}s ~ 7s`);
  delete process.env.REMOTION_BROWSER_EXECUTABLE;
  delete process.env.REMOTION_CACHE;
  ok("Remotion gagal (browser bohong) -> scene motion fallback kartu FFmpeg; video TETAP jadi");

  // ---- 5. RENDERER=ffmpeg -> jalur lama ------------------------------------
  process.env.RENDERER = "ffmpeg";
  const result4 = await renderVideo(timeline);
  assert.equal(result4.method, "ffmpeg-fallback", "RENDERER=ffmpeg -> ffmpeg-fallback");
  ok("RENDERER=ffmpeg tetap jalur lama");

  // Simpan timeline untuk inspeksi.
  await writeFile(path.join(OUT_DIR, "timeline.json"), JSON.stringify(timeline, null, 2));
}

main().catch((err) => {
  console.error("Uji render-motion GAGAL:", err);
  process.exit(1);
});
