/**
 * Daftarkan screenshot uji (Meta Ads Manager milik pemilik) ke perpustakaan aset.
 *   npx tsx scripts/seed-screen-assets.ts            # langsung ke folder library lokal
 *   npx tsx scripts/seed-screen-assets.ts --api      # lewat API (POST /assets) -> volume Docker
 * ID akun dan avatar di pojok atas disamarkan (blur) sebelum disimpan.
 */
import { readFile } from "node:fs/promises";
import { addScreenAsset } from "../core/assets/screens.js";

const file = "assets/test-fixtures/meta-ads-campaigns.png";
const payload = {
  id: "meta-ads-daftar-kampanye",
  title: "Meta Ads Manager: daftar kampanye (tampilan Kampanye)",
  tags: ["meta-ads", "ads-manager", "campaign-list", "kampanye", "iklan", "facebook-ads", "dashboard"],
  description: "Tabel kampanye Meta Ads Manager: toggle aktif, nama kampanye, penayangan, hasil, jangkauan, frekuensi, biaya per hasil, anggaran, jumlah yang dibelanjakan; tombol Buat, Duplikat, Edit, Analisis, Uji A/B.",
  device: "browser" as const,
  regions: [
    { id: "banner-dana", label: "Peringatan dana", x: 62, y: 50, w: 1802, h: 58 },
    { id: "buat", label: "Buat kampanye", x: 69, y: 272, w: 83, h: 36 },
    { id: "uji-ab", label: "Uji A/B", x: 480, y: 272, w: 92, h: 36 },
    { id: "tab-level", label: "Kampanye, Set iklan, Iklan", x: 68, y: 222, w: 860, h: 44 },
    { id: "tanggal", label: "Rentang tanggal", x: 1510, y: 225, w: 345, h: 36 },
    { id: "toggle", label: "Aktif nonaktif", x: 74, y: 372, w: 100, h: 120 },
    { id: "nama-kampanye", label: "Nama kampanye", x: 205, y: 366, w: 340, h: 140 },
    { id: "hasil", label: "Hasil", x: 1035, y: 322, w: 130, h: 185 },
    { id: "biaya-per-hasil", label: "Biaya per hasil", x: 1468, y: 322, w: 150, h: 185 },
    { id: "anggaran", label: "Anggaran", x: 1620, y: 322, w: 125, h: 185 },
  ],
  redact: [{ x: 183, y: 0, w: 290, h: 34 }, { x: 1826, y: 0, w: 49, h: 32 }],
  source: { name: "tangkapan layar milik pengguna", note: "ID akun dan avatar disamarkan" },
};

if (process.argv.includes("--api")) {
  const base = process.env.API_URL ?? "http://localhost:8080";
  const buf = await readFile(file);
  const res = await fetch(`${base}/assets`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...payload, fileName: "meta-ads-campaigns.png", dataBase64: buf.toString("base64") }) });
  console.log(res.status, (await res.text()).slice(0, 300));
} else {
  const a = await addScreenAsset({ ...payload, data: await readFile(file), ext: ".png" });
  console.log("terdaftar:", a.id, `${a.width}x${a.height}`, `${a.regions.length} region, ${a.redactions} area disamarkan`);
}
