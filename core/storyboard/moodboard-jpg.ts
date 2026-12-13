import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { renderCompositionStill } from "../../video/renderer/remotion-api.js";
import { loadMotionCatalog } from "../motion/preset-schema.js";
import { describeMotion, motionRules } from "../motion/describe.js";
import { resolveStyleTheme } from "./themes.js";
import { loadAssetsForStoryboards } from "../assets/screens.js";

export type MoodboardScene = { sceneIndex: number; startSecond: number; endSecond: number; voiceOver: string; storyboard: any };

/** Kata VO pada tokenId (indeks token relatif startTokenId beat); tanda baca tepi dibuang. */
function cueWordFor(storyboard: any): (tokenId: string) => string | undefined {
  const base = Number(String(storyboard?.beat?.startTokenId ?? "").split(":t")[1]);
  const words: string[] = String(storyboard?.beat?.vo ?? "").split(" ").filter(Boolean);
  const edge = ".,!?:;\"'()";
  return (tokenId) => {
    const idx = Number(tokenId.split(":t")[1]) - base;
    let w = words[idx];
    if (!w || !Number.isFinite(idx)) return undefined;
    while (w.length && edge.includes(w[0])) w = w.slice(1);
    while (w.length && edge.includes(w[w.length - 1])) w = w.slice(0, -1);
    return w || undefined;
  };
}

export type MoodboardMeta = {
  /** judul video (header lembar) */
  title?: string;
  /** jumlah kolom (default 5) */
  cols?: number;
  /** id tema warna (kosong = bawaan) */
  theme?: string;
};

/**
 * Lembar moodboard satu JPG untuk seluruh video (Fase 4B).
 * Seluruh lembar — header, palet, panel beat, timecode, narasi, catatan gerak —
 * dirender oleh composition Remotion `MoodboardSheet`; panel beat memakai
 * StoryboardLayer yang sama dengan video final (pose akhir). Catatan gerak
 * dibangkitkan dari storyboard + katalog preset, bukan teks bebas.
 * Tidak ada renderer layout kedua; bila Remotion gagal, error dilempar.
 */
export async function renderMoodboardJpg(scenes: MoodboardScene[], meta: MoodboardMeta = {}): Promise<Buffer> {
  const ordered = [...scenes].sort((a, b) => a.sceneIndex - b.sceneIndex);
  const catalog = loadMotionCatalog();
  const total = ordered.length ? Math.max(...ordered.map((s) => s.endSecond)) : 0;

  const used = new Set<string>();
  const beats = ordered.map((s, i) => {
    const els: any[] = s.storyboard?.elements ?? [];
    for (const el of els) {
      if (el.enter?.preset) used.add(el.enter.preset);
      for (const a of el.actions ?? []) if (a.preset) used.add(a.preset);
    }
    return {
      index: i + 1,
      startSecond: s.startSecond,
      endSecond: s.endSecond,
      vo: s.voiceOver,
      notes: describeMotion(els, catalog, { cueWord: cueWordFor(s.storyboard) }),
      storyboard: s.storyboard,
    };
  });

  const drift = Number(ordered[0]?.storyboard?.background?.driftPct ?? 0);
  const fps = Number(ordered[0]?.storyboard?.canvas?.fps ?? 30);
  // judul panjang dipotong di batas kata agar header lembar tidak meluber
  const rawTitle = meta.title?.trim() || "Moodboard video";
  const title = rawTitle.length <= 64 ? rawTitle : rawTitle.slice(0, 64).replace(/\s+\S*$/, "") + "…";
  const themeColors = resolveStyleTheme(meta.theme).colors;
  const props = {
    themeId: meta.theme,
    title,
    subtitle: `MOODBOARD MOTION · 1080×1920 · ${total.toFixed(1).replace(".", ",")} DETIK · ${beats.length} BEAT`,
    beats,
    cols: meta.cols ?? 5,
    palette: [
      { hex: themeColors.bg, label: "Latar + grid" },
      { hex: themeColors.ink, label: "Teks, garis" },
      { hex: themeColors.accent, label: "Aksen" },
      { hex: themeColors.sticker, label: "Stiker" },
      { hex: themeColors.chat, label: "Chat saja" },
    ],
    rules: motionRules({ driftPct: drift, fps, catalogVersion: catalog.catalogVersion, distinctPresets: used.size }),
    // aset layar (screenshot/mock) untuk elemen `screen`; tidak ada = objek kosong
    assets: await loadAssetsForStoryboards(ordered.map((s) => s.storyboard)),
  };

  const workDir = await mkdtemp(path.join(tmpdir(), "moodboard-"));
  try {
    const out = path.join(workDir, "sheet.jpg");
    await renderCompositionStill({ compositionId: "MoodboardSheet", inputProps: props, output: out, frame: 0, imageFormat: "jpeg", jpegQuality: 92 });
    return await readFile(out);
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
