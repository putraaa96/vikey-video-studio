/**
 * Kasus acuan pola `scene` (revisi pengguna 2026-10-14). Dipakai preview-scene.ts (render)
 * dan test-scene.ts (resolver + lint), sehingga yang ditonton = yang diuji.
 */
export const SCENE_CASES = [
  {
    name: "kasus1-harga-naik",
    vo: "Harga produknya Rp50 ribu, tapi pas checkout jadi Rp90 ribu.",
    stillWords: ["Rp50", "checkout", "Rp90"],
    choice: {
      pattern: "scene",
      slots: {
        heading: { text: "Harga mendadak naik", accent: ["naik"] },
        formation: "swap",
        objects: [
          { id: "lama", kind: "price", text: "Rp50 ribu", label: "Harga produk" },
          { id: "baru", kind: "price", text: "Rp90 ribu", label: "Saat checkout" },
          { id: "bayar", kind: "checkout", text: "Checkout" },
        ],
        events: [
          { word: "Rp50", do: "appear", target: "lama" },
          { word: "checkout", do: "appear", target: "bayar" },
          { word: "checkout", do: "strike", target: "lama" },
          { word: "Rp90", do: "replace", target: "lama", with: "baru" },
          { word: "Rp90", do: "rise", target: "baru" },
          { word: "jadi", do: "highlight", target: "bayar" },
        ],
      },
    },
  },
  {
    name: "kasus2-pindah-toko",
    vo: "Nunggu 15 menit tanpa balasan, pembeli langsung checkout di toko sebelah.",
    stillWords: ["15", "tanpa", "pembeli", "langsung", "sebelah"],
    choice: {
      pattern: "scene",
      slots: {
        formation: "journey",
        objects: [
          { id: "chat", kind: "chat", text: "Admin Toko", messages: [{ side: "out", text: "Kak, masih ada?" }] },
          { id: "kita", kind: "store", text: "Toko kamu" },
          { id: "sebelah", kind: "store", text: "Toko sebelah", tone: "good" },
          { id: "pembeli", kind: "buyer", label: "Pembeli" },
        ],
        events: [
          { word: "15 menit", do: "tick", target: "chat", value: "15 menit" },
          { word: "tanpa balasan", do: "unread", target: "chat", value: "belum dibalas" },
          { word: "pembeli", do: "mood", target: "pembeli", value: "kecewa" },
          { word: "langsung", do: "moveTo", target: "pembeli", with: "sebelah" },
          { word: "checkout", do: "mood", target: "pembeli", value: "senang" },
          { word: "sebelah", do: "stamp", target: "sebelah", value: "Checkout" },
        ],
      },
    },
  },
  // T4 live (Gemini Flash, 2026-10-14): rakitan AI sendiri, disimpan sebagai regresi tampilan
  {
    name: "live-balas-telat",
    vo: "Pembeli tanya stok jam delapan malam, admin baru bales besok siang.",
    stillWords: ["delapan", "admin", "siang"],
    choice: {
      pattern: "scene",
      slots: {
        heading: { text: "Balasan chat terlambat", accent: ["terlambat"] },
        formation: "focus",
        objects: [
          { id: "chat", kind: "chat", text: "Admin", messages: [{ side: "out", text: "Stok ready kak?" }] },
          { id: "jam", kind: "clock", label: "Delapan malam" },
        ],
        events: [
          { word: "tanya", do: "appear", target: "chat" },
          { word: "delapan", do: "appear", target: "jam" },
          { word: "admin", do: "unread", target: "chat" },
          { word: "besok", do: "tick", target: "jam" },
          { word: "siang", do: "reply", target: "chat", value: "Ready kak" },
        ],
      },
    },
  },
  {
    name: "live-diskon-turun",
    vo: "Diskon lima puluh persen bikin harga Rp200 ribu turun jadi Rp100 ribu.",
    stillWords: ["Rp200", "turun", "Rp100"],
    choice: {
      pattern: "scene",
      slots: {
        heading: { text: "Harga terpotong diskon", accent: ["diskon"] },
        formation: "swap",
        objects: [
          { id: "lama", kind: "price", text: "Rp200 ribu", label: "Harga awal" },
          { id: "baru", kind: "price", text: "Rp100 ribu", label: "Setelah diskon", tone: "good" },
          { id: "diskon", kind: "discount", text: "50%" },
        ],
        events: [
          { word: "Diskon", do: "appear", target: "diskon" },
          { word: "Rp200", do: "appear", target: "lama" },
          { word: "turun", do: "strike", target: "lama" },
          { word: "jadi", do: "replace", target: "lama", with: "baru" },
          { word: "Rp100", do: "fall", target: "baru" },
        ],
      },
    },
  },
  {
    name: "live-keranjang-checkout",
    vo: "Keranjang yang tadinya ditinggal, sekarang langsung checkout.",
    stillWords: ["ditinggal", "checkout"],
    choice: {
      pattern: "scene",
      slots: {
        heading: { text: "Dari Ditinggal Jadi Checkout", accent: ["Checkout"] },
        formation: "swap",
        objects: [
          { id: "batal", kind: "cart", text: "Ditinggalkan", label: "Status Keranjang", tone: "bad" },
          { id: "selesai", kind: "checkout", text: "Checkout Berhasil", label: "Pesanan Masuk", tone: "good" },
        ],
        events: [
          { word: "Keranjang", do: "appear", target: "batal" },
          { word: "ditinggal", do: "shake", target: "batal" },
          { word: "sekarang", do: "replace", target: "batal", with: "selesai" },
          { word: "checkout", do: "check", target: "selesai" },
        ],
      },
    },
  },
] as const;
