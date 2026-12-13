import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { isHeroIconId } from "./hero-icons.js";

/**
 * Katalog metafora visual KURASI (config/visual-metaphors.json) — sumber kata kunci
 * bahasa Indonesia untuk memilih ikon (emojibase tak punya locale `id`).
 *
 * Urutan keputusan visual per beat (deterministik, LLM hanya memilih dari daftar tertutup):
 *  1. kurasi: kata di VO -> metafora -> ikon kandidat (modul ini);
 *  2. LLM memilih dari kandidat itu saja (choiceIntegrityIssue menolak ikon lain);
 *  3. tanpa kandidat -> `icon-scene` tidak boleh; jatuh ke pola lain (kartu angka/statement = tipografi).
 * Hasil pilihan tersimpan sebagai elemen storyboard (ikon + cue token) sehingga render deterministik.
 */

export const MetaphorSchema = z.object({
  id: z.string().regex(/^[a-zA-Z][a-zA-Z0-9]*$/),
  label: z.string().min(2).max(60),
  triggers: z.array(z.string().min(2).max(40)).min(2),
  emosi: z.enum(["positif", "negatif", "urgent", "tenang", "percaya"]),
  heroes: z.array(z.string()).min(1).max(3),
  layoutHint: z.string(),
  prefersNumber: z.boolean(),
}).strict().superRefine((m, ctx) => {
  for (const h of m.heroes) if (!isHeroIconId(`ph:${h}`)) ctx.addIssue({ code: "custom", message: `ikon "${h}" pada metafora "${m.id}" tidak ada di hero-icons` });
});
export type Metaphor = z.infer<typeof MetaphorSchema>;

const CatalogSchema = z.object({ version: z.string(), note: z.string().optional(), metaphors: z.array(MetaphorSchema).min(30) })
  .strict()
  .superRefine((c, ctx) => {
    const seen = new Set<string>();
    for (const m of c.metaphors) { if (seen.has(m.id)) ctx.addIssue({ code: "custom", message: `id metafora ganda: ${m.id}` }); seen.add(m.id); }
  });
export type MetaphorCatalog = z.infer<typeof CatalogSchema>;

let cached: MetaphorCatalog | null = null;
export function loadMetaphorCatalog(file = path.resolve(process.cwd(), "config", "visual-metaphors.json")): MetaphorCatalog {
  if (cached && file.endsWith("visual-metaphors.json")) return cached;
  const parsed = CatalogSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  if (file.endsWith("visual-metaphors.json")) cached = parsed;
  return parsed;
}

const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Kata pemicu cocok bila: frasa ada utuh; atau kata VO berawalan pemicu (>=4 huruf: "iklannya" ~ "iklan");
 * pemicu pendek (<4 huruf: wa, hp, dm, cs) hanya cocok persis supaya tidak salah tangkap. */
export function triggerMatches(voNorm: string, voWords: string[], trigger: string): boolean {
  const t = norm(trigger);
  if (!t) return false;
  if (t.includes(" ")) return ` ${voNorm} `.includes(` ${t} `);
  if (t.length < 4) return voWords.includes(t);
  return voWords.some((w) => w === t || w.startsWith(t) || (w.length >= 5 && t.startsWith(w)));
}

export type MetaphorCandidate = { metaphor: Metaphor; score: number; matched: string[] };

/** Kandidat metafora untuk satu beat, terbaik dulu (skor = jumlah pemicu cocok; frasa dihitung 2). */
export function metaphorCandidates(vo: string, limit = 8, catalog: MetaphorCatalog = loadMetaphorCatalog()): MetaphorCandidate[] {
  const voNorm = norm(vo);
  const words = voNorm.split(" ").filter(Boolean);
  const scored: MetaphorCandidate[] = [];
  for (const metaphor of catalog.metaphors) {
    const matched = metaphor.triggers.filter((t) => triggerMatches(voNorm, words, t));
    if (!matched.length) continue;
    const score = matched.reduce((n, t) => n + (norm(t).includes(" ") ? 2 : 1), 0);
    scored.push({ metaphor, score, matched });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Ikon yang boleh dipakai `icon-scene` untuk beat ini (gabungan ikon kandidat). */
export function candidateIconNames(vo: string): string[] {
  return [...new Set(metaphorCandidates(vo).flatMap((c) => c.metaphor.heroes))];
}

/** Kandidat untuk prompt LLM: satu baris per metafora, ikon yang boleh dipilih tercantum. */
export function metaphorsForPrompt(vo: string): string {
  const c = metaphorCandidates(vo);
  if (!c.length) return "(tidak ada kandidat metafora untuk beat ini — JANGAN memakai icon-scene)";
  return c.map((x) => `- ${x.metaphor.id} (${x.metaphor.label}, ${x.metaphor.emosi}): ikon ${x.metaphor.heroes.join(" | ")} — cocok dengan kata: ${x.matched.slice(0, 3).join(", ")}`).join("\n");
}

/** Ringkas untuk perencana busur: id metafora yang cocok (kosong = beat tak layak icon-scene). */
export function metaphorHint(vo: string): string[] {
  return metaphorCandidates(vo, 3).map((c) => c.metaphor.id);
}
