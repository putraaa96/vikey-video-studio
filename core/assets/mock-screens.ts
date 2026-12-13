import { addScreenAsset, loadScreenLibrary, screenLibraryDir, type NewAssetInput } from "./screens.js";
import { MARKETING_MOCKS } from "./mock-marketing.js";

/**
 * Mock UI buatan sendiri (SVG, data dummy) — cadangan bila tidak ada aset nyata
 * yang cocok. Sengaja generik: BUKAN tampilan produk/merek mana pun, dan tidak
 * memuat logo. Teks di dalamnya selalu benar karena ditulis kode.
 */
const FONT = `font-family="Inter, Arial, sans-serif"`;
const W = 1200, H = 700;

function campaignList(): string {
  const rows = [
    ["Kampanye Trafik Web", "Aktif", "1.240", "Rp 85", "Rp 20.000"],
    ["Kampanye Penjualan", "Aktif", "318", "Rp 410", "Rp 50.000"],
    ["Retargeting Pengunjung", "Nonaktif", "—", "—", "Rp 25.000"],
    ["Awareness Merek", "Aktif", "9.870", "Rp 12", "Rp 30.000"],
  ];
  const cols = [40, 440, 640, 800, 960];
  let body = "";
  rows.forEach((r, i) => {
    const y = 196 + i * 78;
    body += `<rect x="24" y="${y - 38}" width="${W - 48}" height="70" fill="${i % 2 ? "#ffffff" : "#f7f8fa"}"/>`;
    r.forEach((c, j) => { body += `<text x="${cols[j]}" y="${y + 6}" ${FONT} font-size="26" fill="${j === 1 ? (c === "Aktif" ? "#1a7f4b" : "#8a8f98") : "#1c1e21"}">${c}</text>`; });
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<rect width="${W}" height="${H}" fill="#eef0f3"/>
<rect x="0" y="0" width="${W}" height="84" fill="#ffffff"/>
<text x="40" y="54" ${FONT} font-size="34" font-weight="700" fill="#1c1e21">Kampanye</text>
<rect x="940" y="20" width="220" height="46" rx="10" fill="#1877f2"/><text x="1050" y="52" text-anchor="middle" ${FONT} font-size="24" font-weight="700" fill="#fff">Buat kampanye</text>
<rect x="24" y="100" width="${W - 48}" height="52" fill="#e4e6eb"/>
${["Nama kampanye", "Status", "Hasil", "Biaya/hasil", "Anggaran"].map((t, i) => `<text x="${cols[i]}" y="134" ${FONT} font-size="22" font-weight="700" fill="#4b4f56">${t}</text>`).join("")}
${body}
<rect x="24" y="${H - 78}" width="${W - 48}" height="54" fill="#ffffff"/><text x="40" y="${H - 42}" ${FONT} font-size="24" fill="#4b4f56">Hasil dari 4 kampanye</text>
</svg>`;
}

function performanceChart(): string {
  const bars = [38, 52, 47, 66, 81, 74, 92];
  const days = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
  let g = "";
  bars.forEach((v, i) => {
    const x = 120 + i * 140, h = v * 4.4;
    g += `<rect x="${x}" y="${600 - h}" width="84" height="${h}" rx="10" fill="${i === bars.length - 1 ? "#1877f2" : "#9ec3fb"}"/><text x="${x + 42}" y="640" text-anchor="middle" ${FONT} font-size="24" fill="#4b4f56">${days[i]}</text>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<rect width="${W}" height="${H}" fill="#ffffff"/>
<text x="40" y="60" ${FONT} font-size="34" font-weight="700" fill="#1c1e21">Performa 7 hari</text>
<rect x="40" y="90" width="260" height="110" rx="14" fill="#eef0f3"/><text x="64" y="132" ${FONT} font-size="22" fill="#4b4f56">Jangkauan</text><text x="64" y="176" ${FONT} font-size="40" font-weight="700" fill="#1c1e21">48.2K</text>
<rect x="320" y="90" width="260" height="110" rx="14" fill="#eef0f3"/><text x="344" y="132" ${FONT} font-size="22" fill="#4b4f56">Klik</text><text x="344" y="176" ${FONT} font-size="40" font-weight="700" fill="#1c1e21">1.9K</text>
<rect x="600" y="90" width="260" height="110" rx="14" fill="#eef0f3"/><text x="624" y="132" ${FONT} font-size="22" fill="#4b4f56">Biaya per klik</text><text x="624" y="176" ${FONT} font-size="40" font-weight="700" fill="#1c1e21">Rp 310</text>
<line x1="90" y1="600" x2="1130" y2="600" stroke="#c9ccd1" stroke-width="3"/>
${g}
</svg>`;
}

const BASE_MOCKS: Array<Omit<NewAssetInput, "data" | "ext"> & { svg: () => string }> = [
  {
    id: "mock-daftar-kampanye", title: "Mock: daftar kampanye iklan", kind: "mock", device: "browser",
    tags: ["ads-manager", "campaign-list", "mock", "iklan", "dashboard"],
    description: "Tabel kampanye iklan generik (nama, status, hasil, biaya per hasil, anggaran) dengan tombol buat kampanye. Data dummy.",
    regions: [
      { id: "buat", label: "Buat kampanye", x: 940, y: 20, w: 220, h: 46 },
      { id: "tabel", label: "Daftar kampanye", x: 24, y: 100, w: 1152, h: 470 },
      { id: "status", label: "Status", x: 640, y: 100, w: 140, h: 470 },
      { id: "anggaran", label: "Anggaran", x: 940, y: 100, w: 230, h: 470 },
    ],
    source: { name: "mock buatan sendiri", note: "generik, bukan tampilan produk mana pun" },
    svg: campaignList,
  },
  {
    id: "mock-performa-iklan", title: "Mock: grafik performa iklan 7 hari", kind: "mock", device: "browser",
    tags: ["ads-manager", "performance", "chart", "mock", "iklan", "analytics"],
    description: "Tiga kartu metrik (jangkauan, klik, biaya per klik) dan grafik batang 7 hari. Data dummy.",
    regions: [
      { id: "jangkauan", label: "Jangkauan", x: 40, y: 90, w: 260, h: 110 },
      { id: "klik", label: "Klik", x: 320, y: 90, w: 260, h: 110 },
      { id: "biaya", label: "Biaya per klik", x: 600, y: 90, w: 260, h: 110 },
      { id: "grafik", label: "Grafik", x: 90, y: 250, w: 1040, h: 400 },
    ],
    source: { name: "mock buatan sendiri", note: "generik, bukan tampilan produk mana pun" },
    svg: performanceChart,
  },
];

const MOCKS = [...BASE_MOCKS, ...MARKETING_MOCKS];

/** Daftarkan mock yang belum ada (idempoten). Mengembalikan id yang ditambahkan. */
export async function ensureMockScreens(dir = screenLibraryDir()): Promise<string[]> {
  const lib = await loadScreenLibrary(dir);
  const have = new Set(lib.assets.map((a) => a.id));
  const added: string[] = [];
  for (const m of MOCKS) {
    if (have.has(m.id)) continue;
    const { svg, ...rest } = m;
    await addScreenAsset({ ...rest, data: Buffer.from(svg(), "utf8"), ext: ".svg" }, dir);
    added.push(m.id);
  }
  return added;
}
