/**
 * Tahap G lapisan Studio: statistik umpan balik kualitas — modul MURNI
 * (tanpa DB/IO) supaya mudah diuji dan dipakai ulang.
 *
 * Aturan kejujuran statistik yang disengaja (tujuan Tahap G: mengetahui
 * versi/prompt/preset MANA yang benar-benar lebih baik, bukan kebetulan
 * sampel kecil):
 *  - grup dengan n < MIN_SAMPLES ditandai lowSample dan TIDAK PERNAH
 *    dinobatkan "terbaik", walau rata-ratanya tertinggi;
 *  - "terbaik" hanya diumumkan bila >= 2 grup memenuhi syarat sampel;
 *    imbang (rata-rata sama) menandai semua yang imbang;
 *  - confidence "clear" hanya jika selang kepercayaan 95% dua teratas
 *    TIDAK tumpang tindih; selain itu "unclear"; kurang data -> "insufficient".
 */

export const MIN_SAMPLES = 5;
/** Label untuk rating tanpa preset eksplisit (stylePresetKey null). */
export const AUTO_PRESET_LABEL = "otomatis";

export interface QualityRow {
  rating: number;
  /** Label grup versi, mis. "v1.5 · script-v3 · 3.0". */
  version: string;
  /** Preset key saat rating pertama disimpan; null = otomatis. */
  presetKey: string | null;
}

export interface StarCount {
  rating: number; // 1..5
  count: number;
}

export interface GroupQualityStats {
  /** Nilai grup (key versi, atau label preset "otomatis"). */
  group: string;
  n: number;
  /** Rata-rata rating (dibulatkan 2 desimal). */
  avg: number;
  /** Selang kepercayaan 95% (approx normal), dijepit ke [1,5]. */
  ciLow: number;
  ciHigh: number;
  /** Sebaran bintang 1..5 (selalu 5 baris, urut). */
  distribution: StarCount[];
  /** true bila n < MIN_SAMPLES (tidak pernah jadi "terbaik"). */
  lowSample: boolean;
  /** true hanya untuk grup qualified dengan rata-rata tertinggi (bisa imbang). */
  best: boolean;
}

export type QualityConfidence = "clear" | "unclear" | "insufficient";

export interface QualityStatsResult {
  groups: GroupQualityStats[]; // urut avg desc, lalu nama grup
  total: number;
  /** Rata-rata keseluruhan (null bila tidak ada data). */
  avgOverall: number | null;
  confidence: QualityConfidence;
}

/** Rating valid: bilangan bulat 1..5 (bukan string, bukan pecahan). */
export function isValidRating(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 5;
}

/**
 * Catatan opsional: dipangkas, kosong -> null, maks 500 karakter.
 * Diterapkan di server supaya batas tidak bergantung pada UI.
 */
export function sanitizeNote(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim().slice(0, 500);
  return s.length ? s : null;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function clamp1to5(v: number): number {
  return Math.min(5, Math.max(1, v));
}

/** Statistik satu grup: rata-rata, CI95 approx-normal, sebaran bintang. */
export function groupStats(group: string, ratings: number[]): GroupQualityStats {
  const n = ratings.length;
  const distribution: StarCount[] = [1, 2, 3, 4, 5].map((r) => ({
    rating: r,
    count: ratings.filter((x) => x === r).length,
  }));
  if (n === 0) {
    return { group, n: 0, avg: 0, ciLow: 0, ciHigh: 0, distribution, lowSample: true, best: false };
  }
  const mean = ratings.reduce((a, b) => a + b, 0) / n;
  const variance = n > 1
    ? ratings.reduce((acc, x) => acc + (x - mean) ** 2, 0) / (n - 1)
    : 0;
  const se = Math.sqrt(variance / n);
  const half = 1.96 * se;
  return {
    group,
    n,
    avg: round2(mean),
    ciLow: round2(clamp1to5(mean - half)),
    ciHigh: round2(clamp1to5(mean + half)),
    distribution,
    lowSample: n < MIN_SAMPLES,
    best: false, // diisi ringkasan
  };
}

/**
 * Ringkasan per grup. `keyOf` memilih kunci grup per baris (versi / preset);
 * untuk preset gunakan (r) => r.presetKey ?? AUTO_PRESET_LABEL.
 */
export function computeQualityStats(
  rows: QualityRow[],
  keyOf: (r: QualityRow) => string,
): QualityStatsResult {
  const byGroup = new Map<string, number[]>();
  for (const r of rows) {
    if (!isValidRating(r.rating)) continue; // baris tak valid di-skip, bukan menggagalkan ringkasan
    const key = keyOf(r);
    const list = byGroup.get(key);
    if (list) list.push(r.rating);
    else byGroup.set(key, [r.rating]);
  }

  const groups = [...byGroup.entries()].map(([group, ratings]) => groupStats(group, ratings));
  // tampil: avg tertinggi dulu; imbang -> nama grup alfabetis (deterministik)
  groups.sort((a, b) => (b.avg !== a.avg ? b.avg - a.avg : a.group.localeCompare(b.group)));

  const qualified = groups.filter((g) => !g.lowSample);
  let confidence: QualityConfidence = "insufficient";
  if (qualified.length >= 2) {
    const topAvg = Math.max(...qualified.map((g) => g.avg));
    const winners = qualified.filter((g) => g.avg === topAvg);
    // "terbaik" hanya diumumkan bila >= 2 grup qualified; imbang -> semua.
    for (const g of winners) g.best = true;

    const [a, b] = [...qualified].sort((x, y) => (y.avg !== x.avg ? y.avg - x.avg : x.group.localeCompare(y.group)));
    const overlap = a.ciLow <= b.ciHigh && b.ciLow <= a.ciHigh;
    confidence = overlap ? "unclear" : "clear";
  }

  const all = rows.filter((r) => isValidRating(r.rating)).map((r) => r.rating);
  return {
    groups,
    total: all.length,
    avgOverall: all.length ? round2(all.reduce((a, b) => a + b, 0) / all.length) : null,
    confidence,
  };
}
