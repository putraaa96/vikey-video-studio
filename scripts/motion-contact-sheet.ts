/* eslint-disable no-console */
import { mkdir, rm } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";

// ---------------------------------------------------------------------------
// Gerbang Fase 3 — contact sheet (PROMPT-v2 §5 Fase 3):
// 1 frame tengah (frame 45 dari 90) untuk TIAP template x tema (light/
// accent/dark) DENGAN dan TANPA maskot (5x3x2 = 30 tile), dirakit dengan
// FFmpeg `tile` ke samples/contact-sheet.png supaya pemilik bisa menilai
// tampilan dengan cepat.
// Susunan grid (baris = tema, kolom = template; setengah atas = maskot ON,
// setengah bawah = maskot OFF) dicetak ke log + label per tile.
// ---------------------------------------------------------------------------

const execFileAsync = promisify(execFile);

const REMOTION_DIR = path.resolve(process.cwd(), "remotion");
const TMP = path.join(REMOTION_DIR, "out", "contact-tiles");
const SAMPLES = path.resolve(process.cwd(), "samples");
const OUT = path.join(SAMPLES, "contact-sheet.png");
const FRAME = 60; // frame tengah-akhir (2.0 dtk) — kebanyakan reveal cue sudah terjadi

const TEMPLATES = ["kinetic_text", "phone_mock", "ui_cards", "checklist", "cta_card"] as const;
const THEMES = ["light", "accent", "dark"] as const;

interface SpecProps {
  kinetic_text: Record<string, unknown>;
  phone_mock: Record<string, unknown>;
  ui_cards: Record<string, unknown>;
  checklist: Record<string, unknown>;
  cta_card: Record<string, unknown>;
}

const PROPS: SpecProps = {
  kinetic_text: {
    template: "kinetic_text",
    props: { text: "Konten bagus itu soal timing, bukan keberuntungan.", emphasis: ["timing"] },
    mascotPose: "wave",
  },
  phone_mock: {
    template: "phone_mock",
    props: {
      header: "Katalog produk",
      subheader: "Baris dari naskah, bukan karangan",
      rows: [
        { title: "Kaos oversize premium", tag: "baru" },
        { title: "Kemeja flanel soft", tag: "cek" },
      ],
      actionLabel: "Lihat semua",
      actionCue: "keberuntungan",
    },
    mascotPose: "point",
  },
  ui_cards: {
    template: "ui_cards",
    props: {
      cards: [
        { hud: "MANFAAT", title: "Hemat waktu produksi", items: ["Draft otomatis", "Narasi sinkron"] },
        { hud: "HASIL", title: "Konsisten tiap hari", items: ["Template motion"] },
      ],
    },
    mascotPose: "idle",
    mascotExpression: "happy",
  },
  checklist: {
    template: "checklist",
    props: {
      title: "Cek sebelum posting",
      items: [
        { text: "Hook jelas 3 detik", cue: "timing" },
        { text: "Subtitle sinkron suara", cue: "bukan" },
      ],
      actionLabel: "Simpan",
    },
    mascotPose: "point",
  },
  cta_card: {
    template: "cta_card",
    props: {
      brandName: "Vikey Studio",
      tagline: "Video pendek, tanpa drama produksi.",
      points: ["Teks sinkron suara", "CTA dari brief"],
      ctaText: "Simpan video ini dulu",
    },
    mascotPose: "thumbsup",
    mascotExpression: "happy",
  },
};

function wordTimings(text: string, totalMs: number) {
  const words = text.split(/\s+/);
  const per = Math.floor(totalMs / words.length);
  return words.map((w, i) => ({ word: w, startMs: i * per, endMs: (i + 1) * per }));
}

async function still(props: Record<string, unknown>, out: string): Promise<void> {
  const propsFile = `${out}.props.json`;
  const { writeFile } = await import("node:fs/promises");
  await writeFile(
    propsFile,
    JSON.stringify({
      specJson: props,
      brandAccent: null,
      wordTimings: wordTimings("Konten bagus itu soal timing, bukan keberuntungan.", 2800),
      durationInFrames: 90,
    }),
  );
  const cliJs = path.join(REMOTION_DIR, "node_modules", "@remotion", "cli", "remotion-cli.js");
  await execFileAsync(
    process.execPath,
    [cliJs, "still", "src/index.tsx", "MotionScene", out, `--props=${propsFile}`, `--frame=${FRAME}`, "--log=error"],
    { cwd: REMOTION_DIR, timeout: 5 * 60_000, maxBuffer: 32 * 1024 * 1024 },
  );
}

async function labelAndTile(tiles: string[], labels: string[]): Promise<void> {
  const font = process.platform === "win32" ? "C\\:/Windows/Fonts/arial.ttf" : "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf";
  // Label per tile -> labeled-*.png
  const labeled: string[] = [];
  for (const [i, tile] of tiles.entries()) {
    const labeledOut = path.join(TMP, `labeled-${i}.png`);
    await execFileAsync("ffmpeg", [
      "-y", "-hide_banner", "-loglevel", "error",
      "-i", tile,
      "-vf",
      `drawbox=x=0:y=0:w=1080:h=86:color=black@0.55:t=fill,` +
        `drawtext=fontfile='${font}':text='${labels[i].replace(/:/g, "\\:").replace(/'/g, "")}':` +
        `fontcolor=white:fontsize=44:x=24:y=18`,
      "-frames:v", "1",
      labeledOut,
    ]);
    labeled.push(labeledOut);
  }
  // Tile 5 kolom x 6 baris, tiap tile di-scale 270x480.
  const cols = TEMPLATES.length;
  const listFile = path.join(TMP, "tiles.txt");
  const { writeFile } = await import("node:fs/promises");
  await writeFile(listFile, labeled.map((f) => `file '${f.replace(/\\/g, "/")}'`).join("\n"));
  await execFileAsync("ffmpeg", [
    "-y", "-hide_banner", "-loglevel", "error",
    "-f", "concat", "-safe", "0", "-i", listFile,
    "-vf", `scale=270:480,tile=${cols}x${labeled.length / cols}`,
    "-frames:v", "1",
    OUT,
  ]);
}

async function main() {
  await rm(TMP, { recursive: true, force: true });
  await mkdir(TMP, { recursive: true });
  await mkdir(SAMPLES, { recursive: true });

  const tiles: string[] = [];
  const labels: string[] = [];

  // Urutan: maskot ON dulu (3 baris tema), lalu maskot OFF (3 baris tema);
  // dalam satu baris: kolom = template.
  for (const mascot of [true, false]) {
    for (const theme of THEMES) {
      for (const t of TEMPLATES) {
        const out = path.join(TMP, `${t}-${theme}-${mascot ? "on" : "off"}.png`);
        process.stdout.write(`   render ${t} ${theme} maskot=${mascot ? "on " : "off"}... `);
        await still({ ...PROPS[t], theme, mascot }, out);
        console.log("ok");
        tiles.push(out);
        labels.push(`${mascot ? "ON " : "OFF"} ${t} ${theme}`);
      }
    }
  }

  await labelAndTile(tiles, labels);
  console.log(`\ncontact sheet: ${OUT}`);
  console.log("Susunan: 5 kolom (kinetic_text, phone_mock, ui_cards, checklist, cta_card)");
  console.log("         6 baris  (3 baris atas maskot ON, 3 baris bawah OFF; tiap set: light, accent, dark)");
}

main().catch((err) => {
  console.error("Contact sheet GAGAL:", err);
  process.exit(1);
});
