/**
 * Fase 1 — perbaikan JSON deterministik (tanpa LLM).
 *
 * Model kadang mengirim JSON yang dibungkus prose/code fence, diawali BOM,
 * atau memakai koma menggantung. Dulu setiap kasus seperti ini memicu retry
 * LLM penuh (biaya terbuang — kasus nyata: Rp126/attempt script, Rp11/review).
 * Sekarang: kumpulkan kandidat JSON dari teks, perbaiki secara deterministik,
 * lalu parse kandidat pertama yang valid.
 *
 * JSON benar-benar terpotong TIDAK bisa diperbaiki di sini — dilempar dengan
 * penanda [JSON_TRUNCATED] supaya feedback retry menyarankan output ringkas.
 */

/** Ambil pasangan kurung seimbang level teratas (string & escape sadar). */
function balancedSpans(text: string, open: string, close: string): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === open) { if (depth === 0) start = i; depth++; }
    else if (ch === close) {
      depth--;
      if (depth === 0 && start >= 0) { spans.push([start, i + 1]); start = -1; }
      if (depth < 0) depth = 0;
    }
  }
  return spans;
}

/** Perbaikan aman: BOM, smart quote, koma menggantung sebelum } atau ]. */
export function repairJson(raw: string): string {
  let s = raw.replace(/^\uFEFF/, "").trim();
  s = s.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'");
  s = s.replace(/,\s*([}\]])/g, "$1");
  return s;
}

/** Kandidat JSON berurutan: fenced → objek/interval seimbang → teks penuh. */
export function jsonCandidates(text: string): string[] {
  const out: string[] = [];
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) out.push(fenced[1]);
  for (const [a, b] of [...balancedSpans(text, "{", "}"), ...balancedSpans(text, "[", "]")]) out.push(text.slice(a, b));
  out.push(text);
  return out;
}

/** Hasil parse: `{ ok: true, value }` atau `{ ok: false, truncated }`. */
export type LooseParse = { ok: true; value: unknown } | { ok: false; truncated: boolean; errors: string[] };

export function parseJsonLoose(text: string): LooseParse {
  const errors: string[] = [];
  let sawUnclosed = false;
  for (const candidate of jsonCandidates(text)) {
    const repaired = repairJson(candidate);
    try {
      return { ok: true, value: JSON.parse(repaired) };
    } catch (e) {
      const msg = (e as Error).message;
      errors.push(msg);
      // Terpotong: kurung pembuka tidak pernah tertutup pada kandidat terbaik.
      const opens = (repaired.match(/[{[]/g) ?? []).length;
      const closes = (repaired.match(/[}\]]/g) ?? []).length;
      if (opens > closes) sawUnclosed = true;
    }
  }
  return { ok: false, truncated: sawUnclosed, errors };
}

/** Pesan galat untuk feedback retry (dipakai runAgent). */
export function looseParseError(p: LooseParse, rawPreview: string): string {
  if (p.ok) throw new Error("looseParseError dipanggil pada hasil parse yang berhasil");
  if (p.truncated) {
    return `[JSON_TRUNCATED] output model terpotong di tengah JSON; buat JSON jauh lebih ringkas (persingkat teks/array), jangan mengulang struktur panjang. Detail: ${p.errors[0] ?? ""}`;
  }
  return `Model output was not valid JSON: ${p.errors[0] ?? "unknown"} | Raw: ${rawPreview.slice(0, 300)}`;
}
