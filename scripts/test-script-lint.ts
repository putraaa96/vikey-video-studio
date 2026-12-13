/**
 * Fase 2 — lint script deterministik.
 *   npx tsx scripts/test-script-lint.ts
 * Murni (tanpa DB/LLM): panjang beat, beat kembar, klise sebagai warning,
 * dan output mock-provider harus lolos tanpa error.
 */
import assert from "node:assert/strict";
import { lintScript, salientTokens, promisedCount, SCRIPT_V9_EXAMPLE_LINES, beatIssues } from "../core/script/lint.js";
import { pickBestScript, scriptJudgePrompt } from "../core/script/judge.js";
import { validateCtaAgainstBrief } from "../core/validator/schemas.js";
import { reconcileReview, scriptFindings } from "../agents/review/index.js";

let passed = 0;
const ok = (label: string) => { passed++; console.log(`   [PASSED] ${label}`); };

// 1) script sehat -> tanpa error
{
  const r = lintScript({
    hook: "Landing page ramai, yang beli cuma dua orang.",
    narration: [
      "Masalahnya bukan trafik, tapi penawaran yang tidak jelas.",
      "Bayangkan toko yang penuh pengunjung tapi etalasenya kosong.",
      "Tulis satu penawaran jelas di halaman utamamu hari ini.",
    ],
    cta: "Simpan video ini biar ingat sebelum ganti desain.",
  });
  assert.deepEqual(r.errors, []);
  ok("script sehat -> tanpa error");
}
// 2) narration lebih dari 20 kata -> error dengan label beat
{
  const r = lintScript({
    hook: "Hook pendek.",
    narration: [
      "Ini kalimat sangat panjang yang melebihi dua puluh kata karena berisi banyak penjelasan tambahan yang seharusnya tidak perlu dimasukkan ke beat pendek ini sama sekali.",
      "dua",
      "tiga",
    ],
    cta: "Simpan.",
  });
  assert.ok(r.errors.some((e) => e.startsWith("narration[0]:")), `errors=${JSON.stringify(r.errors)}`);
  ok("beat > 20 kata -> error narration[0]");
}
// 3) beat kembar secara makna -> error
{
  const r = lintScript({
    hook: "Hook.",
    narration: [
      "Trafik tinggi belum tentu menghasilkan penjualan produk.",
      "Penjualan produk belum tentu menghasilkan trafik tinggi.",
      "Perbaiki penawaran di halaman utamamu.",
    ],
    cta: "Simpan video ini.",
  });
  assert.ok(r.errors.some((e) => e.includes("kembar secara makna")), `errors=${JSON.stringify(r.errors)}`);
  ok("beat kembar makna (overlap >= 90%) -> error");
}
// 4) klise -> WARNING, bukan error (mock tetap lolos)
{
  const r = lintScript({
    hook: "Tahukah kamu bahwa iklan bisa habis tanpa hasil?",
    narration: ["Contohnya budget 100 ribu habis dalam sejam.", "Masalahnya di targeting yang terlalu luas.", "Persempit audiens ke satu kota dulu."],
    cta: "Ikuti untuk tips berikutnya.",
  });
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.some((w) => w.includes("tahukah kamu")));
  assert.ok(r.warnings.some((w) => w.includes("contohnya")));
  ok("klise 'tahukah kamu'/'contohnya' -> warning saja");
}
// 5) output gaya mock-provider lolos tanpa error
{
  const r = lintScript({
    hook: "Banyak orang salah paham soal CTR.",
    narration: [
      "Definisi dan kesalahpahaman umum soal CTR sering tertukar.",
      "Contoh nyata membantah anggapan keliru itu ada di dashboard iklan.",
      "Langkah praktis yang bisa langsung diterapkan: cek posisi link.",
    ],
    cta: "Simpan video ini biar nggak lupa: CTR.",
  });
  assert.deepEqual(r.errors, [], `errors=${JSON.stringify(r.errors)}`);
  ok("output gaya mock provider lolos (lint tidak mematahkan test offline)");
}
// 6) beat kosong -> error
{
  const r = lintScript({ hook: "", narration: ["satu", "dua", "tiga"], cta: "Simpan" });
  assert.ok(r.errors.some((e) => e.includes("hook")));
  ok("beat kosong -> error");
}
// 7) salientTokens membuang stopword
{
  const t = salientTokens("Yang banyak orang soal landing page");
  assert.ok(t.has("landing") && t.has("page") && !t.has("yang") && !t.has("banyak"));
  ok("salientTokens membuang stopword");
}

// 8) v7: CTA salinan judul = error; saran menumpuk/klise/tanpa angka = warning; script bagus bersih
{
  const topic = "Jasa laundry kiloan: cara bikin pelanggan balik lagi lewat WhatsApp tanpa ribet";
  const bad = {
    hook: "Pelanggan laundry kiloan rame pas awal bulan doang, abis itu ngilang ke sebelah?",
    narration: [
      "Bukan cuma kirim cucian sudah selesai, pakai Label di WhatsApp Business buat tandai siklus cuci pelanggan.",
      "Misal kurir mau lewat kompleks pelanggan, kirim chat hari ke-5 soal cucian mingguannya.",
      "Pakai Quick Reply buat nota digital biar admin nggak ngetik ulang, pasang Status WA promo parfum pas hari sepi.",
    ],
    cta: "Simpan video ini biar nggak lupa cara bikin pelanggan laundry kiloan balik lagi lewat WhatsApp tanpa ribet.",
  };
  const r = lintScript(bad, { topic });
  assert.ok(r.errors.some((e) => e.includes("menyalin judul")), "CTA salinan judul -> error");
  assert.ok(r.warnings.some((w) => w.includes("menumpuk")), "saran menumpuk -> warning");
  assert.ok(r.warnings.some((w) => w.includes("bukan berarti")), "kontras klise -> warning");
  assert.ok(lintScript({ hook: "Hari pertama sepi?", narration: ["Satu chat.", "Dua chat.", "Tiga chat."], cta: "Simpan ya." }, { topic: "x" }).warnings.length === 0, "ada angka -> tak ada warning angka");
  assert.ok(lintScript({ hook: "Sepi terus?", narration: ["Foto kaku.", "Bahan tipis.", "Rekam video."], cta: "Simpan ya." }).warnings.some((w) => w.includes("angka")), "tanpa angka -> warning");
  const good = {
    hook: "Pesanan krik-krik padahal iklan Rp200 ribu sehari?",
    narration: [
      "Pembeli buka halaman, lihat foto kaku, lalu keluar dalam 5 detik.",
      "Misal baju satin: tanpa video jatuhnya, orang takut bahannya tipis.",
      "Rekam video fitting 15 detik untuk satu produk jagoan hari ini.",
    ],
    cta: "Simpan ini, lalu rekam video fitting pertamamu malam ini sebelum iklan besok naik.",
  };
  const g = lintScript(good, { topic: "toko online baju sepi walau sudah pasang iklan Shopee dan TikTok Ads" });
  assert.equal(g.errors.length + g.warnings.length, 0, "script bagus bersih");
  ok("v7: CTA salinan judul, saran menumpuk, klise, angka");
}

// 8b) janji jumlah di judul + penegakan jenis CTA
{
  assert.equal(promisedCount("Warung kopi kecil: 3 kesalahan iklan Instagram"), 3);
  assert.equal(promisedCount("lima cara hemat budget iklan"), 5);
  assert.equal(promisedCount("Kenapa toko online sepi"), null);
  assert.equal(promisedCount("Diskon 50 persen"), null, "angka tanpa kata daftar bukan janji");
  const topic = "Warung kopi kecil: 3 kesalahan iklan Instagram yang bikin budget habis";
  const one = { hook: "Modal Rp50 ribu habis sehari?", narration: ["Coba cek radius iklan se-kota.", "Orang 15 km tak akan datang.", "Ubah radius jadi 3-5 km hari ini."], cta: "Simpan langkah ini." };
  assert.ok(lintScript(one, { topic }).errors.some((e) => e.includes("menjanjikan 3 item")), "janji 3 tapi hanya satu bahasan -> error");
  const three = { ...one, hook: "3 kesalahan iklan bikin Rp50 ribu habis sehari!", narration: ["Pertama: radius se-kota, orang 15 km tak datang.", "Kedua: jam tayang 2 pagi, warung tutup.", "Ketiga: foto kopi gelap, tak menggoda."] };
  assert.equal(lintScript(three, { topic }).errors.length, 0, "tiga item bertanda urutan lolos");
  assert.ok(lintScript(one, { topic: "5 cara hemat iklan" }).warnings.some((w) => w.includes("5 item")), "janji selain 3 -> warning");
  assert.throws(() => validateCtaAgainstBrief("Pasang label sekarang.", { cta: { type: "save", text: "Simpan video ini" } }), /tidak selaras/, "CTA bawaan save wajib mengandung ajakan simpan");
  validateCtaAgainstBrief("Simpan buat dicek ulang nanti.", { cta: { type: "save", text: "Simpan video ini" } });
  ok("janji jumlah judul + jenis CTA ditegakkan");
}

// 9) review: keputusan diturunkan dari scene repair; skor = rata-rata; CTA salinan judul memaksa repair
{
  const base = { hook_strength: 10, pacing: 10, visual_sync: 10, factual_accuracy: 8, overall_score: 10, decision: "NEEDS_REPAIR" as const,
    scene_reviews: [0, 1, 2, 3, 4].map((i) => ({ scene_id: i, pacing: 10, issue: "none", action: "keep" as const })) };
  const clean = reconcileReview(base, []);
  assert.equal(clean.decision, "APPROVED", "tanpa scene repair -> APPROVED (bukan NEEDS_REPAIR asal)");
  assert.equal(clean.overall_score, 9.5, "overall = rata-rata dimensi");
  const topic = "Jasa laundry kiloan: cara bikin pelanggan balik lagi lewat WhatsApp tanpa ribet";
  const f = scriptFindings({ hook: "Sepi?", narration: ["a b c", "d e f", "g h i"], cta: "Simpan video ini biar nggak lupa cara bikin pelanggan laundry kiloan balik lagi lewat WhatsApp tanpa ribet." }, topic);
  const forced = reconcileReview(base, f);
  assert.equal(forced.decision, "NEEDS_REPAIR");
  assert.equal(forced.scene_reviews[4].action, "repair", "scene terakhir (CTA) dipaksa repair");
  ok("review: decision/overall deterministik + CTA salinan judul dipaksa repair");
}

// 10) hook maksimal ~3 detik (8 kata)
{
  const base = { narration: ["Satu hal.", "Dua hal.", "Tiga hal."], cta: "Simpan ya." };
  assert.deepEqual(lintScript({ ...base, hook: "Chat WA numpuk, pembeli kabur ke toko sebelah?" }).errors, [], "hook 8 kata lolos");
  const r = lintScript({ ...base, hook: "Lagi packing pesanan, 15 chat WA numpuk nggak kebales. Pas sempat buka, pelanggan udah checkout di toko sebelah." });
  assert.ok(r.errors.some((e) => e.startsWith("hook:") && e.includes("maks 8")), "hook 17 kata ditolak");
  ok("hook maksimal 8 kata (~3 detik)");
}

// 11) script v9: lint ketat
{
  const good = {
    hook: "Iklan jalan terus, chat masuk cuma dua?",
    narration: [
      "Saldo Rp200 ribu habis dalam dua hari karena iklan tayang ke semua umur.",
      "Yang klik malah anak sekolah, padahal kamu jual perlengkapan bayi.",
      "Batasi umur 22 sampai 35 tahun di pengaturan audiens sore ini.",
    ],
    cta: "Simpan, lalu ubah batas umur iklanmu sebelum saldo terisi lagi.",
  };
  assert.deepEqual(lintScript(good, { strict: true }).errors, [], "naskah ketat yang sehat lolos");

  const plain = { hook: "Balas chat lambat bikin rugi?", narration: ["Pelayanan cepat bikin pelanggan percaya.", "Pelanggan suka toko yang ramah.", "Pakai template salam yang sopan."], cta: "Simpan buat dicoba." };
  assert.deepEqual(lintScript(plain).errors, [], "tanpa strict: perilaku v8 (hanya warning)");
  const e = lintScript(plain, { strict: true }).errors;
  assert.ok(e.some((x) => x.includes("angka/satuan")), "ketat: tanpa angka -> error");
  assert.ok(e.some((x) => x.includes("PERUBAHAN")), "ketat: tanpa beat perubahan -> error");

  const cliche = lintScript({ ...good, hook: "Tahukah kamu iklanmu boros?" }, { strict: true }).errors;
  assert.ok(cliche.some((x) => x.startsWith("hook:") && x.includes("tahukah")), "ketat: klise di hook -> error");

  const same = lintScript({ ...good, narration: ["Saldo iklan Rp200 ribu habis dua hari.", "Saldo iklan tayang ke anak sekolah.", "Batasi umur 22 sampai 35 tahun."] }, { strict: true }).errors;
  assert.ok(same.some((x) => x.includes("pola sama")), "ketat: pembuka narasi seragam -> error");

  const copy = lintScript({ ...good, narration: [good.narration[0], "Pembeli kaget di layar terakhir, lalu pergi.", good.narration[2]] }, { strict: true }).errors;
  assert.ok(copy.some((x) => x.includes("menyalin contoh")), "ketat: menyalin teladan prompt -> error");

  // Kalimat teladan di lint harus sama dengan isi prompt v9.
  const prompt = (await import("node:fs")).readFileSync("config/prompts/script.v9.txt", "utf-8");
  for (const line of SCRIPT_V9_EXAMPLE_LINES) assert.ok(prompt.includes(line), `teladan ada di prompt v9: ${line}`);
  ok("script v9: lint ketat (angka, perubahan, klise, pola sama, salin teladan) + teladan sinkron dengan prompt");
}

// 12) juri kandidat: skor total menentukan, juri rusak -> kandidat pertama
{
  const s = { hook: "h", narration: ["a", "b", "c"], cta: "c" };
  const mk = (id: string, v: number) => ({ id, hook: v, konkret: v, perubahan: v, runtut: v, bahasa: v, cta: v, catatan: "" });
  const r = await pickBestScript(async () => JSON.stringify({ scores: [mk("A", 3), mk("B", 5), mk("C", 4)], best: "C" }), "t", [s, s, s]);
  assert.equal(r.index, 1, "skor tertinggi menang walau 'best' juri berbeda");
  const broken = await pickBestScript(async () => "bukan json", "t", [s, s]);
  assert.equal(broken.index, 0);
  assert.ok(broken.error);
  assert.ok(scriptJudgePrompt("Topik X", [s, s]).includes("[B]"), "prompt juri memuat id kandidat");
  ok("juri kandidat: skor menentukan, juri gagal -> kandidat pertama");
}

// 13) guard beat hasil repair (repair v2)
{
  assert.deepEqual(beatIssues("cta", "Simpan, lalu ubah angka di judul produkmu malam ini."), []);
  assert.ok(beatIssues("cta", "Simpan video ini biar nggak lupa caranya.").some((x) => x.includes("Simpan video ini")), "CTA templat ditolak");
  assert.ok(beatIssues("hook", "Kalau chat pembeli telat dibalas dua jam, mereka langsung pindah toko.").some((x) => x.includes("maks 8")), "hook > 8 kata ditolak");
  assert.ok(beatIssues("narration", "Pelayanan yang baik itu sangat penting buat toko.").some((x) => x.includes("sangat penting")), "klise di narasi ditolak");
  const tpl = (await import("node:fs")).readFileSync("config/prompts/repair.v2.txt", "utf-8");
  assert.ok(/failingScene:\s*\{\{failingScene\}\}/.test(tpl), "repair v2 tetap memuat 'failingScene:' (dipakai mock generator)");
  ok("repair v2: batas kata per peran, klise, templat CTA");
}

console.log(`=== Semua ${passed} kelompok uji lint script lolos ===`);
process.exit(0);
