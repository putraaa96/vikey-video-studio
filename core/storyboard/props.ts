/**
 * Kosakata Scene Composer (docs/scene-composer-plan.md): BENDA (`prop.kind`) dan
 * KEJADIAN (event) yang boleh dirakit LLM lewat pola `scene`.
 *
 * Satu sumber kebenaran untuk: daftar benda, daftar kejadian, matriks benda↔kejadian,
 * ukuran kotak per benda (dipakai resolver), dan bantuan angka (hitung naik harga).
 * Komponen Remotion (remotion/src/storyboard/Prop.tsx) hanya menggambar; tidak menghitung layout.
 */

/** Benda per kelompok. P1 Harga & belanja · P2 Chat & CS · P3 Waktu · P4 Orang & toko · P5 Iklan & uang · P6 Umum. */
export const PROP_KINDS = [
  // P1
  "price", "product", "cart", "checkout", "receipt", "fee", "discount",
  // P2
  "chat", "message", "notification", "admin",
  // P3
  "clock", "timer", "calendar",
  // P4
  "buyer", "store", "crowd",
  // P5
  "wallet", "coins", "trend", "ad", "bars",
  // P6
  "number", "icon", "stamp", "arrow", "label", "phone",
] as const;
export type PropKind = (typeof PROP_KINDS)[number];

export const PROP_KIND_INFO: Record<PropKind, string> = {
  price: "label harga (text = harga persis dari VO, label = keterangan kecil); bisa dicoret / naik / turun",
  product: "kartu produk (text = nama produk, label = harga)",
  cart: "keranjang belanja dengan badge jumlah",
  checkout: "tombol checkout/bayar (text = tulisan tombol)",
  receipt: "struk (rows = baris {label,value} maks 4, text = total)",
  fee: "baris biaya tambahan (label = nama biaya mis. Ongkir, text = nominal)",
  discount: "badge diskon (text = mis. 50%)",
  chat: "jendela chat ringkas (text = nama kontak, messages = 1-2 bubble {side,text})",
  message: "satu bubble chat lepas (text = isi pesan)",
  notification: "banner notifikasi (text = judul, label = isi singkat)",
  admin: "avatar admin/CS + status online (text = nama)",
  clock: "jam analog (label = keterangan)",
  timer: "penghitung waktu (text = durasi dari VO, mis. 15 menit)",
  calendar: "kalender (text = tanggal/hari)",
  buyer: "avatar pembeli ikon garis (label = mis. Pembeli)",
  store: "etalase toko (text = nama toko, mis. Toko kamu / Toko sebelah)",
  crowd: "kerumunan 4 orang (label = mis. Pelanggan)",
  wallet: "dompet + saldo (label = mis. Saldo iklan, text = nominal dari VO); bisa naik/turun/habis",
  coins: "tumpukan koin/uang (label opsional); bisa pindah (moveTo) atau habis",
  trend: "garis tren (label = apa yang diukur, text = nilai akhir opsional); rise = naik, fall = turun",
  ad: "kartu iklan (label = nama iklan/platform, text = biaya dari VO)",
  bars: "grafik batang kecil (rows = 2-4 {label,value}, value = angka dari VO); fill = batang tumbuh",
  number: "angka besar tanpa kartu (text = angka + satuan dari VO, label = keterangan)",
  icon: "ikon garis besar (icon = nama ikon dari DAFTAR IKON, label = kata kunci)",
  stamp: "stempel teks besar (text = maks 3 kata)",
  arrow: "panah ke kanan (label = keterangan opsional, mis. 2x lipat)",
  label: "teks pendek besar (text = maks 24 karakter)",
  phone: "HP (text = judul layar/aplikasi, label = isi singkat); send = notifikasi masuk",
};

export const SCENE_EVENTS = [
  "appear", "disappear", "strike", "replace", "rise", "fall", "countTo", "tick", "skip", "moveTo",
  "send", "unread", "reply", "typing", "offline", "check", "fill", "empty", "highlight", "shake", "stamp", "mood",
] as const;
export type SceneEvent = (typeof SCENE_EVENTS)[number];

export const SCENE_EVENT_INFO: Record<SceneEvent, string> = {
  appear: "benda muncul",
  disappear: "benda menghilang",
  strike: "dicoret (harga lama / biaya batal)",
  replace: "benda target diganti benda `with` di tempat yang sama (formasi swap)",
  rise: "angka naik (merah, panah naik); setelah replace, angka berjalan dari nilai lama",
  fall: "angka turun (hijau, panah turun)",
  countTo: "angka dihitung naik dari 0",
  tick: "jam berputar / waktu berjalan sampai `value` (mis. 15 menit); pada chat = badge lama menunggu",
  skip: "kalender melompat ke `value`",
  moveTo: "benda berpindah ke benda `with` (formasi journey)",
  send: "bubble chat terkirim",
  unread: "centang tetap abu-abu: belum dibalas (`value` opsional)",
  reply: "balasan masuk (`value` = isi balasan, wajib)",
  typing: "sedang mengetik…",
  offline: "admin jadi offline",
  check: "centang hijau (berhasil)",
  fill: "keranjang terisi (`value` = jumlah)",
  empty: "jadi kosong / sepi",
  highlight: "disorot (denyut)",
  shake: "bergetar (gagal / kecewa)",
  stamp: "stempel di atas benda (`value` = maks 3 kata, wajib)",
  mood: "ekspresi berubah (`value` = senang | kecewa); boleh 2× pada pembeli yang sama (mis. kecewa lalu senang di toko lain)",
};

const ALL = "*" as const;
/** Benda yang boleh menerima kejadian ini (target). */
export const EVENT_TARGETS: Record<SceneEvent, readonly PropKind[] | typeof ALL> = {
  appear: ALL, disappear: ALL, replace: ALL, highlight: ALL, shake: ALL, stamp: ALL,
  strike: ["price", "fee", "product", "receipt", "wallet", "ad", "number", "label"],
  rise: ["price", "fee", "product", "receipt", "wallet", "ad", "number", "trend"],
  fall: ["price", "fee", "product", "receipt", "wallet", "ad", "number", "trend"],
  countTo: ["price", "fee", "timer", "receipt", "wallet", "ad", "number"],
  tick: ["clock", "timer", "chat"],
  skip: ["calendar"],
  moveTo: ["buyer", "cart", "message", "coins"],
  send: ["chat", "message", "phone"],
  unread: ["chat", "message"],
  reply: ["chat"],
  typing: ["chat", "admin"],
  offline: ["admin"],
  check: ["checkout", "product", "receipt", "cart", "ad", "phone", "icon"],
  fill: ["cart", "coins", "bars"],
  empty: ["cart", "store", "crowd", "wallet", "coins", "ad", "icon"],
  mood: ["buyer"],
};
export const eventAllowed = (ev: SceneEvent, kind: PropKind): boolean => {
  const t = EVENT_TARGETS[ev];
  return t === ALL || t.includes(kind);
};

/**
 * Kejadian → preset aksi katalog (config/motion-presets.json) + bagian (`target`) yang
 * progresnya dibaca komponen. `part: null` = aksi pada elemen utuh (transform/opacity).
 */
export const EVENT_ACTION: Record<Exclude<SceneEvent, "appear" | "replace">, { preset: string; part: string | null; durationMs: number }> = {
  disappear: { preset: "exit", part: null, durationMs: 350 },
  strike: { preset: "strike", part: "strike", durationMs: 450 },
  rise: { preset: "rise", part: "rise", durationMs: 900 },
  fall: { preset: "fall", part: "fall", durationMs: 900 },
  countTo: { preset: "countTo", part: "countTo", durationMs: 1200 },
  tick: { preset: "tick", part: "tick", durationMs: 1600 },
  skip: { preset: "skip", part: "skip", durationMs: 600 },
  moveTo: { preset: "moveTo", part: null, durationMs: 900 },
  send: { preset: "send", part: "send", durationMs: 450 },
  unread: { preset: "unread", part: "unread", durationMs: 500 },
  reply: { preset: "reply", part: "reply", durationMs: 450 },
  typing: { preset: "typing", part: "typing", durationMs: 1200 },
  offline: { preset: "offline", part: "offline", durationMs: 500 },
  check: { preset: "check", part: "check", durationMs: 400 },
  fill: { preset: "fill", part: "fill", durationMs: 500 },
  empty: { preset: "empty", part: "empty", durationMs: 800 },
  highlight: { preset: "pulse", part: null, durationMs: 600 },
  shake: { preset: "shake", part: null, durationMs: 500 },
  stamp: { preset: "stampOn", part: "stampOn", durationMs: 350 },
  mood: { preset: "mood", part: "mood", durationMs: 450 },
};

/** Kejadian yang boleh terjadi 2× pada benda yang sama; kemunculan kedua memakai bagian `<part>2` (mis. kecewa → senang). */
export const REPEATABLE_PARTS: readonly string[] = ["mood"];

/** Benda yang bisa menjadi "pelaku" perpindahan pada formasi journey. */
export const TRAVELER_KINDS: readonly PropKind[] = ["buyer", "cart", "message", "coins"];

/** Lebar tetap (px) untuk benda berbentuk ikon; benda lain memakai widthPct dari formasi. */
export const PROP_FIXED_WIDTH: Partial<Record<PropKind, number>> = {
  buyer: 220, cart: 260, clock: 300, discount: 320, calendar: 300, coins: 260, icon: 300, phone: 380,
};

export type PropSizeInput = { kind: PropKind; text?: string; label?: string; rows?: unknown[]; messages?: unknown[]; values?: Record<string, string>; actions?: Array<{ preset: string; target?: string }> };

/** Tinggi kotak benda (px) — satu-satunya sumber; resolver dan buildScene memakai ini. */
export function propHeight(p: PropSizeInput): number {
  const has = (part: string) => (p.actions ?? []).some((a) => a.target === part);
  switch (p.kind) {
    // + baris harga lama tercoret (values.was) setelah replace
    case "price": return (p.label ? 270 : 210) + (p.values?.was ? 70 : 0);
    case "product": return 300;
    case "cart": return 260;
    case "checkout": return 124;
    case "receipt": return 120 + Math.max(1, (p.rows ?? []).length) * 62 + 100;
    case "fee": return 124;
    case "discount": return 220;
    case "chat": {
      const n = Math.max(1, (p.messages ?? []).length) + (has("reply") || has("typing") ? 1 : 0);
      return 104 + n * 128 + (has("unread") ? 52 : 0) + 36;
    }
    case "message": return has("unread") ? 200 : 150;
    case "notification": return 160;
    case "admin": return 260;
    case "clock": return p.label || has("tick") ? 370 : 300;
    case "timer": return 230;
    case "calendar": return 300;
    case "buyer": return p.label ? 280 : 220;
    case "store": return 330;
    case "crowd": return p.label ? 290 : 230;
    case "wallet": return 250;
    case "coins": return p.label ? 310 : 260;
    case "trend": return 340;
    case "ad": return 270;
    case "bars": return 110 + Math.max(2, (p.rows ?? []).length) * 96;
    case "number": return (p.label ? 250 : 190) + (p.values?.was ? 70 : 0);
    case "icon": return p.label ? 370 : 300;
    case "stamp": return 210;
    case "arrow": return p.label ? 210 : 150;
    case "label": return 150;
    case "phone": return 640;
  }
}

/* ───────────── angka tampilan (harga, durasi) ───────────── */

const NUM_RE = /\d+(?:[.,]\d+)*/;

/** Angka pertama di teks tampilan: "Rp50.000" → 50000, "Rp90 ribu" → 90, "15 menit" → 15. */
export function displayNumber(text: string | undefined): number | null {
  const m = text ? NUM_RE.exec(text) : null;
  if (!m) return null;
  let s = m[0];
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  else s = s.replace(",", ".");
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

/** Ganti angka pertama di `text` dengan `value`, mempertahankan format ribuan bertitik bila aslinya bertitik. */
export function withDisplayNumber(text: string, value: number): string {
  return text.replace(NUM_RE, (m) => {
    const v = Math.round(value);
    return /\./.test(m) && /^\d{1,3}(\.\d{3})+$/.test(m) ? v.toLocaleString("id-ID").replace(/,/g, ".") : String(v);
  });
}

/** Kata waktu di VO (syarat kejadian `tick`). */
export const TIME_WORD_RE = /\b(detik|menit|jam|hari|minggu|bulan|tahun|semalam|seharian|lama)\b/i;
/** Kata perubahan nilai di VO (syarat `rise`/`fall`). */
export const CHANGE_WORD_RE = /\b(naik|turun|jadi|menjadi|mahal|murah|tambah|bertambah|berkurang|lebih|melonjak|anjlok|membengkak|habis|terkuras|ludes|hemat)\b/i;
