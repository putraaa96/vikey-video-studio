import { btn, chip, circle, doc, input, line, pouch, r, radio, t } from "./mock-kit.js";
import type { NewAssetInput } from "./screens.js";

/**
 * Mock UI digital marketing (SVG, data dummy) yang meniru TATA LETAK layar iklan/analitik populer,
 * dibuat dari screenshot referensi pengguna. Semua teks/angka karangan; tanpa logo, tanpa nama akun/toko nyata.
 * Bahasa Indonesia. Bila antarmuka aslinya berubah, mock ini tidak ikut berubah.
 */
export type MockDef = Omit<NewAssetInput, "data" | "ext"> & { svg: () => string };

const SRC = { name: "mock buatan sendiri", note: "meniru tata letak layar populer; data dummy, tanpa logo" };
const BLUE = "#1877f2";
const INK = "#1c1e21";
const GRAY = "#65676b";

/* ───────────── Meta Ads Manager ───────────── */

function metaTujuan(): string {
  const objs = ["Kesadaran", "Trafik", "Interaksi", "Prospek", "Promosi aplikasi", "Penjualan"];
  let list = "";
  objs.forEach((o, i) => {
    const y = 240 + i * 62;
    if (i === 5) list += r(190, y, 270, 58, "#e4e6eb", { rx: 8 });
    list += radio(216, y + 29, false) + r(246, y + 17, 24, 24, "#c7cbd1", { rx: 5 }) + t(290, y + 37, o, { size: 22, fill: INK });
  });
  const inner =
    r(170, 40, 760, 620, "#fff", { rx: 14 }) +
    r(190, 60, 240, 46, "#e7f3ff", { rx: 8 }) + t(310, 91, "Buat kampanye baru", { size: 20, weight: 700, fill: BLUE, anchor: "middle" }) +
    t(560, 91, "Set iklan atau iklan baru", { size: 20, fill: GRAY, anchor: "middle" }) +
    input(190, 130, 720, 48, "Lelang", { size: 21, caret: true }) +
    t(190, 220, "Pilih tujuan kampanye", { size: 24, weight: 700 }) + list +
    r(480, 250, 430, 130, "#eaf3ff", { rx: 14 }) + circle(700, 315, 52, "#bcd8fb") + r(676, 292, 48, 46, "#fff", { rx: 8 }) +
    t(480, 440, "Penjualan", { size: 28, weight: 700 }) +
    t(480, 478, "Temukan orang yang kemungkinan besar membeli", { size: 19, fill: GRAY }) +
    t(480, 504, "produk atau layananmu.", { size: 19, fill: GRAY }) +
    t(480, 548, "Cocok untuk:", { size: 18, weight: 700 }) +
    chip(480, 562, "Konversi", { fill: "#eef0f3" }) + chip(590, 562, "Penjualan katalog", { fill: "#eef0f3" }) + chip(480, 604, "Pesan", { fill: "#eef0f3" }) +
    t(190, 628, "Tentang tujuan kampanye", { size: 18, fill: BLUE }) +
    btn(640, 600, 120, 48, "Batal", "#e4e6eb", INK, 20) + btn(780, 600, 130, 48, "Lanjutkan", BLUE, "#fff", 20);
  return doc(1100, 700, "#e9ebee", inner);
}

function metaAudiens(): string {
  const left =
    r(40, 78, 250, 5, BLUE) + t(40, 66, "Buat audiens baru", { size: 22, weight: 700 }) + t(320, 66, "Gunakan audiens tersimpan ▾", { size: 22, fill: GRAY }) +
    line(40, 83, 740, 83, "#dadde1") +
    t(40, 130, "Audiens kustom", { size: 22, weight: 700 }) + t(740, 130, "Buat baru ▾", { size: 20, fill: GRAY, anchor: "end" }) +
    input(40, 146, 700, 52, "Cari audiens yang ada", { placeholder: true }) +
    btn(40, 212, 120, 40, "Kecualikan", "#e4e6eb", INK, 18) +
    t(40, 300, "* Lokasi", { size: 22, weight: 700 }) + t(40, 336, "Lokasi:", { size: 20 }) + t(40, 368, "•  Indonesia", { size: 20 }) +
    t(40, 430, "Usia", { size: 22, weight: 700 }) + t(40, 464, "18 - 65+", { size: 20 }) +
    t(40, 520, "Jenis kelamin", { size: 22, weight: 700 }) + t(40, 554, "Semua jenis kelamin", { size: 20 }) +
    t(40, 610, "Penargetan mendetail", { size: 22, weight: 700 }) + t(40, 640, "Sertakan orang yang cocok dengan", { size: 17, fill: GRAY }) +
    r(40, 654, 700, 100, "#f0f2f5", { rx: 8 }) + t(60, 684, "Minat > Minat tambahan", { size: 19, fill: BLUE }) +
    r(56, 698, 668, 44, "#fff", { rx: 6 }) + t(72, 727, "Memasak (kuliner)", { size: 19 }) +
    input(40, 770, 700, 52, "Tambahkan demografi, minat, atau perilaku", { placeholder: true });
  const right =
    r(790, 0, 410, 860, "#f5f6f7") +
    r(810, 24, 370, 330, "#fff", { rx: 14 }) +
    t(830, 74, "Definisi audiens", { size: 26, weight: 700 }) + t(830, 112, "Pilihan audiensmu cukup luas.", { size: 18 }) +
    r(830, 150, 108, 10, "#fde4e4", { rx: 5 }) + r(948, 150, 108, 10, "#5cb85c", { rx: 5 }) + r(1066, 150, 108, 10, "#fcefc5", { rx: 5 }) +
    t(830, 200, "Spesifik", { size: 18 }) + t(1174, 200, "Luas", { size: 18, anchor: "end" }) +
    line(830, 225, 1174, 225) +
    t(830, 262, "Perkiraan ukuran audiens:", { size: 18 }) + t(830, 294, "7.900.000 - 9.300.000", { size: 24, weight: 700 }) +
    t(830, 336, "Perkiraan dapat berubah seiring waktu.", { size: 15, fill: GRAY }) +
    r(810, 376, 370, 330, "#fff", { rx: 14 }) +
    t(830, 424, "Perkiraan hasil harian", { size: 24, weight: 700 }) +
    t(830, 476, "Jangkauan", { size: 18 }) + t(830, 522, "1,5 rb - 4,2 rb", { size: 34, weight: 700 }) +
    r(830, 540, 330, 14, "#e4e6eb", { rx: 7 }) + r(830, 540, 42, 14, "#4dc3ee", { rx: 7 }) +
    t(830, 604, "Percakapan", { size: 18 }) + t(830, 650, "< 10", { size: 34, weight: 700 }) +
    r(830, 668, 330, 14, "#e4e6eb", { rx: 7 }) + r(830, 668, 30, 14, "#4dc3ee", { rx: 7 });
  return doc(1200, 860, "#fff", left + right);
}

function metaAnggaran(): string {
  const inner =
    r(60, 40, 1080, 650, "#fff", { rx: 14 }) +
    circle(100, 92, 13, "#fff", { stroke: "#1a7f4b", sw: 3 }) + `<path d="M93 92 l5 6 l9 -11" fill="none" stroke="#1a7f4b" stroke-width="3"/>` +
    t(130, 102, "Anggaran & jadwal", { size: 30, weight: 700 }) +
    chip(940, 74, "Advantage+ aktif", { fill: "#e6f4ea", color: "#1a7f4b" }) +
    t(100, 176, "Strategi anggaran", { size: 22, weight: 700 }) +
    input(100, 196, 380, 56, "Anggaran harian", { size: 22, caret: true }) + input(480, 196, 560, 56, "Rp 50.000", { size: 22 }) + t(1020, 232, "IDR", { size: 20, fill: GRAY, anchor: "end" }) +
    t(100, 288, "Rata-rata kamu membelanjakan Rp 50.000 per hari. Maksimum harian Rp 87.500", { size: 18, fill: GRAY }) +
    t(100, 316, "dan maksimum mingguan Rp 350.000.", { size: 18, fill: GRAY }) +
    t(100, 350, "Tentang anggaran harian", { size: 18, fill: BLUE }) +
    t(100, 412, "Jadwal", { size: 24, weight: 700 }) +
    t(100, 456, "Tanggal mulai", { size: 20, weight: 700 }) +
    input(100, 470, 400, 56, "4 Juli 2025", { size: 22 }) + input(500, 470, 300, 56, "14:47  WIB", { size: 22 }) +
    t(100, 568, "Tanggal berakhir", { size: 20, weight: 700 }) + t(100, 600, "Tidak ada", { size: 20, fill: GRAY }) +
    line(100, 626, 1040, 626) +
    t(100, 662, "Penjadwalan iklan: Tayang sepanjang waktu", { size: 18, fill: GRAY });
  return doc(1200, 720, "#f0f2f5", inner);
}

function metaMateri(): string {
  let rail = r(0, 0, 50, 940, "#1c2b33");
  for (let i = 0; i < 9; i++) rail += r(14, 30 + i * 62, 22, 22, i === 3 ? "#4c9bff" : "#8a9aa5", { rx: 5 });
  const tree =
    r(50, 0, 250, 940, "#e6f2ec") +
    t(72, 52, "Kampanye Penjualan Baru", { size: 17, weight: 600 }) +
    t(92, 122, "Set Iklan Penjualan Baru", { size: 17, weight: 600 }) +
    r(50, 170, 250, 70, "#bfe0f5") + r(78, 195, 20, 20, "#1877f2", { rx: 4 }) + t(108, 211, "Iklan Penjualan Baru", { size: 17, weight: 700 });
  const top =
    r(300, 0, 980, 100, "#fff") +
    t(330, 40, "Kampanye Penjualan Baru  ›  Set Iklan Penjualan Baru  ›  Iklan Penjualan Baru", { size: 17, fill: GRAY }) +
    r(330, 56, 110, 36, "#d8e8ff", { rx: 8 }) + t(385, 80, "Edit", { size: 18, weight: 700, fill: BLUE, anchor: "middle" }) + t(470, 80, "Tinjau", { size: 18, fill: GRAY }) +
    t(1130, 40, "Draf", { size: 17, fill: GRAY, anchor: "end" }) + r(1150, 24, 56, 28, BLUE, { rx: 14 });
  const main =
    r(300, 100, 980, 840, "#f1effa") +
    r(340, 130, 480, 450, "#fff", { rx: 12 }) +
    t(364, 172, "Link tampilan", { size: 19, weight: 700 }) + input(364, 186, 430, 50, "Masukkan tautan yang ingin ditampilkan di iklan", { size: 16, placeholder: true }) +
    t(364, 282, "Pelengkap browser", { size: 19, weight: 700 }) +
    t(364, 310, "Orang akan melihat situsmu saat mengetuk iklan. Kamu bisa menambah", { size: 14, fill: GRAY }) +
    t(364, 330, "metode kontak tambahan di browser agar orang lebih mudah terhubung.", { size: 14, fill: GRAY }) +
    [["Tidak ada", "Jangan tambahkan tombol."], ["Telepon", "Tambahkan tombol telepon di situsmu."], ["WhatsApp", "Tambahkan tombol WhatsApp di situsmu."], ["Formulir instan (disarankan)", "Kumpulkan informasi kontak orang."]]
      .map((x, i) => radio(380, 372 + i * 54, i === 0) + t(412, 378 + i * 54, x[0], { size: 17, weight: 600 }) + t(412, 398 + i * 54, x[1], { size: 14, fill: GRAY })).join("") +
    r(340, 600, 480, 270, "#fff", { rx: 12 }) +
    t(364, 642, "Materi iklan", { size: 24, weight: 700 }) +
    t(364, 672, "Pilih dan optimalkan teks iklan, media, dan penyempurnaan.", { size: 15, fill: GRAY }) +
    r(364, 696, 190, 48, "#e4e6eb", { rx: 8 }) + t(380, 727, "Siapkan materi  ▾", { size: 17, weight: 600 }) +
    r(364, 752, 210, 92, "#fff", { rx: 8, stroke: "#c7cbd1", sw: 1.5 }) +
    r(364, 752, 210, 46, "#fff", { rx: 8, stroke: BLUE, sw: 3 }) + r(380, 765, 20, 20, "#4b4f56", { rx: 4 }) + t(412, 782, "Iklan gambar", { size: 17 }) +
    r(380, 811, 20, 20, "#4b4f56", { rx: 4 }) + t(412, 828, "Iklan video", { size: 17 }) +
    r(860, 130, 400, 110, "#fff", { rx: 12 }) + circle(924, 185, 36, "#fff", { stroke: "#1a7f4b", sw: 8 }) + t(924, 196, "100", { size: 30, weight: 700, anchor: "middle" }) +
    t(984, 170, "Skor kampanye", { size: 19, weight: 700 }) + t(984, 198, "Kamu memakai penyiapan", { size: 15, fill: GRAY }) + t(984, 218, "yang direkomendasikan.", { size: 15, fill: GRAY }) +
    r(860, 256, 400, 74, "#fff", { rx: 12 }) + r(884, 280, 44, 24, "#1c1e21", { rx: 12 }) + t(942, 298, "Pratinjau iklan", { size: 18 }) +
    r(1090, 272, 150, 42, "#f0f2f5", { rx: 8, stroke: "#c7cbd1", sw: 1.5 }) + t(1165, 299, "Pratinjau lanjutan", { size: 15, anchor: "middle" }) +
    r(300, 880, 980, 60, "#fff") +
    t(340, 916, "Dengan mengklik \"Publikasikan\", kamu menyetujui Ketentuan dan Pedoman Iklan.", { size: 14, fill: GRAY }) +
    btn(900, 890, 90, 40, "Tutup", "#fff", INK, 16) + btn(1000, 890, 90, 40, "Kembali", "#fff", INK, 16) + btn(1110, 888, 140, 44, "Publikasikan", "#1a6b3c", "#fff", 18);
  return doc(1280, 940, "#fff", rail + tree + top + main);
}

function metaLaporan(): string {
  const cols = [
    { x: 24, h: "Kampanye", w: 250 }, { x: 290, h: "Hasil", w: 130 }, { x: 440, h: "Biaya per hasil", w: 180 }, { x: 640, h: "Jangkauan", w: 120 },
    { x: 780, h: "Impresi", w: 110 }, { x: 910, h: "Klik tautan", w: 100 }, { x: 1030, h: "CPC", w: 100 }, { x: 1150, h: "CTR", w: 100 },
  ];
  const rows = [
    ["Kampanye Kopi Susu", "3", "Rp 11.863", "4.978", "6.908", "64", "Rp 556", "0,93%"],
    ["Kampanye Keripik", "3", "Rp 12.874", "5.136", "6.263", "110", "Rp 351", "1,76%"],
    ["Kampanye Jilbab", "19", "Rp 2.413", "5.111", "6.998", "150", "Rp 306", "2,14%"],
    ["Kampanye Madu", "5", "Rp 9.099", "5.046", "6.595", "39", "Rp 1.167", "0,59%"],
  ];
  let body = "";
  rows.forEach((row, i) => {
    const y = 246 + i * 62;
    body += r(0, y - 34, 1280, 60, i % 2 ? "#f6f7f9" : "#ffffff");
    row.forEach((c, j) => { body += t(j === 0 ? cols[0].x : cols[j].x + cols[j].w, y + 6, c, { size: 20, fill: j === 0 ? BLUE : INK, anchor: j === 0 ? "start" : "end" }); });
  });
  const header = cols.map((c, j) => t(j === 0 ? c.x : c.x + c.w, 192, c.h, { size: 18, weight: 700, fill: "#4b4f56", anchor: j === 0 ? "start" : "end" })).join("");
  const total = r(0, 490, 1280, 78, "#eef0f3") + t(24, 536, "Hasil dari 4 kampanye", { size: 20, weight: 700 }) +
    ["30", "—", "20.324", "26.764", "363", "Rp 456", "1,36%"].map((c, j) => t(cols[j + 1].x + cols[j + 1].w, 536, c, { size: 20, weight: 700, anchor: "end" })).join("");
  const inner =
    r(0, 0, 1280, 74, "#fff") + r(24, 14, 190, 60, "#fff", { stroke: "#dadde1", sw: 2, rx: 8 }) +
    t(119, 52, "Kampanye", { size: 21, weight: 700, fill: BLUE, anchor: "middle" }) + r(24, 70, 190, 4, BLUE) +
    t(310, 52, "Set Iklan", { size: 21, fill: GRAY, anchor: "middle" }) + t(470, 52, "Iklan", { size: 21, fill: GRAY, anchor: "middle" }) +
    r(0, 88, 1280, 54, "#fff") +
    btn(24, 96, 90, 38, "+ Buat", BLUE, "#fff", 17) + btn(122, 96, 80, 38, "Edit", "#e4e6eb", INK, 17) + btn(210, 96, 100, 38, "Uji A/B", "#e4e6eb", INK, 17) +
    btn(660, 96, 230, 38, "Kolom: Baca Data ▾", "#fff", INK, 16) + btn(900, 96, 120, 38, "Perincian ▾", "#fff", INK, 16) + btn(1030, 96, 110, 38, "Laporan ▾", "#fff", INK, 16) + btn(1150, 96, 100, 38, "Ekspor ▾", "#fff", INK, 16) +
    r(0, 160, 1280, 52, "#e4e6eb") + header + body + total +
    t(24, 610, "7 hari terakhir: 16 Jan 2024 – 22 Jan 2024", { size: 16, fill: GRAY });
  return doc(1280, 640, "#fff", inner);
}

/* ───────────── Google Analytics 4 ───────────── */

function ga4Akuisisi(): string {
  const pts = [[70, 330], [120, 310], [150, 380], [190, 375], [240, 345], [280, 340], [330, 340], [360, 400], [400, 372], [440, 340], [490, 350], [520, 410], [560, 345], [610, 330]];
  const chart = `<polyline fill="none" stroke="#1a73e8" stroke-width="3.5" points="${pts.map((p) => p.join(",")).join(" ")}"/>` +
    ["5 rb", "4 rb", "3 rb", "2 rb", "1 rb", "0"].map((l, i) => t(660, 240 + i * 36, l, { size: 14, fill: GRAY, anchor: "end" }) + line(70, 236 + i * 36, 640, 236 + i * 36, "#eceff1", 1)).join("");
  let bars = "";
  [8, 14, 11, 18, 22, 16, 25, 20, 28, 24, 18, 30, 26, 32, 22, 36, 28, 24, 30, 20, 26, 34, 38, 30, 22, 26, 20, 16].forEach((h, i) => { bars += r(720 + i * 11.5, 300 - h, 8, h, "#1a73e8"); });
  const topCountries = [["Indonesia", "21"], ["Malaysia", "6"], ["Singapura", "4"], ["Jepang", "4"]]
    .map((x, i) => t(720, 358 + i * 24, x[0], { size: 14 }) + t(1040, 358 + i * 24, x[1], { size: 14, anchor: "end" })).join("");
  const table = (x: number, title: string, head: string, rows: Array<[string, string, number]>, link: string) =>
    r(x, 490, 330, 330, "#fff", { rx: 10 }) +
    t(x + 18, 524, title, { size: 14, fill: GRAY }) + t(x + 18, 564, head.split("|")[0], { size: 12, weight: 700, fill: GRAY }) + t(x + 312, 564, head.split("|")[1], { size: 12, weight: 700, fill: GRAY, anchor: "end" }) +
    rows.map((row, i) => t(x + 18, 596 + i * 30, row[0], { size: 14 }) + t(x + 312, 596 + i * 30, row[1], { size: 14, anchor: "end" }) + r(x + 18, 602 + i * 30, row[2], 4, "#1a73e8")).join("") +
    t(x + 312, 806, link, { size: 14, fill: "#1a73e8", anchor: "end" });
  const channels: Array<[string, string, number]> = [["Pencarian Organik", "23 rb", 280], ["Langsung", "20 rb", 244], ["Display", "3,4 rb", 42], ["Pencarian Berbayar", "2,7 rb", 34], ["Video Berbayar", "2 rb", 26], ["Lintas jaringan", "972", 12], ["Rujukan", "950", 12]];
  const sess: Array<[string, string, number]> = [["Pencarian Organik", "39 rb", 280], ["Langsung", "35 rb", 252], ["Display", "5 rb", 36], ["Pencarian Berbayar", "3,7 rb", 27], ["Rujukan", "3,3 rb", 24], ["Tidak ditetapkan", "3 rb", 22], ["Video Berbayar", "2,1 rb", 16]];
  const ads: Array<[string, string, number]> = [["Kampanye | Kopi Susu", "5 rb", 280], ["Demo | Promo 2022", "2,1 rb", 118], ["Kampanye | Keripik", "1,2 rb", 68], ["Kampanye | Jilbab", "1,1 rb", 62], ["Kampanye | Madu", "498", 28], ["Kampanye | Teh", "255", 14], ["Kampanye | Video", "200", 12]];
  const inner =
    r(0, 0, 1100, 70, "#fff") + circle(60, 36, 16, "#1a73e8") + t(60, 42, "A", { size: 17, weight: 700, fill: "#fff", anchor: "middle" }) +
    t(100, 44, "Ringkasan akuisisi", { size: 26, weight: 600 }) + circle(400, 36, 11, "#fff", { stroke: "#1e8e3e", sw: 3 }) +
    r(690, 18, 330, 38, "#f1f3f4", { rx: 6 }) + t(705, 43, "28 hari terakhir  25 Agu - 21 Sep 2022", { size: 14 }) +
    r(40, 100, 640, 360, "#fff", { rx: 10 }) + r(70, 118, 120, 4, "#1a73e8") +
    t(70, 156, "Pengguna", { size: 16, fill: GRAY }) + t(200, 156, "Pengguna baru", { size: 16, fill: GRAY }) +
    t(70, 200, "62 rb", { size: 36, weight: 600 }) + t(200, 200, "55 rb", { size: 36, weight: 600, fill: GRAY }) + chart +
    [["28 Agu", 70], ["04 Sep", 260], ["11", 450], ["18", 610]].map(([l, x]) => t(x as number, 450, l as string, { size: 13, fill: GRAY })).join("") +
    r(700, 100, 360, 360, "#fff", { rx: 10 }) +
    t(720, 134, "PENGGUNA DALAM 30 MENIT TERAKHIR", { size: 13, fill: GRAY }) + t(720, 190, "39", { size: 46, weight: 600 }) +
    t(720, 222, "PENGGUNA PER MENIT", { size: 13, fill: GRAY }) + bars +
    t(720, 330, "NEGARA TERATAS", { size: 12, weight: 700, fill: GRAY }) + t(1040, 330, "PENGGUNA", { size: 12, weight: 700, fill: GRAY, anchor: "end" }) + topCountries +
    t(1040, 448, "Lihat realtime →", { size: 15, fill: "#1a73e8", anchor: "end" }) +
    table(40, "Pengguna baru berdasarkan saluran pertama", "GRUP SALURAN DEFAULT|PENGGUNA BARU", channels, "Lihat akuisisi pengguna →") +
    table(385, "Sesi berdasarkan grup saluran default sesi", "GRUP SALURAN DEFAULT|SESI", sess, "Lihat akuisisi trafik →") +
    table(730, "Sesi berdasarkan kampanye Google Ads", "KAMPANYE GOOGLE ADS|SESI", ads, "Lihat kampanye Google Ads →");
  return doc(1100, 860, "#f1f3f4", inner);
}

function ga4Realtime(): string {
  const nav = r(0, 0, 230, 780, "#fff") +
    t(24, 56, "Cuplikan laporan", { size: 17 }) +
    r(12, 78, 206, 44, "#e8f0fe", { rx: 22 }) + t(36, 107, "Realtime", { size: 17, weight: 700, fill: "#1a73e8" }) +
    t(24, 170, "Pengembang aplikasi  ▴", { size: 15, fill: GRAY }) + t(46, 210, "Firebase", { size: 16 }) +
    t(24, 262, "Laporan game  ▴", { size: 15, fill: GRAY }) + t(46, 302, "Akuisisi", { size: 16 }) + t(46, 342, "Retensi", { size: 16 }) + t(46, 382, "Keterlibatan", { size: 16 }) + t(46, 422, "Monetisasi", { size: 16 }) +
    t(24, 482, "Pengguna  ▴", { size: 15, fill: GRAY }) + t(40, 520, "▾  Demografi", { size: 16 }) + t(62, 558, "Ringkasan demografi", { size: 15 }) + t(62, 596, "Detail demografi", { size: 15 }) + t(40, 636, "▸  Teknologi", { size: 16 });
  let barsA = "", barsB = "";
  [10, 14, 8, 20, 16, 24, 12, 28, 22, 30, 18, 26, 34, 28, 22, 36, 30, 24, 32, 40, 26, 30, 36, 28].forEach((h, i) => { barsA += r(280 + i * 17, 330 - h, 11, h, "#1a73e8"); });
  [0, 0, 8, 0, 8, 14, 0, 8, 0, 16, 8, 8, 0, 14, 8, 0, 10, 0, 8, 12, 0, 8, 0, 10].forEach((h, i) => { barsB += r(760 + i * 15, 330 - h, 10, h, "#12b5cb"); });
  const donut = (cx: number, cy: number, c: string, pct: number) => {
    const C = 2 * Math.PI * 58;
    return `<circle cx="${cx}" cy="${cy}" r="58" fill="none" stroke="#e8eaed" stroke-width="28"/><circle cx="${cx}" cy="${cy}" r="58" fill="none" stroke="${c}" stroke-width="28" stroke-dasharray="${(C * pct).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 ${cx} ${cy})"/>`;
  };
  const main =
    t(262, 62, "Ringkasan realtime", { size: 28, weight: 600 }) +
    chip(262, 84, "Semua Pengguna", { fill: "#e8f0fe", color: "#1a73e8", size: 15 }) + chip(430, 84, "Negara mencakup Indonesia", { fill: "#fef0e0", color: "#b45309", size: 15 }) + chip(690, 84, "Negara mencakup Malaysia", { fill: "#e0f5f5", color: "#0e7490", size: 15 }) +
    r(250, 140, 920, 600, "#fff", { rx: 12 }) +
    t(280, 184, "PENGGUNA DALAM 30 MENIT TERAKHIR", { size: 13, fill: GRAY }) + t(280, 248, "67", { size: 58, weight: 600 }) + chip(520, 206, "Semua Pengguna", { fill: "#e8f0fe", color: "#1a73e8", size: 14 }) +
    t(280, 284, "PENGGUNA PER MENIT", { size: 13, fill: GRAY }) + barsA + line(280, 331, 690, 331, "#dadce0", 1.5) +
    t(280, 400, "KATEGORI PERANGKAT DALAM 30 MENIT TERAKHIR", { size: 13, fill: GRAY }) + donut(400, 500, "#1a73e8", 0.86) +
    t(300, 612, "● PONSEL  85,7%    ● TABLET  14,3%", { size: 15, fill: GRAY }) +
    t(740, 184, "PENGGUNA DALAM 30 MENIT TERAKHIR", { size: 13, fill: GRAY }) + t(740, 248, "7", { size: 58, weight: 600 }) + chip(960, 206, "Indonesia", { fill: "#fef0e0", color: "#b45309", size: 14 }) +
    t(740, 284, "PENGGUNA PER MENIT", { size: 13, fill: GRAY }) + barsB + line(760, 331, 1130, 331, "#dadce0", 1.5) +
    t(740, 400, "KATEGORI PERANGKAT DALAM 30 MENIT TERAKHIR", { size: 13, fill: GRAY }) + donut(860, 500, "#12b5cb", 1) +
    t(760, 612, "● PONSEL  100%", { size: 15, fill: GRAY }) +
    line(280, 656, 1140, 656, "#e8eaed", 1.5) + t(280, 700, "Pengguna berdasarkan sumber pengguna pertama ▾", { size: 16, fill: GRAY });
  return doc(1200, 780, "#f1f3f4", nav + main);
}

/* ───────────── Instagram Insights (ponsel) ───────────── */

function igKeterlibatan(): string {
  const C = 2 * Math.PI * 60;
  const donut =
    `<circle cx="270" cy="420" r="60" fill="none" stroke="#7a2bd6" stroke-width="30"/>` +
    `<circle cx="270" cy="420" r="60" fill="none" stroke="#d11dc2" stroke-width="30" stroke-dasharray="${(C * 0.657).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 270 420)"/>`;
  const inner =
    `<path d="M44 66 l-16 0 m0 0 l10 -10 m-10 10 l10 10" fill="none" stroke="${INK}" stroke-width="3"/>` +
    t(270, 76, "Keterlibatan", { size: 30, weight: 700, anchor: "middle" }) + circle(500, 66, 16, "#fff", { stroke: INK, sw: 2.5 }) + t(500, 73, "i", { size: 20, weight: 700, anchor: "middle" }) +
    r(30, 112, 240, 52, "#f0f2f5", { rx: 10 }) + t(50, 146, "7 Hari Terakhir  ▾", { size: 22, weight: 600 }) + t(510, 146, "2 Agu - 8 Agu", { size: 21, anchor: "end" }) +
    line(0, 190, 540, 190, "#e4e6eb") +
    t(270, 272, "35", { size: 64, weight: 600, anchor: "middle" }) + t(270, 312, "Akun yang terlibat", { size: 25, anchor: "middle" }) +
    t(110, 420, "65,7%", { size: 30, weight: 700, anchor: "middle" }) + t(110, 452, "Pengikut  ●", { size: 18, fill: GRAY, anchor: "middle" }) +
    t(440, 372, "+50%", { size: 17, fill: "#1a7f4b", anchor: "middle" }) + t(440, 420, "34,3%", { size: 30, weight: 700, anchor: "middle" }) + t(440, 452, "●  Bukan pengikut", { size: 18, fill: GRAY, anchor: "middle" }) +
    donut +
    t(30, 570, "Berdasarkan jenis konten", { size: 28, weight: 700 }) +
    r(30, 592, 90, 48, "#e0f1ff", { rx: 10 }) + t(75, 624, "Semua", { size: 20, anchor: "middle" }) +
    r(132, 592, 140, 48, "#f0f2f5", { rx: 10 }) + t(202, 624, "Pengikut", { size: 20, anchor: "middle" }) +
    r(284, 592, 200, 48, "#f0f2f5", { rx: 10 }) + t(384, 624, "Bukan pengikut", { size: 20, anchor: "middle" }) +
    t(30, 712, "Postingan", { size: 22, fill: GRAY }) + t(510, 712, "34", { size: 24, weight: 600, anchor: "end" }) +
    r(30, 726, 310, 16, "#d11dc2", { rx: 3 }) + r(340, 726, 170, 16, "#7a2bd6", { rx: 3 }) +
    t(30, 798, "Cerita", { size: 22, fill: GRAY }) + t(510, 798, "2", { size: 24, weight: 600, anchor: "end" }) + r(30, 812, 30, 16, "#d11dc2", { rx: 3 }) +
    t(30, 892, "Konten teratas", { size: 28, weight: 700 }) + t(510, 892, "Lihat semua", { size: 22, fill: BLUE, anchor: "end" });
  return doc(540, 960, "#fff", inner);
}

/* ───────────── TikTok Ads Manager & TikTok Shop ───────────── */

function tiktokAdsTujuan(): string {
  const PINK = "#fe2c55";
  const items: Array<[string, string]> = [["Kesadaran", ""], ["Jangkauan", "i"], ["Pertimbangan", ""], ["Trafik", "i"], ["Tayangan video", "i"], ["Interaksi komunitas", "i"], ["Konversi", ""], ["Promosi aplikasi", "i"], ["Perolehan prospek", "i"], ["Konversi situs", "i"], ["Penjualan produk", "i"]];
  let list = "", y = 214;
  items.forEach(([label, kind]) => {
    if (!kind) { list += t(210, y + 16, label, { size: 17, fill: GRAY }); y += 26; return; }
    const sel = label === "Penjualan produk";
    list += r(210, y, 320, 50, sel ? "#fff" : "#f5f5f5", { rx: 6, stroke: sel ? PINK : undefined, sw: 2 }) + radio(236, y + 25, sel, PINK) + t(264, y + 32, label, { size: 18, weight: sel ? 700 : 400 });
    y += 60;
  });
  const inner =
    r(0, 0, 1280, 60, "#000") + t(40, 40, "Ads Manager", { size: 24, weight: 700, fill: "#fff" }) +
    ["Dashboard", "Kampanye", "Alat", "Analitik"].map((s, i) => t(300 + i * 130, 38, s, { size: 18, fill: "#fff" })).join("") +
    r(890, 14, 250, 34, "#1c1c1c", { rx: 17, stroke: "#555", sw: 1.5 }) + t(1015, 38, "Akun Contoh01 ▾", { size: 16, fill: "#fff", anchor: "middle" }) +
    r(0, 60, 170, 840, "#fff") +
    circle(30, 104, 13, "#000") + t(30, 110, "1", { size: 15, weight: 700, fill: "#fff", anchor: "middle" }) + t(54, 110, "Kampanye", { size: 18, weight: 600 }) +
    r(0, 130, 170, 44, "#eee") + t(30, 159, "•  Tujuan iklan", { size: 16, weight: 600 }) + t(30, 198, "•  Pengaturan", { size: 16, fill: GRAY }) +
    circle(30, 244, 13, "#fff", { stroke: "#9aa0a6", sw: 1.5 }) + t(30, 250, "2", { size: 15, anchor: "middle", fill: GRAY }) + t(54, 250, "Grup iklan", { size: 18, fill: GRAY }) +
    circle(30, 290, 13, "#fff", { stroke: "#9aa0a6", sw: 1.5 }) + t(30, 296, "3", { size: 15, anchor: "middle", fill: GRAY }) + t(54, 296, "Iklan", { size: 18, fill: GRAY }) +
    t(200, 104, "Buat baru", { size: 18, weight: 600 }) + r(200, 114, 90, 3, PINK) + t(330, 104, "Gunakan yang ada", { size: 18, fill: GRAY }) +
    r(1060, 86, 80, 34, "#eee", { rx: 5 }) + t(1100, 109, "Dasar", { size: 15, anchor: "middle" }) + r(1150, 86, 100, 34, "#fff", { rx: 5, stroke: PINK, sw: 1.5 }) + t(1200, 109, "Lanjutan", { size: 15, fill: PINK, anchor: "middle" }) +
    r(190, 130, 1060, 700, "#fff", { rx: 8 }) +
    t(210, 186, "Tujuan iklan", { size: 24, weight: 700 }) + list +
    r(560, 160, 670, 640, "#fff", { rx: 8, stroke: "#eee", sw: 1.5 }) +
    r(590, 188, 70, 70, "#ffe3e9", { rx: 14 }) + r(610, 208, 30, 30, PINK, { rx: 6 }) +
    t(690, 216, "Penjualan produk", { size: 26, weight: 700 }) + t(690, 248, "Jual produk dari TikTok Shop, situs, dan aplikasimu.", { size: 17, fill: GRAY }) +
    chip(1120, 196, "Tips", { fill: "#e3f2fd", color: "#1565c0", size: 15 }) +
    line(590, 290, 1200, 290, "#eee") +
    t(590, 340, "Sumber produk", { size: 22, weight: 700 }) +
    r(590, 366, 300, 140, "#fff", { rx: 6, stroke: PINK, sw: 2.5 }) + radio(618, 396, true, PINK) + t(648, 403, "Katalog", { size: 19, weight: 600 }) +
    t(618, 436, "Promosikan produk dari katalog", { size: 15, fill: GRAY }) + t(618, 458, "dengan Iklan Belanja Video.", { size: 15, fill: GRAY }) +
    r(910, 366, 300, 140, "#f5f5f5", { rx: 6 }) + radio(938, 396, false, PINK) + t(968, 403, "TikTok Shop", { size: 19, weight: 600 }) +
    t(938, 436, "Promosikan produk dari toko,", { size: 15, fill: GRAY }) + t(938, 458, "dengan iklan video/LIVE/produk.", { size: 15, fill: GRAY }) +
    r(0, 840, 1280, 60, "#fff") + btn(200, 848, 100, 44, "Keluar", "#f5f5f5", INK, 16) + t(330, 877, "Draf tersimpan", { size: 15, fill: GRAY }) + btn(1130, 848, 120, 44, "Lanjutkan", PINK, "#fff", 17);
  return doc(1280, 900, "#f5f5f5", inner);
}

function tiktokShopBeranda(): string {
  const NAVY = "#10153c";
  const menu: Array<[string, number, string]> = [["Halaman beranda", 112, "sel"], ["Produk", 172, "hd"], ["Kelola Produk", 214, "sub"], ["Optimasi Produk", 258, "sub"], ["Tambah Produk", 302, "hit"], ["Penilaian Produk", 346, "sub"], ["Atur Sekaligus", 390, "sub"], ["Pesanan", 448, "hd"], ["Pengiriman", 500, "hd"], ["Promosi", 552, "hd"], ["Dekorasi Toko", 604, "hd"], ["Keuangan", 656, "hd"], ["Iklan", 708, "hd"], ["Pusat bantuan", 760, "hd"]];
  const menuSvg = menu.map(([label, y, kind]) => {
    if (kind === "sel") return t(40, y, label, { size: 17, weight: 700, fill: "#2f54eb" }) + r(14, y - 15, 14, 14, "#2f54eb", { rx: 3 });
    if (kind === "hit") return r(20, y - 28, 168, 40, "#fff", { stroke: "#e53935", sw: 3 }) + t(48, y - 2, label, { size: 16, weight: 600 });
    if (kind === "sub") return t(48, y - 2, label, { size: 16, fill: "#444" });
    return r(14, y - 15, 14, 14, "#8a8f98", { rx: 3 }) + t(40, y, label, { size: 17, weight: 600 }) + (label === "Iklan" ? chip(110, y - 20, "HOT", { fill: "#fdecea", color: "#e53935", size: 12 }) : "");
  }).join("");
  const counters = [["Pesanan Baru", 240], ["Pengembalian", 410], ["Stok Habis", 560], ["Produk Gagal QC", 700]]
    .map(([l, x]) => t(x as number, 346, l as string, { size: 15, fill: GRAY }) + t(x as number, 384, "0", { size: 30, weight: 700 })).join("");
  const inner =
    r(0, 0, 1280, 60, NAVY) + t(40, 38, "Seller Center", { size: 20, weight: 700, fill: "#fff" }) +
    ["Promosi Afiliasi", "Kelola Live Streaming", "Universitas Penjual"].map((s, i) => t(300 + i * 220, 38, s, { size: 17, weight: 600, fill: "#fff" })).join("") +
    t(1180, 38, "Toko Contoh ▾", { size: 16, fill: "#fff", anchor: "end" }) +
    r(0, 60, 200, 740, "#fff") + menuSvg +
    r(220, 80, 740, 160, "#dff4ee", { rx: 8 }) + t(250, 140, "Ikuti Webinar untuk Jadi", { size: 26, weight: 700 }) + t(250, 174, "Penjual Terbaik!", { size: 26, weight: 700 }) +
    btn(250, 192, 190, 34, "Pelajari lebih lanjut", "#fff", INK, 14) + r(760, 100, 170, 120, "#bfe6dc", { rx: 12 }) +
    r(220, 260, 740, 150, "#fff", { rx: 8 }) + t(240, 304, "Penting Hari Ini", { size: 21, weight: 700 }) + counters +
    r(220, 430, 740, 360, "#fff", { rx: 8 }) + t(240, 476, "Kompas Data", { size: 21, weight: 700 }) + t(400, 476, "Diperbarui pada 7 Sep 2022 15:44", { size: 14, fill: GRAY }) +
    r(240, 500, 190, 84, "#f5f6f8", { rx: 8 }) + t(256, 534, "Penghasilan hari ini", { size: 14, fill: GRAY }) + t(256, 566, "Rp0", { size: 22, weight: 700 }) +
    r(470, 500, 230, 84, "#fff", { rx: 8, stroke: "#6a5cf5", sw: 2 }) + t(490, 534, "Toko", { size: 16, weight: 600 }) + t(680, 534, "0%", { size: 18, anchor: "end" }) + t(490, 566, "Rp0", { size: 20, weight: 700 }) +
    r(730, 500, 210, 84, "#f5f6f8", { rx: 8 }) + t(750, 534, "Afiliasi", { size: 16, weight: 600 }) + t(920, 534, "0%", { size: 18, anchor: "end" }) + t(750, 566, "Rp0", { size: 20, weight: 700 }) +
    circle(330, 690, 70, "#fff", { stroke: "#e6e9f0", sw: 22 }) + t(330, 690, "Urutkan", { size: 15, anchor: "middle", fill: GRAY }) + t(330, 712, "menurut...", { size: 15, anchor: "middle", fill: GRAY }) +
    t(560, 740, "Tidak ada penghasilan dari tab toko hari ini.", { size: 15, fill: "#9aa3c0" }) +
    r(980, 80, 280, 250, "#fff", { rx: 8 }) + t(1010, 124, "Toko Contoh", { size: 17, weight: 600 }) + `<path d="M1030 250 a90 90 0 0 1 180 0" fill="none" stroke="#bfe6c8" stroke-width="22"/>` + t(1120, 262, "Risiko Rendah", { size: 17, weight: 600, fill: "#1a7f4b", anchor: "middle" }) + t(1010, 312, "Pelajari Selengkapnya  ›", { size: 14 }) +
    r(980, 350, 280, 150, "#fff", { rx: 8 }) + t(1010, 392, "Batas Penjual Baru", { size: 19, weight: 700 }) + t(1010, 440, "Hingga 100 pesanan per hari", { size: 17 }) + t(1010, 476, "Lainnya  ›", { size: 14 }) +
    r(980, 520, 280, 270, "#fff", { rx: 8 }) + t(1010, 562, "Tidak ada pengumuman", { size: 19, weight: 700 }) +
    t(1010, 610, "•  HARI TERAKHIR! Kompetisi", { size: 14 }) + t(1022, 632, "peringkat video pendek...", { size: 14 }) + t(1022, 654, "07/09/2022 13:31", { size: 12, fill: GRAY }) +
    t(1010, 694, "•  [Penting] Pengumuman", { size: 14 }) + t(1022, 716, "Terkait Manfaat dan...", { size: 14 }) + t(1022, 738, "06/09/2022 21:36", { size: 12, fill: GRAY });
  return doc(1280, 800, "#f5f6f8", inner);
}

/* ───────────── Shopee Seller Centre ───────────── */

function shopeeBeranda(): string {
  const OR = "#ee4d2d";
  const menu: Array<[string, number, string]> = [["Pengiriman", 112, "hd"], ["Pengiriman Saya", 152, "sub"], ["Pengiriman Massal", 192, "sub"], ["Atur Pengiriman", 232, "sub"], ["Pesanan", 292, "hd"], ["Pesanan Saya", 332, "sub"], ["Pembatalan", 372, "sub"], ["Pengembalian", 412, "sub"], ["Produk", 472, "hd"], ["Produk Saya", 512, "sub"], ["Tambah Produk", 552, "hit"], ["Pelanggaran Saya", 592, "sub"], ["Promosi Saya", 652, "hd"], ["Promosi Saya", 692, "sub"], ["Iklan Shopee", 732, "hit"], ["Keuangan", 792, "hd"]];
  const menuSvg = menu.map(([label, y, kind]) => {
    if (kind === "hd") return r(24, y - 14, 16, 16, "#8a8f98", { rx: 3 }) + t(54, y, label, { size: 17, weight: 600 }) + t(190, y, "⌃", { size: 16, fill: GRAY, anchor: "end" });
    if (kind === "hit") return r(30, y - 26, 170, 38, "#fff4f1", { rx: 6, stroke: OR, sw: 2 }) + t(54, y - 2, label, { size: 16, weight: 600, fill: OR });
    return t(54, y, label, { size: 16, fill: "#444" });
  }).join("");
  const c1 = [["Belum Bayar", 330], ["Perlu Diproses", 520], ["Telah Diproses", 710], ["Pembatalan", 890]];
  const c2 = [["Pengembalian", 330], ["Produk Diblokir", 520], ["Produk Habis", 710], ["Promo Akan Datang", 890]];
  const cnt = (arr: Array<Array<string | number>>, y: number) => arr.map(([l, x]) => t(x as number, y, "0", { size: 24, weight: 700, fill: "#2673dd", anchor: "middle" }) + t(x as number, y + 28, l as string, { size: 13, anchor: "middle" })).join("");
  const inner =
    r(0, 0, 1280, 64, "#fff") + r(24, 14, 36, 36, OR, { rx: 8 }) + t(74, 42, "Seller Centre", { size: 24, weight: 600 }) +
    circle(880, 32, 18, "#dde1e6") + t(910, 38, "penjual_contoh", { size: 15, fill: GRAY }) + btn(1090, 16, 170, 34, "Pusat Edukasi Penjual", "#fff", INK, 13, 17) +
    r(0, 64, 210, 760, "#fff") + menuSvg +
    r(230, 80, 770, 70, "#fff8e1", { stroke: "#f7d56b", sw: 1.5 }) + t(250, 108, "PENTING: Karena lonjakan pesanan pada puncak 6.6 Rumah & Hobi Sale, batas masa", { size: 15 }) + t(250, 132, "pengemasan pesanan non-Pre-order yang masuk 6-8 Juni diperpanjang 1 hari untuk semua jasa kirim.", { size: 15 }) +
    r(230, 166, 770, 100, OR, { rx: 4 }) + t(560, 212, "BUAT VOUCHER TOKO SEKARANG!", { size: 28, weight: 800, fill: "#ffe082", anchor: "middle" }) + t(560, 244, "Raih Lebih Banyak Pembeli & Tingkatkan Penjualanmu", { size: 18, fill: "#fff", anchor: "middle" }) +
    btn(820, 196, 150, 44, "CEK CARANYA", "#fff", OR, 15, 4) +
    r(230, 286, 770, 260, "#fff", { rx: 4 }) + t(256, 328, "Yang Perlu Dilakukan", { size: 22, weight: 700 }) + t(256, 354, "Hal-hal yang perlu kamu tangani", { size: 14, fill: GRAY }) +
    cnt(c1, 410) + cnt(c2, 500) +
    r(230, 566, 770, 250, "#fff", { rx: 4 }) + t(256, 608, "Bisnis Saya", { size: 22, weight: 700 }) + t(430, 608, "Waktu update terakhir: GMT+7 13:00", { size: 14, fill: GRAY }) + t(980, 608, "Lainnya  ›", { size: 15, fill: "#2673dd", anchor: "end" }) +
    [["Penjualan", 270, "Rp 0"], ["Total Pengunjung", 560, "0"], ["Produk Dilihat", 800, "0"]].map(([l, x, v]) => t(x as number, 668, l as string, { size: 15, fill: GRAY }) + t(x as number, 712, v as string, { size: 26, weight: 700 })).join("") +
    r(1020, 80, 240, 210, "#fff", { rx: 4 }) + t(1042, 120, "Berita", { size: 20, weight: 700 }) + t(1240, 120, "Lainnya ›", { size: 14, fill: "#2673dd", anchor: "end" }) +
    t(1042, 160, "BARU: Upload Otomatis", { size: 14, weight: 700 }) + t(1042, 186, "Kini, kamu bisa menjadwalkan", { size: 13 }) + t(1042, 206, "postinganmu di Feed dan di-upload", { size: 13 }) + t(1042, 226, "secara otomatis!", { size: 13 }) + t(1042, 262, "Baru · 9 Juni 2021", { size: 12, fill: OR });
  return doc(1280, 824, "#f5f5f5", inner);
}

/* ───────────── Google Ads ───────────── */

function googleAdsRingkasan(): string {
  const nav: Array<[string, number]> = [["Ringkasan", 100], ["Peluang", 148], ["Kampanye", 208], ["Grup iklan", 252], ["Iklan & ekstensi", 296], ["Kata kunci", 340], ["Audiens", 384], ["Demografi", 428], ["Penempatan", 472], ["Setelan", 530], ["Lokasi", 574], ["Jadwal iklan", 618], ["Perangkat", 662]];
  const navSvg = nav.map(([l, y]) => (l === "Ringkasan" ? r(0, y - 30, 170, 44, "#1a73e8") + t(20, y - 2, l, { size: 17, weight: 600, fill: "#fff" }) : t(20, y - 2, l, { size: 17, fill: "#3c4043" }))).join("");
  const inner =
    r(0, 0, 1200, 56, "#5f6368") + t(24, 36, "Semua kampanye", { size: 22, fill: "#fff", weight: 600 }) + t(1170, 36, "Lihat versi sebelumnya", { size: 14, fill: "#fff", anchor: "end" }) +
    r(0, 56, 170, 700, "#fff") + navSvg +
    t(190, 100, "Ringkasan", { size: 26, weight: 600 }) + t(1180, 100, "7 hari terakhir  22 – 28 Jul 2017", { size: 15, fill: GRAY, anchor: "end" }) +
    r(190, 120, 990, 370, "#fff", { rx: 4 }) +
    r(210, 140, 160, 90, "#1a73e8") + t(226, 172, "Klik ▾", { size: 15, fill: "#fff" }) + t(226, 212, "13", { size: 32, weight: 600, fill: "#fff" }) +
    r(380, 140, 160, 90, "#e53935") + t(396, 172, "Tayangan ▾", { size: 15, fill: "#fff" }) + t(396, 212, "2,07 rb", { size: 32, weight: 600, fill: "#fff" }) +
    t(560, 172, "Rata-rata CPC", { size: 15, fill: GRAY }) + t(560, 212, "Rp 3.000", { size: 30, fill: "#3c4043" }) +
    t(740, 172, "Biaya", { size: 15, fill: GRAY }) + t(740, 212, "Rp 39.000", { size: 30, fill: "#3c4043" }) +
    [0, 1, 2, 3].map((i) => line(210, 270 + i * 55, 1160, 270 + i * 55, "#eceff1", 1.5)).join("") +
    `<polyline fill="none" stroke="#1a73e8" stroke-width="3.5" points="215,430 420,430 560,425 740,330 960,430 1160,430"/>` +
    `<polyline fill="none" stroke="#e53935" stroke-width="3.5" points="215,285 400,425 560,425 740,390 960,415 1160,420"/>` +
    t(215, 470, "22 Jul 2017", { size: 13, fill: GRAY }) + t(1160, 470, "28 Jul 2017", { size: 13, fill: GRAY, anchor: "end" }) +
    r(190, 510, 480, 230, "#fff", { rx: 4 }) + t(210, 548, "Perubahan terbesar", { size: 19, weight: 600 }) + t(210, 572, "7 hari terakhir dibandingkan periode sebelumnya", { size: 13, fill: GRAY }) +
    t(210, 620, "Edit Buku", { size: 15 }) + r(330, 600, 110, 30, "#fbbc04") + t(450, 620, "-Rp 3.300  -5%", { size: 14 }) +
    r(690, 510, 490, 230, "#fff", { rx: 4 }) + t(710, 548, "Kampanye", { size: 19, weight: 600 }) +
    t(850, 590, "Biaya ▾", { size: 14, fill: GRAY }) + t(980, 590, "Klik", { size: 14, fill: GRAY, anchor: "end" }) + t(1150, 590, "CTR", { size: 14, fill: GRAY, anchor: "end" }) +
    r(710, 606, 460, 50, "#fff") + t(710, 638, "● Edit Buku", { size: 15 }) + r(830, 608, 100, 46, "#1a73e8") + t(880, 638, "Rp 6.500", { size: 15, fill: "#fff", anchor: "middle" }) + t(980, 638, "13", { size: 15, anchor: "end" }) + t(1150, 638, "0,63%", { size: 15, anchor: "end" }) +
    t(710, 692, "● Iklan Valentine", { size: 15 }) + r(830, 666, 100, 40, "#e8f0fe") + t(880, 692, "Rp 0", { size: 15, anchor: "middle" }) + t(980, 692, "0", { size: 15, anchor: "end" }) + t(1150, 692, "0,00%", { size: 15, anchor: "end" });
  return doc(1200, 760, "#f1f3f4", inner);
}

/* ───────────── WhatsApp Business (ponsel) ───────────── */

function waKatalog(): string {
  const GREEN = "#075e54";
  const items: Array<[string, string, string, string]> = [["Teh Jahe Instan", "Rp 45.000", "#c8a46a", "#3f6b3a"], ["Teh Bunga Telang", "Rp 30.000", "#c8a46a", "#2a4e7a"], ["Jahe Merah Bubuk", "Rp 45.000", "#c8a46a", "#9a3a2a"], ["Jahe Emprit Bubuk", "Rp 45.000", "#c8a46a", "#6b7a3a"]];
  const rowsSvg = items.map(([n, p, c1, c2], i) => {
    const y = 380 + i * 128;
    return pouch(24, y, 80, 100, c1, c2) + t(130, y + 42, n, { size: 21, weight: 700 }) + t(130, y + 78, p, { size: 18, fill: GRAY }) + line(0, y + 116, 540, y + 116, "#eceff1", 1.5);
  }).join("");
  const inner =
    r(0, 0, 540, 90, GREEN) + `<path d="M40 46 h28 m-28 0 l11 -11 m-11 11 l11 11" fill="none" stroke="#fff" stroke-width="4"/>` + t(100, 58, "Katalog", { size: 30, weight: 600, fill: "#fff" }) +
    r(0, 90, 540, 260, "#6f7a73")  +
    t(270, 218, "Toko Contoh", { size: 40, weight: 700, fill: "#fff", anchor: "middle" }) +
    t(270, 256, "Kami menjual bumbu organik dari", { size: 18, fill: "#fff", anchor: "middle" }) + t(270, 280, "petani lokal dengan praktik berkelanjutan.", { size: 18, fill: "#fff", anchor: "middle" }) +
    rowsSvg +
    r(0, 900, 540, 60, "#fff") + r(60, 922, 18, 18, "#555", { rx: 3 }) + circle(270, 931, 14, "#fff", { stroke: "#555", sw: 3 }) + `<path d="M470 920 l-18 11 l18 11 z" fill="#555"/>`;
  return doc(540, 960, "#fff", inner);
}

function waDetailProduk(): string {
  const GREEN = "#075e54";
  const inner =
    r(0, 0, 540, 90, GREEN) + `<path d="M40 46 h28 m-28 0 l11 -11 m-11 11 l11 11" fill="none" stroke="#fff" stroke-width="4"/>` + t(100, 58, "Detail", { size: 30, weight: 600, fill: "#fff" }) +
    `<path d="M472 56 L494 44 M472 56 L494 68" stroke="#fff" stroke-width="3"/><circle cx="472" cy="56" r="6" fill="#fff"/><circle cx="496" cy="43" r="6" fill="#fff"/><circle cx="496" cy="69" r="6" fill="#fff"/>` +
    pouch(40, 130, 210, 270, "#c8a46a", "#9a3a2a") + pouch(290, 130, 210, 270, "#c8a46a", "#6b4a2a") +
    t(30, 480, "Jahe Merah Bubuk", { size: 28, weight: 700 }) + t(30, 524, "Rp 30.000", { size: 21, fill: GRAY }) +
    t(30, 570, "Bubuk jahe merah murni, tanpa pengawet.", { size: 18, fill: GRAY }) +
    btn(150, 620, 240, 56, "PESAN KE PENJUAL", "#25d366", "#fff", 18, 6) +
    r(0, 900, 540, 60, "#fff") + r(60, 922, 18, 18, "#555", { rx: 3 }) + circle(270, 931, 14, "#fff", { stroke: "#555", sw: 3 }) + `<path d="M470 920 l-18 11 l18 11 z" fill="#555"/>`;
  return doc(540, 960, "#fff", inner);
}

export const MARKETING_MOCKS: MockDef[] = [
  {
    id: "mock-meta-tujuan", title: "Mock: Meta Ads pilih tujuan kampanye", kind: "mock", device: "browser",
    tags: ["meta-ads", "facebook-ads", "tujuan-kampanye", "objective", "campaign", "buat-kampanye", "iklan", "mock"],
    description: "Dialog buat kampanye iklan: daftar tujuan (kesadaran, trafik, interaksi, prospek, aplikasi, penjualan) dengan deskripsi dan tombol lanjutkan. Data dummy.",
    regions: [
      { id: "daftar-tujuan", label: "Pilih tujuan", x: 190, y: 235, w: 270, h: 380 },
      { id: "penjualan", label: "Tujuan Penjualan", x: 190, y: 550, w: 270, h: 60 },
      { id: "deskripsi", label: "Deskripsi tujuan", x: 480, y: 420, w: 430, h: 220 },
      { id: "lanjutkan", label: "Lanjutkan", x: 780, y: 600, w: 130, h: 48 },
    ],
    source: SRC, svg: metaTujuan,
  },
  {
    id: "mock-meta-audiens", title: "Mock: Meta Ads set iklan audiens", kind: "mock", device: "browser",
    tags: ["meta-ads", "facebook-ads", "audiens", "audience", "targeting", "lokasi", "usia", "minat", "set-iklan", "iklan", "mock"],
    description: "Pengaturan audiens set iklan: lokasi, usia, jenis kelamin, penargetan mendetail, dengan panel definisi audiens dan perkiraan hasil harian. Data dummy.",
    regions: [
      { id: "lokasi", label: "Lokasi", x: 40, y: 285, w: 700, h: 100 },
      { id: "usia", label: "Usia", x: 40, y: 415, w: 700, h: 70 },
      { id: "jenis-kelamin", label: "Jenis kelamin", x: 40, y: 500, w: 700, h: 70 },
      { id: "kecualikan", label: "Tombol Kecualikan", x: 40, y: 212, w: 120, h: 40 },
      { id: "penargetan", label: "Penargetan mendetail", x: 40, y: 595, w: 700, h: 170 },
      { id: "ukuran-audiens", label: "Ukuran audiens", x: 830, y: 245, w: 350, h: 100 },
      { id: "hasil-harian", label: "Perkiraan hasil harian", x: 810, y: 376, w: 370, h: 330 },
    ],
    source: SRC, svg: metaAudiens,
  },
  {
    id: "mock-meta-anggaran", title: "Mock: Meta Ads anggaran dan jadwal", kind: "mock", device: "browser",
    tags: ["meta-ads", "facebook-ads", "anggaran", "budget", "daily-budget", "jadwal", "schedule", "set-iklan", "iklan", "mock"],
    description: "Kartu anggaran & jadwal set iklan: strategi anggaran harian, jumlah, perkiraan pembelanjaan, tanggal mulai dan berakhir. Data dummy.",
    regions: [
      { id: "strategi", label: "Strategi anggaran", x: 100, y: 196, w: 380, h: 56 },
      { id: "jumlah", label: "Jumlah anggaran", x: 480, y: 196, w: 560, h: 56 },
      { id: "perkiraan", label: "Perkiraan belanja", x: 100, y: 268, w: 940, h: 92 },
      { id: "tanggal-mulai", label: "Tanggal mulai", x: 100, y: 440, w: 700, h: 90 },
      { id: "tanggal-berakhir", label: "Tanggal berakhir", x: 100, y: 548, w: 700, h: 64 },
    ],
    source: SRC, svg: metaAnggaran,
  },
  {
    id: "mock-meta-materi", title: "Mock: Meta Ads materi iklan dan publikasi", kind: "mock", device: "browser",
    tags: ["meta-ads", "facebook-ads", "materi-iklan", "ad-creative", "creative", "iklan", "gambar", "video", "publish", "publikasikan", "mock"],
    description: "Penyusun iklan: pohon kampanye, pelengkap browser, tombol siapkan materi (iklan gambar/video), skor kampanye, pratinjau, dan tombol publikasikan. Data dummy.",
    regions: [
      { id: "pohon", label: "Struktur kampanye", x: 50, y: 20, w: 250, h: 230 },
      { id: "pelengkap", label: "Pelengkap browser", x: 340, y: 250, w: 480, h: 320 },
      { id: "judul-materi", label: "Judul materi iklan", x: 364, y: 620, w: 456, h: 66 },
      { id: "siapkan-materi", label: "Siapkan materi", x: 364, y: 696, w: 190, h: 48 },
      { id: "opsi-gambar", label: "Iklan gambar", x: 364, y: 752, w: 210, h: 46 },
      { id: "skor", label: "Skor kampanye", x: 860, y: 130, w: 400, h: 110 },
      { id: "publikasikan", label: "Publikasikan", x: 1110, y: 888, w: 140, h: 44 },
    ],
    source: SRC, svg: metaMateri,
  },
  {
    id: "mock-meta-laporan", title: "Mock: Meta Ads laporan hasil kampanye", kind: "mock", device: "browser",
    tags: ["meta-ads", "facebook-ads", "laporan", "report", "hasil", "metrik", "cpc", "ctr", "biaya-per-hasil", "jangkauan", "iklan", "mock"],
    description: "Tabel kampanye dengan kolom hasil, biaya per hasil, jangkauan, impresi, klik tautan, CPC, CTR dan baris total. Data dummy.",
    regions: [
      { id: "tab-kampanye", label: "Tab Kampanye", x: 24, y: 14, w: 190, h: 60 },
      { id: "kolom-hasil", label: "Hasil", x: 290, y: 170, w: 130, h: 400 },
      { id: "kolom-biaya", label: "Biaya per hasil", x: 440, y: 170, w: 180, h: 400 },
      { id: "kolom-cpc", label: "CPC", x: 1030, y: 170, w: 100, h: 400 },
      { id: "kolom-ctr", label: "CTR", x: 1150, y: 170, w: 100, h: 400 },
      { id: "baris-total", label: "Total", x: 0, y: 490, w: 1280, h: 78 },
    ],
    source: SRC, svg: metaLaporan,
  },
  {
    id: "mock-ga4-akuisisi", title: "Mock: GA4 ringkasan akuisisi", kind: "mock", device: "browser",
    tags: ["ga4", "google-analytics", "analytics", "akuisisi", "acquisition", "trafik", "pengguna", "sesi", "saluran", "mock"],
    description: "Ringkasan akuisisi: grafik pengguna, pengguna 30 menit terakhir, dan tiga tabel (pengguna baru per saluran, sesi per saluran, kampanye Google Ads). Data dummy.",
    regions: [
      { id: "grafik-pengguna", label: "Grafik pengguna", x: 40, y: 100, w: 640, h: 360 },
      { id: "realtime", label: "Pengguna realtime", x: 700, y: 100, w: 360, h: 360 },
      { id: "pengguna-baru", label: "Pengguna baru per saluran", x: 40, y: 490, w: 330, h: 330 },
      { id: "sesi-saluran", label: "Sesi per saluran", x: 385, y: 490, w: 330, h: 330 },
      { id: "google-ads", label: "Kampanye Google Ads", x: 730, y: 490, w: 330, h: 330 },
    ],
    source: SRC, svg: ga4Akuisisi,
  },
  {
    id: "mock-ga4-realtime", title: "Mock: GA4 ringkasan realtime", kind: "mock", device: "browser",
    tags: ["ga4", "google-analytics", "analytics", "realtime", "pengguna-aktif", "perangkat", "mock"],
    description: "Ringkasan realtime: pengguna 30 menit terakhir, pengguna per menit, kategori perangkat, dan filter negara. Data dummy.",
    regions: [
      { id: "menu-realtime", label: "Menu Realtime", x: 12, y: 78, w: 206, h: 44 },
      { id: "filter", label: "Filter pengguna", x: 262, y: 80, w: 700, h: 50 },
      { id: "pengguna-30-menit", label: "Pengguna 30 menit terakhir", x: 280, y: 160, w: 420, h: 100 },
      { id: "per-menit", label: "Pengguna per menit", x: 280, y: 270, w: 420, h: 100 },
      { id: "perangkat", label: "Kategori perangkat", x: 280, y: 385, w: 420, h: 250 },
    ],
    source: SRC, svg: ga4Realtime,
  },
  {
    id: "mock-ig-keterlibatan", title: "Mock: Instagram insight keterlibatan", kind: "mock", device: "phone",
    tags: ["instagram", "insight", "insights", "keterlibatan", "engagement", "analitik", "pengikut", "konten", "organik", "mock"],
    description: "Layar insight keterlibatan: akun yang terlibat, proporsi pengikut vs bukan pengikut, dan rincian per jenis konten. Data dummy.",
    regions: [
      { id: "periode", label: "Periode", x: 30, y: 112, w: 480, h: 52 },
      { id: "akun-terlibat", label: "Akun yang terlibat", x: 150, y: 215, w: 240, h: 110 },
      { id: "persentase", label: "Pengikut vs bukan pengikut", x: 30, y: 350, w: 480, h: 130 },
      { id: "jenis-konten", label: "Jenis konten", x: 30, y: 545, w: 480, h: 310 },
    ],
    source: SRC, svg: igKeterlibatan,
  },
  {
    id: "mock-tiktokads-tujuan", title: "Mock: TikTok Ads Manager tujuan iklan", kind: "mock", device: "browser",
    tags: ["tiktok-ads", "tiktok", "ads-manager", "tujuan-iklan", "objective", "campaign", "penjualan-produk", "iklan", "mock"],
    description: "Buat kampanye: tahapan kampanye/grup iklan/iklan, daftar tujuan iklan, detail Penjualan produk dan pilihan sumber produk. Data dummy.",
    regions: [
      { id: "tahapan", label: "Tahapan kampanye", x: 0, y: 80, w: 170, h: 240 },
      { id: "daftar-tujuan", label: "Tujuan iklan", x: 210, y: 200, w: 320, h: 600 },
      { id: "penjualan-produk", label: "Penjualan produk", x: 210, y: 686, w: 320, h: 54 },
      { id: "sumber-produk", label: "Sumber produk", x: 590, y: 320, w: 620, h: 200 },
      { id: "lanjutkan", label: "Lanjutkan", x: 1130, y: 848, w: 120, h: 44 },
    ],
    source: SRC, svg: tiktokAdsTujuan,
  },
  {
    id: "mock-tiktokshop-beranda", title: "Mock: TikTok Shop Seller Center beranda", kind: "mock", device: "browser",
    tags: ["tiktok-shop", "tiktok", "seller-center", "penjual", "toko", "produk", "tambah-produk", "pesanan", "marketplace", "umkm", "mock"],
    description: "Beranda seller center: menu produk (tambah produk), penting hari ini, kompas data penghasilan, dan batas penjual baru. Data dummy.",
    regions: [
      { id: "tambah-produk", label: "Tambah Produk", x: 20, y: 274, w: 168, h: 40 },
      { id: "menu-produk", label: "Menu Produk", x: 14, y: 152, w: 180, h: 260 },
      { id: "penting-hari-ini", label: "Penting hari ini", x: 220, y: 260, w: 740, h: 150 },
      { id: "kompas-data", label: "Kompas data", x: 220, y: 430, w: 740, h: 360 },
      { id: "batas-penjual", label: "Batas penjual baru", x: 980, y: 350, w: 280, h: 150 },
    ],
    source: SRC, svg: tiktokShopBeranda,
  },
  {
    id: "mock-shopee-beranda", title: "Mock: Shopee Seller Centre beranda", kind: "mock", device: "browser",
    tags: ["shopee", "seller-centre", "penjual", "toko", "iklan-shopee", "tambah-produk", "pesanan", "marketplace", "umkm", "mock"],
    description: "Beranda seller centre: menu pengiriman/pesanan/produk/promosi, banner voucher, daftar hal yang perlu dilakukan, dan bisnis saya. Data dummy.",
    regions: [
      { id: "tambah-produk", label: "Tambah Produk", x: 30, y: 526, w: 170, h: 38 },
      { id: "iklan-shopee", label: "Iklan Shopee", x: 30, y: 706, w: 170, h: 38 },
      { id: "banner-voucher", label: "Banner voucher", x: 230, y: 166, w: 770, h: 100 },
      { id: "perlu-dilakukan", label: "Yang perlu dilakukan", x: 230, y: 286, w: 770, h: 260 },
      { id: "bisnis-saya", label: "Bisnis saya", x: 230, y: 566, w: 770, h: 250 },
    ],
    source: SRC, svg: shopeeBeranda,
  },
  {
    id: "mock-gads-ringkasan", title: "Mock: Google Ads ringkasan kampanye", kind: "mock", device: "browser",
    tags: ["google-ads", "adwords", "iklan", "ringkasan", "overview", "klik", "tayangan", "cpc", "kampanye", "mock"],
    description: "Ringkasan akun iklan: kartu metrik klik/tayangan/CPC/biaya, grafik 7 hari, perubahan terbesar, dan tabel kampanye. Data dummy.",
    regions: [
      { id: "menu-kampanye", label: "Menu Kampanye", x: 0, y: 178, w: 170, h: 44 },
      { id: "kartu-metrik", label: "Kartu metrik", x: 210, y: 140, w: 700, h: 90 },
      { id: "grafik", label: "Grafik 7 hari", x: 210, y: 240, w: 950, h: 240 },
      { id: "perubahan", label: "Perubahan terbesar", x: 190, y: 510, w: 480, h: 230 },
      { id: "tabel-kampanye", label: "Tabel kampanye", x: 690, y: 510, w: 490, h: 230 },
    ],
    source: SRC, svg: googleAdsRingkasan,
  },
  {
    id: "mock-wa-katalog", title: "Mock: WhatsApp Business katalog produk", kind: "mock", device: "phone",
    tags: ["whatsapp", "whatsapp-business", "katalog", "produk", "toko", "umkm", "harga", "jualan", "mock"],
    description: "Layar katalog WhatsApp Business: header toko dengan deskripsi dan daftar produk beserta harga. Data dummy.",
    regions: [
      { id: "header-toko", label: "Header toko", x: 0, y: 90, w: 540, h: 260 },
      { id: "daftar-produk", label: "Daftar produk", x: 0, y: 370, w: 540, h: 520 },
      { id: "produk-pertama", label: "Produk pertama", x: 0, y: 372, w: 540, h: 120 },
      { id: "harga-pertama", label: "Harga produk", x: 130, y: 436, w: 220, h: 36 },
    ],
    source: SRC, svg: waKatalog,
  },
  {
    id: "mock-wa-detail-produk", title: "Mock: WhatsApp Business detail produk", kind: "mock", device: "phone",
    tags: ["whatsapp", "whatsapp-business", "detail-produk", "produk", "pesan", "toko", "umkm", "closing", "mock"],
    description: "Layar detail produk WhatsApp Business: foto produk, nama, harga, dan tombol pesan ke penjual. Data dummy.",
    regions: [
      { id: "foto-produk", label: "Foto produk", x: 40, y: 130, w: 460, h: 270 },
      { id: "nama-harga", label: "Nama dan harga", x: 30, y: 450, w: 480, h: 90 },
      { id: "pesan", label: "Pesan ke penjual", x: 150, y: 620, w: 240, h: 56 },
    ],
    source: SRC, svg: waDetailProduk,
  },
];
