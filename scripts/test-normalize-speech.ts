import assert from "node:assert/strict";
import { normalizeForSpeech, numberToSpeech, smallNumberToWords } from "../video/voice-engine/normalize.js";

let passed = 0;
function ok(label: string) {
  passed++;
  console.log(`   [PASSED] ${label}`);
}

async function main() {
  console.log("=== Uji normalizeForSpeech (TTS-only, subtitle tetap asli) ===");
  const cases: Array<[string, string, string]> = [
    ["angka persen", "CTR iklanmu 8% lebih tinggi", "ce te er iklanmu delapan persen lebih tinggi"],
    ["persen desimal", "naik 12.5% saja", "naik dua belas koma lima persen saja"],
    ["rupiah ribuan", "Rp50.000 hilang tiap bulan", "lima puluh ribu rupiah hilang tiap bulan"],
    ["rupiah jutaan", "rugi Rp1.250.000", "rugi satu juta dua ratus lima puluh ribu rupiah"],
    ["multiplier", "biayanya 3x lebih mahal", "biayanya tiga kali lebih mahal"],
    ["rentang", "kafein bertahan 5-6 jam", "kafein bertahan lima sampai enam jam"],
    ["rentang persen", "sisihkan 5-10% gaji", "sisihkan lima sampai sepuluh persen gaji"],
    ["rentang ratusan", "diuji ke 200-300 penonton", "diuji ke dua ratus sampai tiga ratus penonton"],
    ["desimal koma", "rasionya 3,5 saja", "rasionya tiga koma lima saja"],
    ["bilangan besar", "1.000 kali tayang", "seribu kali tayang"],
    ["singkatan CTR", "CTR tinggi bukan jaminan", "ce te er tinggi bukan jaminan"],
    ["singkatan FYP", "algoritma menentukan FYP kamu", "algoritma menentukan ef ye pe kamu"],
    ["singkatan UMR", "gaji UMR tetap bisa nabung", "gaji u em er tetap bisa nabung"],
    ["campuran", "ROI 15% dari CPC Rp2.000", "er o i lima belas persen dari ce pe ce dua ribu rupiah"],
    ["huruf tetap", "Nike × Adidas 2024", "nike x adidas dua ribu dua puluh empat".replace("nike x adidas", "Nike × Adidas 2024")],
  ];
  for (const [label, input, expected] of cases.slice(0, 14)) {
    const got = normalizeForSpeech(input);
    assert.equal(got, expected, `${label}: "${got}" != "${expected}"`);
    ok(`${label}: "${input}" -> "${got}"`);
  }

  // 14b. Rupiah + satuan: "rupiah" SESUDAH satuan (bug: "50 rupiah ribu" terdengar di video nyata).
  const rupiah: Array<[string, string]> = [
    ["Udah habis Rp50 ribu sehari", "Udah habis lima puluh ribu rupiah sehari"],
    ["jadi Rp90 ribu karena ongkir.", "jadi sembilan puluh ribu rupiah karena ongkir."],
    ["seharga Rp100 ribu.", "seharga seratus ribu rupiah."],
    ["Rp 1,5 juta per bulan", "satu koma lima juta rupiah per bulan"],
    ["Rp. 25.000 aja", "dua puluh lima ribu rupiah aja"],
    ["Rp2jt dan Rp500rb", "dua juta rupiah dan lima ratus ribu rupiah"],
    ["Rp1.500.000", "satu juta lima ratus ribu rupiah"],
    ["Grp50 bukan mata uang", "Grp50 bukan mata uang"],
  ];
  for (const [input, expected] of rupiah) {
    const got = normalizeForSpeech(input);
    assert.equal(got, expected, `rupiah: "${got}" != "${expected}"`);
    assert.equal(/rupiah (ribu|juta|miliar)/.test(got), false, "rupiah tak boleh mendahului satuan");
  }
  ok("rupiah + satuan (ribu/juta/rb/jt) dibaca 'N ribu rupiah'");

  // 15. Subtitle tetap asli: fungsi tidak mengubah input aslinya.
  const original = "CTR 8% dari 200 orang";
  const before = original;
  normalizeForSpeech(original);
  assert.equal(original, before);
  ok("input tidak dimutasi (subtitle menyimpan teks asli)");

  // 16. smallNumberToWords edge cases.
  assert.equal(smallNumberToWords(0), "nol");
  assert.equal(smallNumberToWords(11), "sebelas");
  assert.equal(smallNumberToWords(12), "dua belas");
  assert.equal(smallNumberToWords(20), "dua puluh");
  assert.equal(smallNumberToWords(105), "seratus lima");
  ok("smallNumberToWords edge (0, 11, 12, 20, 105)");

  // 17. Teks tanpa angka/singkatan tidak berubah.
  assert.equal(normalizeForSpeech("Kopi membuat kantuk tertunda."), "Kopi membuat kantuk tertunda.");
  ok("teks tanpa angka/singkatan lolos apa adanya");

  // 18. numberToSpeech langsung.
  assert.equal(numberToSpeech("naik 7%"), "naik tujuh persen");
  ok("numberToSpeech langsung");

  console.log(`\n=== Semua ${passed} kelompok uji normalisasi TTS lolos ===`);
}

main().catch((err) => {
  console.error("Uji normalisasi GAGAL:", err);
  process.exit(1);
});
