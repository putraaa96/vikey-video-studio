/* eslint-disable no-console */
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import os from "node:os";
import path from "node:path";

// ---------------------------------------------------------------------------
// Gerbang Fase 3 — benchmark render motion (PROMPT-v2 §5 Fase 3):
//  - waktu render PER TEMPLATE (5 wajib) dengan dan tanpa maskot (90 frame);
//  - TOTAL untuk satu video contoh ±25 dtk (750 frame, 5 scene, VikeyVideo);
//  - mencetak konfigurasi mesin (CPU, concurrency, browser) + perbandingan
//    dengan baseline §2.3 (≈22x durasi video pada 1 vCPU).
// Semua render full-res 1080x1920@30, codec h264. Tiap run `remotion render`
// termasuk overhead bundling + peluncuran browser (dilaporkan apa adanya).
// ---------------------------------------------------------------------------

const execFileAsync = promisify(execFile);

const REMOTION_DIR = path.resolve(process.cwd(), "remotion");
const OUT_DIR = path.join(REMOTION_DIR, "out", "bench");
const FRAMES = 90; // 3 dtk @30fps per template
const FPS = 30;

async function cli(args: string[], timeoutMs: number): Promise<void> {
  const cliJs = path.join(REMOTION_DIR, "node_modules", "@remotion", "cli", "remotion-cli.js");
  await execFileAsync(process.execPath, [cliJs, ...args], { cwd: REMOTION_DIR, timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024 });
}

async function timeRender(label: string, args: string[], timeoutMs = 10 * 60_000): Promise<number> {
  const t0 = Date.now();
  await cli(args, timeoutMs);
  const ms = Date.now() - t0;
  console.log(`   ${label.padEnd(46)} ${(ms / 1000).toFixed(1)}s`);
  return ms;
}

function wordTimings(text: string, totalMs: number): Array<{ word: string; startMs: number; endMs: number }> {
  const words = text.split(/\s+/);
  const per = Math.floor(totalMs / words.length);
  return words.map((w, i) => ({ word: w, startMs: i * per, endMs: (i + 1) * per }));
}

interface TemplateCase {
  id: string;
  spec: Record<string, unknown>;
}

const TEMPLATES: TemplateCase[] = [
  {
    id: "kinetic_text",
    spec: {
      template: "kinetic_text",
      props: { text: "Konten bagus itu soal timing, bukan keberuntungan.", emphasis: ["timing"] },
      theme: "light",
      mascotPose: "wave",
    },
  },
  {
    id: "phone_mock",
    spec: {
      template: "phone_mock",
      props: {
        header: "Katalog produk",
        subheader: "3 contoh baris dari naskah",
        rows: [
          { title: "Kaos oversize premium", tag: "baru" },
          { title: "Kemeja flanel soft", tag: "cek" },
          { title: "Totebag kanvas tebal" },
        ],
        actionLabel: "Lihat semua",
        actionCue: "keberuntungan",
      },
      theme: "accent",
      mascotPose: "point",
    },
  },
  {
    id: "ui_cards",
    spec: {
      template: "ui_cards",
      props: {
        cards: [
          { hud: "MANFAAT", title: "Hemat waktu produksi", items: ["Draft otomatis", "Narasi tersinkron"] },
          { hud: "HASIL", title: "Konsisten tiap hari", items: ["Template motion"] },
        ],
      },
      theme: "dark",
      mascotPose: "idle",
      mascotExpression: "happy",
    },
  },
  {
    id: "checklist",
    spec: {
      template: "checklist",
      props: {
        title: "Cek sebelum posting",
        items: [
          { text: "Hook jelas 3 detik pertama", cue: "timing" },
          { text: "Subtitle sinkron suara", cue: "bukan" },
          { text: "CTA dari brief", cue: "keberuntungan" },
        ],
        actionLabel: "Simpan",
      },
      theme: "light",
      mascotPose: "point",
    },
  },
  {
    id: "cta_card",
    spec: {
      template: "cta_card",
      props: {
        brandName: "Vikey Studio",
        tagline: "Video pendek, tanpa drama produksi.",
        points: ["Teks sinkron suara", "CTA dari brief", "Render lokal"],
        ctaText: "Simpan video ini dulu",
      },
      theme: "dark",
      mascotPose: "thumbsup",
      mascotExpression: "happy",
    },
  },
];

function propsFor(spec: Record<string, unknown>, mascot: boolean): Record<string, unknown> {
  return {
    specJson: { ...spec, mascot },
    brandAccent: null,
    wordTimings: wordTimings("Konten bagus itu soal timing, bukan keberuntungan.", 2800),
    durationInFrames: FRAMES,
  };
}

function fullTimeline(): Record<string, unknown> {
  const scenes = TEMPLATES.map((t, i) => ({
    sceneIndex: i,
    sceneType: "motion",
    startSecond: i * 5,
    endSecond: (i + 1) * 5,
    voiceOver: "Konten bagus itu soal timing, bukan keberuntungan.",
    voiceOverPath: "",
    textOverlay: "",
    wordTimings: wordTimings("Konten bagus itu soal timing, bukan keberuntungan.", 4700),
    motion: { ...t.spec, mascot: true },
    shots: [],
  }));
  return {
    videoJobId: "bench-motion",
    fps: FPS,
    width: 1080,
    height: 1920,
    totalDurationSeconds: 25,
    clips: [],
    scenes,
  };
}

async function main() {
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });

  const concurrency = process.env.REMOTION_CONCURRENCY ?? "1";
  const shell = path.join(REMOTION_DIR, "node_modules", ".remotion", "chrome-headless-shell");
  const browser = process.env.REMOTION_BROWSER_EXECUTABLE
    ? `REMOTION_BROWSER_EXECUTABLE=${process.env.REMOTION_BROWSER_EXECUTABLE}`
    : (await stat(shell).then(() => true).catch(() => false) ? "Chrome Headless Shell (bawaan Remotion)" : "browser sistem");
  console.log("=== Bench render motion — konfigurasi mesin ===");
  console.log(`   CPU      : ${os.cpus().length} thread (${os.cpus()[0]?.model ?? "?"})`);
  console.log(`   OS/Node  : ${os.platform()} ${os.arch()} / ${process.version}`);
  console.log(`   Render   : 1080x1920@30, h264, concurrency=${concurrency}`);
  console.log(`   Browser  : ${browser}`);
  console.log(`   Catatan  : tiap run termasuk overhead bundling + peluncuran browser\n`);

  const rows: Array<{ id: string; mascot: string; ms: number }> = [];

  console.log("=== Per template (90 frame = 3 dtk) ===");
  for (const t of TEMPLATES) {
    for (const mascot of [true, false]) {
      const propsFile = path.join(OUT_DIR, `${t.id}-${mascot ? "on" : "off"}.json`);
      await writeFile(propsFile, JSON.stringify(propsFor(t.spec, mascot)));
      const out = path.join(OUT_DIR, `${t.id}-${mascot ? "on" : "off"}.mp4`);
      const ms = await timeRender(`${t.id} maskot=${mascot ? "ON " : "OFF"}`, [
        "render", "src/index.tsx", "MotionScene", out,
        `--props=${propsFile}`, "--codec=h264", `--concurrency=${concurrency}`, "--log=error",
      ]);
      rows.push({ id: t.id, mascot: mascot ? "on" : "off", ms });
    }
  }

  console.log("\n=== Video contoh penuh (5 scene x 5 dtk = 25 dtk, 750 frame) ===");
  const fullProps = path.join(OUT_DIR, "full-25s.json");
  await writeFile(fullProps, JSON.stringify(fullTimeline()));
  const fullOut = path.join(OUT_DIR, "full-25s.mp4");
  const fullMs = await timeRender("VikeyVideo 25 dtk (750 frame, maskot ON)", [
    "render", "src/index.tsx", "VikeyVideo", fullOut,
    `--props=${fullProps}`, "--codec=h264", `--concurrency=${concurrency}`, "--frames=0-749", "--log=error",
  ], 20 * 60_000);

  console.log("\n=== RINGKASAN (angka mesin ini — bandingkan hati-hati dengan baseline §2.3) ===");
  console.log("template      | maskot | wall   | per frame");
  for (const r of rows) {
    console.log(
      `${r.id.padEnd(13)}| ${r.mascot.padEnd(6)} | ${(r.ms / 1000).toFixed(1).padStart(4)}s | ${(r.ms / FRAMES).toFixed(0)} ms/frame`,
    );
  }
  const onAvg = rows.filter((r) => r.mascot === "on").reduce((a, r) => a + r.ms, 0) / (rows.length / 2);
  const offAvg = rows.filter((r) => r.mascot === "off").reduce((a, r) => a + r.ms, 0) / (rows.length / 2);
  console.log(`\nRata-rata scene 3 dtk : maskot ON ${(onAvg / 1000).toFixed(1)}s vs OFF ${(offAvg / 1000).toFixed(1)}s -> selisih maskot ${(((onAvg - offAvg) / offAvg) * 100).toFixed(1)}%`);
  console.log(`Video 25 dtk penuh    : ${(fullMs / 1000).toFixed(1)}s = ${(fullMs / 1000 / 25).toFixed(1)}x durasi video`);
  console.log(`Baseline §2.3 (1 vCPU): 655,6s untuk 30 dtk = 22x durasi video`);
  console.log(`Perhatian: angka ini termasuk overhead bundling per invocation; multi-core jangan dibandingkan mentah-mentah.`);
}

main().catch((err) => {
  console.error("Bench GAGAL:", err);
  process.exit(1);
});
