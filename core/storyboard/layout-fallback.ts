import { PatternChoiceSchema, buildPattern, type BuildContext, type IntentElement, type PatternChoice } from "./patterns.js";

/**
 * Tangga perbaikan DETERMINISTIK untuk beat yang gagal di resolver/lint (mis. SAFE_AREA_OVERFLOW).
 * Tanpa panggilan LLM. Sebelumnya beat gagal tersimpan NEEDS_REVISION lalu renderer jatuh ke
 * kartu teks bawaan (layar ungu kosong 8 detik) sementara job dinyatakan selesai.
 *
 * Urutan (tiap rung dicoba sampai satu lolos):
 *  1. pola yang sama, caption berhalaman (band tetap di bawah, tidak ikut menumpuk tinggi konten);
 *  2. pola `statement` sederhana (judul + satu kartu) dari kata benda konsep;
 *  3. `statement` dengan judul 3 kata pertama (paling pendek, nyaris pasti muat).
 */
export type FallbackRung = { label: string; pattern: string; elements: IntentElement[] };

export type FallbackInput = {
  choice: PatternChoice | null;
  /** objek utama beat (concept.noun) */
  noun: string;
  tokens: BuildContext["tokens"];
  keywordTokenId?: string;
  tagText?: string;
  captionMode: "bar" | "pages";
  assets?: BuildContext["assets"];
};

const clip = (text: string, max: number) => {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 12 ? cut.slice(0, lastSpace) : cut).trim();
};

export function layoutFallbacks(input: FallbackInput): FallbackRung[] {
  const ctx = (captionMode: "bar" | "pages"): BuildContext => ({
    tokens: input.tokens, keywordTokenId: input.keywordTokenId, tagText: input.tagText, captionMode, assets: input.assets,
  });
  const rungs: FallbackRung[] = [];
  if (input.choice && input.captionMode !== "pages") {
    try { rungs.push({ label: "pola sama + caption berhalaman", pattern: input.choice.pattern, elements: buildPattern(input.choice, ctx("pages")) }); } catch { /* lanjut ke rung berikutnya */ }
  }
  const slots = (input.choice as { slots?: { heading?: { text?: string } } } | null)?.slots;
  const headingSource = slots?.heading?.text || input.noun || "Poin utama";
  const statement = (heading: string): PatternChoice => PatternChoiceSchema.parse({
    pattern: "statement",
    slots: { heading: { text: clip(heading, 40), accent: [] }, card: { title: clip(input.noun || heading, 24), mono: [] } },
  });
  try { rungs.push({ label: "statement sederhana", pattern: "statement", elements: buildPattern(statement(headingSource), ctx("pages")) }); } catch { /* ignore */ }
  try {
    const short = headingSource.split(/\s+/).slice(0, 3).join(" ");
    rungs.push({ label: "statement judul pendek", pattern: "statement", elements: buildPattern(statement(short), ctx("pages")) });
  } catch { /* ignore */ }
  return rungs;
}
