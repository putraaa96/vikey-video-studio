import "./helpers/mock-guard.js";
import assert from "node:assert/strict";
import {
  AUTO_PRESET_LABEL,
  MIN_SAMPLES,
  computeQualityStats,
  groupStats,
  isValidRating,
  sanitizeNote,
  type QualityRow,
} from "../core/studio/quality-stats.js";

/**
 * Uji MURNI statistik umpan balik kualitas (Tahap G) — tanpa DB/IO:
 *   A) rata-rata + sebaran bintang + selang kepercayaan 95%
 *   B) sampel kecil tidak pernah dinobatkan "terbaik"
 *   C) "terbaik" hanya dengan >= 2 grup qualified; imbang menandai semua
 *   D) confidence clear vs unclear (overlap selang kepercayaan)
 *   E) preset null -> "otomatis"; data kosong aman; baris rating tak valid di-skip
 *   F) validasi input rating + sanitasi catatan
 */

function rows(...items: [string, number[]][]): QualityRow[] {
  return items.flatMap(([version, ratings]) =>
    ratings.map((rating) => ({ rating, version, presetKey: null })),
  );
}

async function main() {
  console.log("=== Uji murni statistik kualitas (Tahap G) ===");
  let passed = 0;
  const ok = (label: string) => {
    passed++;
    console.log(`   [PASSED] ${label}`);
  };

  // ---- A) rata-rata + distribusi + CI95 -------------------------------------
  {
    const g = groupStats("uji", [5, 4, 4, 5, 4]);
    assert.equal(g.n, 5);
    assert.equal(g.avg, 4.4);
    assert.deepEqual(
      g.distribution,
      [
        { rating: 1, count: 0 },
        { rating: 2, count: 0 },
        { rating: 3, count: 0 },
        { rating: 4, count: 3 },
        { rating: 5, count: 2 },
      ],
      "sebaran bintang 1-5 selalu 5 baris urut",
    );
    // mean 4.4, sd sampel 0.5477, se 0.2449 -> ±0.48 -> [3.92, 4.88]
    assert.equal(g.ciLow, 3.92);
    assert.equal(g.ciHigh, 4.88);
    assert.equal(g.lowSample, false);
    assert.equal(g.best, false, "groupStats saja tidak pernah menobatkan best");
    ok("rata-rata + sebaran bintang + CI95 approx-normal dihitung benar");
  }

  // ---- B) sampel kecil tak pernah menang -------------------------------------
  {
    const r = computeQualityStats(
      rows(["kecil", [5]], ["besar", [4, 4, 4, 4, 5]]),
      (x) => x.version,
    );
    const kecil = r.groups.find((g) => g.group === "kecil")!;
    const besar = r.groups.find((g) => g.group === "besar")!;
    assert.equal(MIN_SAMPLES, 5);
    assert.equal(kecil.lowSample, true, "n=1 < MIN_SAMPLES");
    assert.equal(kecil.best, false, "avg tertinggi (5) tapi TIDAK boleh best");
    assert.equal(besar.best, false, "hanya 1 grup qualified -> tak ada yang best");
    assert.equal(r.confidence, "insufficient", "kurang grup qualified -> insufficient");
    assert.equal(r.groups[0].group, "kecil", "urutan tampil tetap avg tertinggi dulu");
    ok("sampel kecil (n<5) ditandai lowSample dan tidak pernah dinobatkan terbaik");
  }

  // ---- C) terbaik + imbang ----------------------------------------------------
  {
    const r = computeQualityStats(
      rows(["a", [5, 5, 5, 5, 5]], ["b", [2, 3, 3, 4, 4]]),
      (x) => x.version,
    );
    const a = r.groups.find((g) => g.group === "a")!;
    const b = r.groups.find((g) => g.group === "b")!;
    assert.equal(a.best, true, "a qualified terbaik (avg 5)");
    assert.equal(b.best, false);
    assert.equal(r.confidence, "clear", "CI a [5,5] vs b [2.47,3.93] tidak tumpang tindih");
    ok("dua grup qualified -> terbaik diumumkan, CI terpisah -> clear");

    const t = computeQualityStats(
      rows(["x", [4, 5, 4, 5, 4]], ["y", [5, 4, 5, 4, 4]], ["z", [5]]),
      (x) => x.version,
    );
    const gx = t.groups.find((g) => g.group === "x")!;
    const gy = t.groups.find((g) => g.group === "y")!;
    const gz = t.groups.find((g) => g.group === "z")!;
    assert.equal(gx.avg, gy.avg, "x dan y imbang");
    assert.equal(gx.best, true, "imbang -> semua yang imbang best");
    assert.equal(gy.best, true, "imbang -> semua yang imbang best");
    assert.equal(gz.best, false, "sampel kecil tidak ikut walau avg 5");
    ok("rata-rata imbang -> semua grup imbang best; grup kecil dikecualikan");
  }

  // ---- D) confidence unclear ---------------------------------------------------
  {
    const r = computeQualityStats(
      rows(["a", [5, 4, 4, 4, 5]], ["b", [4, 4, 5, 4, 4]]),
      (x) => x.version,
    );
    const a = r.groups.find((g) => g.group === "a")!;
    const b = r.groups.find((g) => g.group === "b")!;
    assert.equal(a.avg, 4.4);
    assert.equal(b.avg, 4.2);
    assert.ok(a.ciLow <= b.ciHigh, "CI tumpang tindih (3.92 <= 4.59)");
    assert.equal(a.best, true, "a avg tertinggi tetap best");
    assert.equal(b.best, false);
    assert.equal(r.confidence, "unclear", "CI dua teratas overlap -> unclear");
    ok("dua teratas CI-nya overlap -> confidence unclear (bukan clear)");
  }

  // ---- E) preset null -> "otomatis"; data kosong; baris tak valid ----------------
  {
    const keyed = computeQualityStats(
      [
        { rating: 5, version: "v1 · p1 · s1", presetKey: null },
        { rating: 4, version: "v1 · p1 · s1", presetKey: "senja-hangat" },
      ],
      (x) => x.presetKey ?? AUTO_PRESET_LABEL,
    );
    const groups = keyed.groups.map((g) => g.group);
    assert.deepEqual(groups.sort(), ["otomatis", "senja-hangat"], "preset null dikelompokkan sebagai 'otomatis'");

    const empty = computeQualityStats([], (x) => x.version);
    assert.deepEqual(empty.groups, []);
    assert.equal(empty.total, 0);
    assert.equal(empty.avgOverall, null);
    assert.equal(empty.confidence, "insufficient");

    const dirty = computeQualityStats(
      [
        { rating: 0, version: "rusak", presetKey: null }, // tidak valid -> di-skip
        { rating: 6, version: "rusak", presetKey: null },
        { rating: 2.5, version: "rusak", presetKey: null },
        { rating: 4, version: "baik", presetKey: null },
      ] as QualityRow[],
      (x) => x.version,
    );
    assert.equal(dirty.total, 1, "baris rating tak valid di-skip, tidak menggagalkan ringkasan");
    assert.equal(dirty.groups.length, 1);
    assert.equal(dirty.groups[0].group, "baik");
    ok(`preset null -> "${AUTO_PRESET_LABEL}", data kosong aman, baris tak valid di-skip`);
  }

  // ---- F) validasi input ---------------------------------------------------------
  {
    assert.equal(isValidRating(1), true);
    assert.equal(isValidRating(5), true);
    assert.equal(isValidRating(0), false);
    assert.equal(isValidRating(6), false);
    assert.equal(isValidRating(2.5), false);
    assert.equal(isValidRating("4"), false, "string tidak diterima");
    assert.equal(isValidRating(null), false);
    assert.equal(isValidRating(undefined), false);

    assert.equal(sanitizeNote("  halo dunia  "), "halo dunia");
    assert.equal(sanitizeNote(""), null, "catatan kosong -> null");
    assert.equal(sanitizeNote("    "), null);
    assert.equal(sanitizeNote(123), null, "bukan string -> null");
    assert.equal(sanitizeNote("x".repeat(600)).length, 500, "dipangkas ke 500 karakter");
    ok("validasi rating (bulat 1-5) + sanitasi catatan (trim/kosong->null/maks 500)");
  }

  console.log(`=== Semua ${passed} kelompok uji statistik kualitas lolos ===`);
}

main().catch((err) => {
  console.error("Uji statistik kualitas GAGAL:", err);
  process.exit(1);
});
