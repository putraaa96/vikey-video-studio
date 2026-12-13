import type { MotionCatalog } from "./preset-schema.js";

/**
 * Catatan gerak per beat untuk moodboard — DIBANGKITKAN dari storyboard + katalog
 * preset (bukan ditulis LLM), sehingga teksnya selalu sama dengan animasi yang
 * benar-benar dirender.
 */
const TYPE_LABEL: Record<string, string> = {
  heading: "Judul",
  caption: "Caption",
  text: "Teks",
  card: "Kartu",
  chatWindow: "Jendela chat",
  chatBubble: "Bubble",
  button: "Tombol",
  sticker: "Stiker",
  tag: "Label",
  connector: "Garis",
  mascot: "Maskot",
  barChart: "Grafik batang",
  checklist: "Daftar centang",
  screen: "Layar aset",
};

/** Urutan prioritas catatan (yang paling mencirikan gerak beat tampil lebih dulu). */
const PRIORITY = ["wordStagger", "maskReveal", "stagger", "countUp", "underlineDraw", "lightSweep", "perspectiveTilt", "wordPop", "stampHit", "drawLine", "alignLock", "popIn", "tiltSettle"];

/** Preset yang tidak layak disebut (gerak dasar / tidak informatif). */
const QUIET = new Set(["none", "fade"]);

/** Klausa pertama ringkasan (sebelum "(", ";" atau ". "), maksimum 52 karakter. */
function shortSummary(text: string): string {
  let cut = text.length;
  for (const ch of ["(", ";", ". "]) {
    const i = text.indexOf(ch);
    if (i > 0 && i < cut) cut = i;
  }
  let out = text.slice(0, cut).trim();
  if (out.endsWith(".")) out = out.slice(0, -1);
  if (out.length <= 64) return out;
  const space = out.lastIndexOf(" ", 62);
  return out.slice(0, space > 30 ? space : 62).trimEnd() + "…";
}

type El = {
  type?: string;
  enter?: { preset?: string; at?: { tokenId?: string } };
  actions?: Array<{ preset?: string; target?: string; at?: { tokenId?: string } }>;
};

export type DescribeOptions = {
  /** jumlah catatan maksimum */
  max?: number;
  /** kata VO pada tokenId (untuk menyebut KAPAN gerak terjadi) */
  cueWord?: (tokenId: string) => string | undefined;
};

export function describeMotion(elements: El[], catalog: MotionCatalog, opts: DescribeOptions = {}): string[] {
  const max = opts.max ?? 4;
  const byId = new Map(catalog.presets.map((p) => [p.id, p]));
  const seen = new Set<string>();
  const notes: string[] = [];
  const presetsInOrder: string[] = [];
  const add = (type: string, preset: string | undefined, tokenId: string | undefined) => {
    if (!preset || QUIET.has(preset)) return;
    const entry = byId.get(preset);
    if (!entry) return;
    const key = type + "|" + preset;
    if (seen.has(key)) return;
    seen.add(key);
    presetsInOrder.push(preset);
    const word = tokenId ? opts.cueWord?.(tokenId) : undefined;
    notes.push((preset === "underlineDraw" ? "Kata aksen" : (TYPE_LABEL[type] ?? type)) + ": " + shortSummary(entry.summary) + (word ? " ← “" + word + "”" : ""));
  };
  // Urutan tampil: tipe sesuai urutan elemen, aksi setelah masuk.
  for (const el of elements) add(el.type ?? "", el.enter?.preset, el.enter?.at?.tokenId);
  for (const el of elements) for (const a of el.actions ?? []) if (!a.target) add(el.type ?? "", a.preset, a.at?.tokenId);
  // Preset "penanda" gerak lebih dulu agar catatan paling informatif tidak terpotong batas jumlah.
  const order = new Map(PRIORITY.map((id, i) => [id, i]));
  const ranked = notes.map((text, i) => ({ text, rank: order.get(presetsInOrder[i]) ?? PRIORITY.length, i }));
  ranked.sort((a, b) => a.rank - b.rank || a.i - b.i);
  return ranked.slice(0, max).map((r) => r.text);
}

/** Aturan gerak ringkas untuk kotak "ATURAN GERAK" lembar moodboard. */
export function motionRules(input: { driftPct: number; fps: number; catalogVersion: string; distinctPresets: number }): string[] {
  return [
    `Satu latar tetap (krem + grid titik) dari awal sampai akhir, bergeser ${input.driftPct}% pelan.`,
    "Elemen masuk mengikuti kata kunci di VO (cue token), bukan jam tetap.",
    "Hanya transform, opacity, dan clip-path; hasil sama di setiap render.",
    `${input.distinctPresets} preset gerak dipakai · katalog v${input.catalogVersion} · ${input.fps} fps.`,
  ];
}
