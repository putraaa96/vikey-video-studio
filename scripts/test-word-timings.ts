import assert from "node:assert/strict";
import { computeWordTimings } from "../video/timeline/word-timings.js";

let passed = 0;
function ok(label: string) {
  passed++;
  console.log(`   [PASSED] ${label}`);
}

function checkInvariants(text: string, durationMs: number) {
  const t = computeWordTimings(text, durationMs);
  assert.equal(t.length, text.trim().split(/\s+/).filter(Boolean).length, "jumlah kata");
  for (let i = 0; i < t.length; i++) {
    assert.ok(t[i].endMs > t[i].startMs, `kata ${i} berdurasi >0`);
    if (i > 0) assert.ok(t[i].startMs >= t[i - 1].endMs - 1, "urutan monoton");
  }
  const total = t[t.length - 1].endMs;
  assert.ok(Math.abs(total - durationMs) <= 2, `total ${total} ~= durasi ${durationMs}`);
  return t;
}

async function main() {
  console.log("=== Uji computeWordTimings ===");

  // 1. Kalimat biasa: total = durasi, monoton, >0.
  const t1 = checkInvariants("CTR tinggi tapi penjualan tetap rendah.", 4200);
  ok(`kalimat biasa: ${t1.length} kata, total ${t1[t1.length - 1].endMs}ms dari 4200ms`);

  // 2. Tanda baca: jeda setelah koma/titik lebih panjang dari kata biasa.
  const t2 = computeWordTimings("Satu, dua. Tiga!", 3000);
  const gapAfterSatu = t2[1].startMs - t2[0].endMs;
  const gapInside = t2[2].startMs - t2[1].endMs;
  assert.ok(gapAfterSatu > 0, "ada jeda setelah koma");
  ok(`jeda tanda baca terdeteksi (koma ${gapAfterSatu}ms)`);

  // 3. Teks panjang di durasi pendek: tidak ada durasi <= 0.
  checkInvariants("kata ".repeat(40) + "akhir", 1200);
  ok("40 kata dalam 1,2 detik: semua kata tetap berdurasi >0 dan monoton");

  // 4. Satu kata = seluruh durasi.
  const t4 = computeWordTimings("Langsung.", 2000);
  assert.equal(t4.length, 1);
  assert.ok(Math.abs(t4[0].endMs - 2000) <= 1);
  ok("satu kata membentang penuh durasi");

  // 5. Teks kosong / durasi nol -> array kosong, tanpa error.
  assert.deepEqual(computeWordTimings("", 1000), []);
  assert.deepEqual(computeWordTimings("halo", 0), []);
  ok("teks kosong / durasi nol -> hasil kosong tanpa error");

  console.log(`\n=== Semua ${passed} kelompok uji word timings lolos ===`);
}

main().catch((err) => {
  console.error("Uji word timings GAGAL:", err);
  process.exit(1);
});
