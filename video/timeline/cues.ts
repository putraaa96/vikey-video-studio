import { WordTiming } from "./word-timings.js";

/**
 * Fase 0/1 — deteksi cue (frasa pemicu) pada timing kata.
 *
 * `cueStart(words, cue)` mengembalikan waktu mulai (ms, scene-relatif) dari
 * kata PERTAMA frasa `cue` di dalam `words`, atau null bila frasa tidak
 * ditemukan. Aturan pencocokan (deterministik, tanpa LLM):
 *  - huruf kecil, tanda baca dibuang;
 *  - token cocok bila salah satunya prefiks yang lain dengan panjang >= 4
 *    huruf (angka dibandingkan persis setelah normalisasi);
 *  - urutan token cue harus berurutan terhadap kata naskah.
 */
export function normalizeCueToken(t: string): string {
  return (t ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

/** Token cocok bila prefiks dua arah dengan panjang irisan >= 4 huruf. */
function tokenMatch(cueTok: string, word: string): boolean {
  if (!cueTok || !word) return false;
  if (cueTok === word) return true;
  const minLen = Math.min(cueTok.length, word.length);
  // Prefiks dua arah hanya untuk irisan >= 4 huruf; token lebih pendek dari
  // 4 huruf harus cocok persis (mencegah "strat" memicu "strategy").
  if (minLen < 4) return false;
  return word.startsWith(cueTok.slice(0, minLen)) || cueTok.startsWith(word.slice(0, minLen));
}

export function cueStart(words: WordTiming[], cue: string): number | null {
  const tokens = (cue ?? "")
    .split(/\s+/)
    .map(normalizeCueToken)
    .filter(Boolean);
  if (tokens.length === 0 || words.length === 0) return null;

  outer: for (let start = 0; start <= words.length - 1; start++) {
    if (!tokenMatch(tokens[0], normalizeCueToken(words[start].word))) continue;
    let wi = start;
    for (let ti = 1; ti < tokens.length; ti++) {
      wi++;
      while (wi < words.length && !tokenMatch(tokens[ti], normalizeCueToken(words[wi].word))) {
        wi++;
      }
      if (wi >= words.length) continue outer;
    }
    return words[start].startMs;
  }
  return null;
}
