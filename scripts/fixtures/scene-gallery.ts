/**
 * Galeri T5 (pack P5 Iklan & uang + P6 Umum): 7 adegan yang bersama-sama memakai 11 benda baru.
 * Dipakai preview-scene.ts --set=gallery (render) dan test-scene.ts (resolver + lint).
 */
export const SCENE_GALLERY = [
  {
    name: "g1-iklan-boncos",
    vo: "Saldo iklan Rp500 ribu habis, tapi grafik penjualan malah turun.",
    stillWords: ["habis", "turun"],
    choice: { pattern: "scene", slots: {
      heading: { text: "Iklan boncos", accent: ["boncos"] }, formation: "stack",
      objects: [{ id: "saldo", kind: "wallet", text: "Rp500 ribu", label: "Saldo iklan" }, { id: "jual", kind: "trend", label: "Penjualan" }],
      events: [{ word: "Saldo", do: "appear", target: "saldo" }, { word: "habis", do: "empty", target: "saldo" }, { word: "grafik", do: "appear", target: "jual" }, { word: "turun", do: "fall", target: "jual" }],
    } },
  },
  {
    name: "g2-omzet-naik",
    vo: "Setelah pakai balasan otomatis, omzet naik dari Rp2 juta jadi Rp5 juta.",
    stillWords: ["otomatis", "Rp2", "Rp5"],
    choice: { pattern: "scene", slots: {
      heading: { text: "Omzet melonjak", accent: ["melonjak"] }, formation: "swap",
      objects: [{ id: "lama", kind: "number", text: "Rp2 juta", label: "Omzet" }, { id: "baru", kind: "number", text: "Rp5 juta", label: "Omzet", tone: "good" }, { id: "robot", kind: "icon", icon: "robot", label: "Balasan otomatis" }],
      events: [{ word: "otomatis", do: "appear", target: "robot" }, { word: "Rp2", do: "appear", target: "lama" }, { word: "Rp5", do: "replace", target: "lama", with: "baru" }, { word: "Rp5", do: "rise", target: "baru" }, { word: "naik", do: "check", target: "robot" }],
    } },
  },
  {
    name: "g3-budget-lari",
    vo: "Budget iklan kamu lari ke kompetitor yang iklannya lebih rapi.",
    stillWords: ["Budget", "lari", "rapi"],
    choice: { pattern: "scene", slots: {
      formation: "journey",
      objects: [{ id: "kita", kind: "store", text: "Toko kamu" }, { id: "lawan", kind: "store", text: "Kompetitor", tone: "good" }, { id: "uang", kind: "coins", label: "Budget iklan" }],
      events: [{ word: "Budget", do: "appear", target: "uang" }, { word: "lari", do: "moveTo", target: "uang", with: "lawan" }, { word: "rapi", do: "stamp", target: "lawan", value: "Lebih rapi" }],
    } },
  },
  {
    name: "g4-klik-iklan",
    vo: "Iklan A dapat 120 klik, iklan B cuma 30 klik.",
    stillWords: ["120", "30"],
    choice: { pattern: "scene", slots: {
      heading: { text: "Klik iklan A vs B", accent: ["Klik"] }, formation: "single",
      objects: [{ id: "klik", kind: "bars", rows: [{ label: "Iklan A", value: "120" }, { label: "Iklan B", value: "30" }] }],
      events: [{ word: "Iklan", do: "fill", target: "klik" }],
    } },
  },
  {
    name: "g5-notif-pesanan",
    vo: "Begitu iklan jalan, notifikasi pesanan langsung masuk ke HP kamu.",
    stillWords: ["iklan", "notifikasi", "HP"],
    choice: { pattern: "scene", slots: {
      formation: "focus",
      objects: [{ id: "hp", kind: "phone", text: "Toko kamu" }, { id: "iklan", kind: "ad", label: "Iklan jalan" }],
      events: [{ word: "iklan", do: "appear", target: "iklan" }, { word: "notifikasi", do: "send", target: "hp", value: "Pesanan baru masuk" }, { word: "masuk", do: "check", target: "hp" }],
    } },
  },
  {
    name: "g6-konten-konsisten",
    vo: "Konten yang konsisten bikin follower naik dua kali lipat.",
    stillWords: ["konsisten", "naik", "lipat"],
    choice: { pattern: "scene", slots: {
      formation: "stack",
      objects: [{ id: "konten", kind: "label", text: "Konten konsisten" }, { id: "panah", kind: "arrow", label: "2x lipat" }, { id: "hasil", kind: "stamp", text: "Follower naik" }],
      events: [{ word: "Konten", do: "appear", target: "konten" }, { word: "bikin", do: "appear", target: "panah" }, { word: "follower", do: "appear", target: "hasil" }],
    } },
  },
  {
    name: "g7-biaya-iklan-turun",
    vo: "Biaya iklan Rp100 ribu per hari, setelah dioptimasi jadi Rp40 ribu.",
    stillWords: ["Rp100", "dioptimasi", "Rp40"],
    choice: { pattern: "scene", slots: {
      heading: { text: "Biaya iklan turun", accent: ["turun"] }, formation: "swap",
      objects: [{ id: "lama", kind: "ad", text: "Rp100 ribu", label: "Biaya per hari" }, { id: "baru", kind: "ad", text: "Rp40 ribu", label: "Setelah optimasi", tone: "good" }],
      events: [{ word: "Rp100", do: "appear", target: "lama" }, { word: "dioptimasi", do: "strike", target: "lama" }, { word: "Rp40", do: "replace", target: "lama", with: "baru" }, { word: "Rp40", do: "fall", target: "baru" }],
    } },
  },
] as const;
