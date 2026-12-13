import { PATTERN_IDS, type PatternId } from "./patterns.js";

/**
 * Aturan variasi pola antar beat (deterministik):
 *  - dua beat berurutan tidak boleh memakai pola yang sama;
 *  - satu pola maksimal `maxPerPattern` kali per video (≥ 2; naik bila beat > jumlah pola);
 *  - `cta` tidak pernah diganti (hanya penutup).
 */

/** Urutan pengganti per pola (yang paling dekat maknanya lebih dulu). */
const ALTERNATES: Record<PatternId, PatternId[]> = {
  "screen-demo": ["flow-cards", "checklist", "statement", "compare-cards"],
  "chat-demo": ["handoff", "flow-cards", "step-strip", "checklist", "compare-cards", "statement"],
  "compare-cards": ["data-bars", "flow-cards", "checklist", "statement", "step-strip", "handoff", "chat-demo"],
  "step-strip": ["flow-cards", "checklist", "compare-cards", "statement", "handoff", "chat-demo"],
  "flow-cards": ["step-strip", "checklist", "handoff", "compare-cards", "statement", "chat-demo"],
  handoff: ["flow-cards", "chat-demo", "checklist", "compare-cards", "step-strip", "statement"],
  statement: ["checklist", "compare-cards", "flow-cards", "step-strip", "handoff", "chat-demo"],
  "data-bars": ["compare-cards", "statement", "checklist", "flow-cards"],
  checklist: ["step-strip", "flow-cards", "statement", "compare-cards", "handoff"],
  "icon-scene": ["statement", "flow-cards", "checklist", "compare-cards"],
  scene: ["icon-scene", "compare-cards", "flow-cards", "statement"],
  cta: ["statement"],
};

export const maxPerPattern = (beats: number) => Math.max(2, Math.ceil(beats / (PATTERN_IDS.length - 1)));
/**
 * `scene` sebagai pola UTAMA (bawaan sejak 2026-10-14, uji set 2 & 3): tanpa batas jumlah dan boleh
 * berturut-turut. STORYBOARD_SCENE=mixed = campuran lama (scene maks 3/8 beat); =0 = scene mati.
 */
export const scenePrimary = () => process.env.STORYBOARD_SCENE !== "0" && process.env.STORYBOARD_SCENE !== "mixed";
/** Pola yang dikecualikan dari larangan "dua beat berurutan sama". */
const repeatable = (p: string) => p === "scene" && scenePrimary();
/** `scene` dirakit per beat (formasi/benda berbeda), jadi boleh +1 kali; pola lain = maxPerPattern. */
export const capFor = (pattern: string, beats: number) =>
  pattern === "scene" && scenePrimary() ? beats : maxPerPattern(beats) + (pattern === "scene" ? 1 : 0);

export function enforceArcVariety(patterns: PatternId[]): PatternId[] {
  const out = [...patterns];
  const used = new Map<string, number>();
  const bad = (p: PatternId, i: number) =>
    (!repeatable(p) && i > 0 && out[i - 1] === p) || (used.get(p) ?? 0) >= capFor(p, out.length) || (!repeatable(p) && i < out.length - 1 && patterns[i + 1] === p && out[i + 1] === p);
  for (let i = 0; i < out.length; i++) {
    let p = out[i];
    if (p !== "cta" && bad(p, i)) {
      const alt = ALTERNATES[p].find((c) => c !== "cta" && !bad(c, i));
      if (alt) p = alt;
    }
    out[i] = p;
    used.set(p, (used.get(p) ?? 0) + 1);
  }
  return out;
}

/** Pola yang tidak boleh dipilih untuk beat `index` (tetangga + pola yang sudah penuh), selain usulan arc-nya. */
export function forbiddenPatternsFor(arc: string[], index: number): string[] {
  const own = arc[index];
  const out = new Set<string>();
  if (index > 0 && !repeatable(arc[index - 1])) out.add(arc[index - 1]);
  if (index < arc.length - 1 && !repeatable(arc[index + 1])) out.add(arc[index + 1]);
  const counts = new Map<string, number>();
  arc.forEach((p, i) => { if (i !== index) counts.set(p, (counts.get(p) ?? 0) + 1); });
  for (const [p, n] of counts) if (n >= capFor(p, arc.length)) out.add(p);
  out.delete(own);
  return [...out];
}

export type VarietyReport = { ratio: number; distinct: number; total: number; warnings: string[] };

/** Metrik variasi = pola berbeda / jumlah beat (+ peringatan pelanggaran). */
export function patternVariety(patterns: string[]): VarietyReport {
  const warnings: string[] = [];
  patterns.forEach((p, i) => { if (i > 0 && patterns[i - 1] === p && !repeatable(p)) warnings.push(`beat ${i} dan ${i + 1} memakai pola sama "${p}"`); });
  const counts = new Map<string, number>();
  for (const p of patterns) counts.set(p, (counts.get(p) ?? 0) + 1);
  for (const [p, n] of counts) if (n > capFor(p, patterns.length)) warnings.push(`pola "${p}" dipakai ${n}× (maks ${capFor(p, patterns.length)})`);
  const distinct = counts.size;
  return { ratio: patterns.length ? distinct / patterns.length : 1, distinct, total: patterns.length, warnings };
}
