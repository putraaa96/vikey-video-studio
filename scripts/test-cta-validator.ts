import assert from "node:assert/strict";
import { BriefSchema, validateCtaAgainstBrief, defaultCtaFromTopic, CtaInstruction } from "../core/validator/schemas.js";

let passed = 0;
const ok = (l: string) => { passed++; console.log(`   [PASSED] ${l}`); };
const throws = (fn: () => void, label: string) => {
  assert.throws(fn, Error, label);
  ok(label);
};
const accepts = (fn: () => void, label: string) => {
  fn();
  ok(label);
};

const briefSave = BriefSchema.parse({
  audience: "pemilik UMKM",
  singleMessage: "Ikutan giveaway cuma modal klik",
  cta: { type: "save", text: "Simpan dulu biar nggak hilang" },
});
const briefOffer = (offerId?: string) =>
  BriefSchema.parse({
    audience: "pemilik UMKM",
    singleMessage: "Diskon 20% akhir bulan",
    cta: { type: "offer", text: "Klaim sekarang", ...(offerId ? { offerId } : {}) },
  });

async function main() {
  console.log("=== Uji validateCtaAgainstBrief (Fase 1: CTA berbasis data) ===");

  // 1. BriefSchema valid / tidak valid.
  accepts(() => BriefSchema.parse(briefSave), "BriefSchema: brief lengkap diterima");
  // v1.9: semua field opsional — pesan utama boleh tanpa CTA (CTA bawaan aman
  // dari topik dipakai workflow), dan brief kosong pun tetap valid.
  accepts(() => BriefSchema.parse({ singleMessage: "x" }), "BriefSchema: pesan utama tanpa cta diterima (v1.9)");
  accepts(() => BriefSchema.parse({}), "BriefSchema: brief kosong diterima (semua field opsional)");
  accepts(() => BriefSchema.parse({ audience: "umum" }), "BriefSchema: audiens saja diterima");
  throws(
    () => BriefSchema.parse({ audience: "umum", singleMessage: "x", cta: { type: "iklan", text: "x" } }),
    "BriefSchema: cta.type di luar enum ditolak",
  );

  // 2. Gate wajib: "Ketik MAU… promo ongkir hari ini" TANPA offerId -> ditolak.
  throws(
    () => validateCtaAgainstBrief("Ketik MAU di komentar, promo ongkir hari ini!", null),
    "kasus gate: CTA 'promo ongkir hari ini' tanpa offerId -> DITOLAK",
  );
  throws(
    () => validateCtaAgainstBrief("Ketik MAU di komentar, promo ongkir hari ini!", briefSave),
    "varian: kata penawaran dengan brief non-offer tanpa offerId -> DITOLAK",
  );

  // 3. offer tanpa offerId ditolak; dengan offerId diterima.
  throws(() => validateCtaAgainstBrief("Klaim sekarang", briefOffer()), "cta.type offer tanpa offerId -> DITOLAK");
  accepts(() => validateCtaAgainstBrief("Klaim sekarang pakai kode RAYA", briefOffer("OFFER-1")), "cta.type offer DENGAN offerId -> diterima");

  // 4. Kata penawaran individu ditolak tanpa offerId (semua kata daftar).
  for (const word of ["promo", "diskon", "gratis ongkir", "ongkir", "kode", "potongan", "harga"]) {
    throws(() => validateCtaAgainstBrief(`Jangan lupa ${word} spesial!`, null), `kata penawaran "${word}" tanpa offerId -> DITOLAK`);
  }

  // 5. Job tanpa brief: CTA netral diterima (aturan penawaran tetap aktif,
  //    keselarasan tipe tidak dihakimi).
  accepts(
    () => validateCtaAgainstBrief("Ikuti untuk pembahasan lain seperti ini.", null),
    "tanpa brief: CTA netral non-penawaran -> diterima",
  );

  // 6. Keselarasan tipe (bila brief ada): follow butuh kata ikuti/follow.
  throws(
    () => validateCtaAgainstBrief("Cek link di bio sekarang", briefSave),
    "brief save tapi teks 'link di bio' -> DITOLAK (tidak selaras)",
  );
  accepts(() => validateCtaAgainstBrief("Simpan dulu biar nggak hilang", briefSave), "brief save + teks 'simpan' -> diterima");
  accepts(() => validateCtaAgainstBrief("Follow dulu biar nggak ketinggalan", BriefSchema.parse({ ...briefSave, cta: { type: "follow", text: "Follow dulu" } })), "brief follow + teks 'follow' -> diterima");

  // 7. defaultCtaFromTopic: deterministik, aman (save, tanpa kata penawaran),
  //    dan lolos guard sendiri.
  const def: CtaInstruction = defaultCtaFromTopic("3 kesalahan iklan TikTok");
  assert.equal(def.type, "save");
  assert.ok(def.text.toLowerCase().includes("simpan"));
  validateCtaAgainstBrief(def.text, null); // tidak melempar
  ok(`defaultCtaFromTopic: "${def.text}" (tipe save, lolos guard penawaran sendiri)`);
  assert.equal(defaultCtaFromTopic("").text.includes("Simpan"), true, "topik kosong tetap menghasilkan CTA aman");
  ok("defaultCtaFromTopic: topik kosong tetap aman");

  // 8. Alasan penolakan layak diumpankan balik ke prompt (mengandung kata kunci).
  try {
    validateCtaAgainstBrief("Promo besar hari ini!", null);
    assert.fail("harusnya melempar");
  } catch (err) {
    assert.ok(String(err).includes("offerId"), "pesan error menyebut offerId (feedback loop runAgent)");
  }
  ok("pesan penolakan menyebut offerId -> bisa dipakai feedback retry runAgent");

  console.log(`\n=== Semua ${passed} kelompok uji CTA validator lolos ===`);
}

main().catch((err) => {
  console.error("Uji CTA validator GAGAL:", err);
  process.exit(1);
});
