/**
 * Guard wajib untuk SEMUA script test baru (aturan kerja #3):
 * memaksa USE_MOCK_PROVIDERS=true dan menolak berjalan bila gagal.
 *
 * HARUS diimpor paling atas (sebelum modul lain) supaya berlaku sebelum
 * core/env.ts dievaluasi — dotenv tidak menimpa variabel process.env yang
 * sudah ada, jadi setelan "false" di .env host tidak akan menang.
 *
 * Pemakaian:  import "./helpers/mock-guard.js";   // baris import pertama
 */
process.env.USE_MOCK_PROVIDERS = "true";

if (process.env.USE_MOCK_PROVIDERS !== "true") {
  console.error("FATAL: USE_MOCK_PROVIDERS gagal dipaksa 'true' — script test menolak berjalan.");
  process.exit(1);
}
