/* eslint-disable no-console */
import { mkdir, rm, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";

// ---------------------------------------------------------------------------
// Fixture E2E jalur motion (PROMPT-v2 Fase 3) — offline (mock, tanpa DB/LLM):
// production v4 (mock) -> skema -> timeline mini (voice sine lokal, timings
// Fase 0) -> render RENDERER=motion (scene motion via Remotion, kartu via
// FFmpeg) -> final.mp4 + timeline.json untuk inspeksi.
// Output: storage/renders/fixture-motion-e2e/
// ---------------------------------------------------------------------------

process.env.DATABASE_URL = "postgresql://vikey:vikey@127.0.0.1:5432/vikey?schema=public";
process.env.USE_MOCK_PROVIDERS = "true";

const execFileAsync = promisify(execFile);

const JOB = "fixture-motion-e2e";
const FIXTURE_DIR = path.resolve(process.cwd(), "storage", "fixture");
const OUT_DIR = path.resolve(process.cwd(), "storage", "renders", JOB);

async function makeSineWav(file: string, seconds: number): Promise<void> {
  await execFileAsync("ffmpeg", [
    "-y", "-hide_banner", "-loglevel", "error",
    "-f", "lavfi", "-i", `sine=frequency=220:duration=${seconds}`,
    "-af", "volume=0.5", "-ar", "44100", "-ac", "2", file,
  ]);
}

async function main() {
  console.log("=== Fixture E2E jalur motion (mock, offline) ===");
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });

  // ---- 1. Production v4 (mock) ---------------------------------------------
  const { loadPromptTemplate, renderTemplate } = await import("../core/orchestrator/run-agent.js");
  const { mockGenerate } = await import("../providers/common/mock-generator.js");
  const { ProductionOutputSchema, parseAndValidate } = await import("../core/validator/schemas.js");

  const script = {
    hook: "Kebanyakan pemilik toko online salah baca angka iklannya.",
    narration: [
      "Klik yang banyak tidak otomatis jadi penjualan kalau halamannya lambat.",
      "Tiga hal ini menentukan apakah iklanmu untung atau cuma buang budget.",
    ],
    cta: "Simpan video ini biar nggak lupa saat pasang iklan.",
  };
  const tpl = loadPromptTemplate("production", "v4");
  const prompt = renderTemplate(tpl, { script, durationTarget: "auto", brandName: "Vikey Studio" });
  const mock = mockGenerate({ task: "production", prompt, jsonMode: true } as any);
  const production = parseAndValidate(ProductionOutputSchema, mock.text);
  const { assertAlignedProduction, assertProductionV2, assertProductionMotion } = await import("../agents/production/index.js");
  assertAlignedProduction(production, script);
  assertProductionV2(production);
  assertProductionMotion(production);
  console.log(`production v4 (mock): ${production.scenes.length} scene, template = ${production.scenes.map((s) => (s.motion?.template ?? s.sceneType)).join(", ")}`);

  // ---- 2. Timeline mini (voice sine lokal, timings proporsional) -----------
  const { computeWordTimings } = await import("../video/timeline/word-timings.js");
  const { MotionSpecSchema } = await import("../remotion/src/templates/schema.js");

  // Production v4 footage-first: mayoritas scene broll, jadi ambil scene
  // motion yang ada (cta_card) untuk contoh render motion; bila tidak ada,
  // sintesis satu spec kinetic_text dari hook.
  const motionScene = production.scenes.find((s) => s.sceneType === "motion") ?? {
    voiceOver: script.hook,
    textOverlay: "TUNGGU DULU",
    motion: { template: "kinetic_text" as const, props: { text: script.hook, emphasis: [] }, theme: "light" as const, mascot: true },
  };
  const plan = [
    { sec: 5, kind: "motion" as const, scene: motionScene },
    { sec: 4, kind: "card" as const, scene: null },
    { sec: 4, kind: "motion" as const, scene: motionScene },
  ];
  const bounds: Array<[number, number]> = [];
  let cur = 0;
  for (const p of plan) {
    bounds.push([cur, cur + p.sec]);
    cur += p.sec;
  }

  const wavs: string[] = [];
  for (const [i, p] of plan.entries()) {
    const wav = path.join(FIXTURE_DIR, `voice-e2e-${i}.wav`);
    await makeSineWav(wav, p.sec - 0.15); // suara = scene - tail gap 0.15
    wavs.push(wav);
  }

  const scenes = [];
  for (const [i, p] of plan.entries()) {
    const durMs = (bounds[i][1] - bounds[i][0]) * 1000;
    const voiceOver = p.kind === "motion" ? p.scene!.voiceOver : "Konten kartu punya subtitle karaoke sendiri dari FFmpeg.";
    const spec = p.kind === "motion"
      ? MotionSpecSchema.parse({ ...(p.scene!.motion as Record<string, unknown>), mascot: true })
      : undefined;
    scenes.push({
      sceneIndex: i,
      sceneType: (p.kind === "motion" ? "motion" : "textcard") as "motion" | "textcard",
      startSecond: bounds[i][0],
      endSecond: bounds[i][1],
      voiceOver,
      voiceOverPath: wavs[i],
      textOverlay: p.kind === "motion" ? (p.scene!.textOverlay ?? "") : "KARTU KARAOKE",
      wordTimings: computeWordTimings(voiceOver, (p.sec - 0.15) * 1000),
      voiceStartMs: 0,
      voiceEndMs: (p.sec - 0.15) * 1000,
      card: p.kind === "card" ? { text: "Timing mengalahkan keberuntungan" } : undefined,
      ...(spec ? { motion: spec } : {}),
      shots: [
        {
          shotIndex: 0,
          startSecond: bounds[i][0],
          endSecond: bounds[i][1],
          visualDirection: p.kind === "card" ? "kartu gradien" : "fallback kartu motion",
          assetUrl: "",
          assetType: "video" as const,
          queryUsed: "",
          isCardBg: true,
        },
      ],
    });
  }

  const timeline = {
    videoJobId: JOB,
    fps: 30,
    width: 1080,
    height: 1920,
    totalDurationSeconds: cur,
    clips: [],
    scenes,
  };

  // ---- 3. Render RENDERER=motion -------------------------------------------
  process.env.RENDERER = "motion";
  const { renderVideo } = await import("../video/renderer/index.js");
  const { prisma } = await import("../core/db.js");
  await prisma.videoJob.create({
    data: { id: JOB, title: "[TEST] fixture motion e2e", topic: "[TEST] fixture motion e2e", state: "RENDERING" },
  }).catch(async () => {
    await prisma.videoJob.delete({ where: { id: JOB } }).catch(() => undefined);
    return prisma.videoJob.create({ data: { id: JOB, title: "[TEST] fixture motion e2e", topic: "[TEST] fixture motion e2e", state: "RENDERING" } });
  });
  try {
    const result = await renderVideo(timeline as never);
    console.log(`render: ${result.outputPath} method=${result.method} (${result.renderSeconds}s wall)`);
    await writeFile(path.join(OUT_DIR, "timeline.json"), JSON.stringify(timeline, null, 2));
    console.log("SELESAI.");
  } finally {
    await prisma.costEvent.deleteMany({ where: { videoJobId: JOB } });
    await prisma.videoJob.delete({ where: { id: JOB } }).catch(() => undefined);
  }
}

main().catch((err) => {
  console.error("Fixture E2E motion GAGAL:", err);
  process.exit(1);
});
