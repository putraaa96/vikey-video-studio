import type { SkitDirection } from "./director.js";
import type { SkitScript } from "./schema.js";

/**
 * Skit acuan "Budget" (pola 3): naskah yang lolos semua aturan
 * (docs/skit-studio-aturan-naskah.md §4) + arahan bidikan yang disetujui
 * pemilik (remotion/src/skit/scripts/budget.ts). Dipakai sebagai contoh di
 * prompt sutradara dan sebagai fixture tes.
 */
export const BUDGET_SCRIPT: SkitScript = {
  pattern: 3,
  game: "Masalah apa pun bisa diselesaikan tanpa keluar uang saya.",
  thread: "lima puluh ribu",
  punchTechnique: "ujung-logika",
  punchlineLink: "Bos menagih kembalian dari lima puluh ribu yang sama.",
  lines: [
    { speaker: "bos", role: "hook", text: "Target bulan ini: seribu pembeli." },
    { speaker: "panda", role: "tanya", text: "Siap, Pak. Budget iklannya?" },
    { speaker: "bos", role: "eskalasi", text: "Lima puluh ribu." },
    { speaker: "panda", role: "keberatan", text: "...Sehari, Pak?" },
    { speaker: "bos", role: "eskalasi", text: "Sebulan." },
    { speaker: "panda", role: "keberatan", text: "Pak, itu sehari cuma seribu enam ratus." },
    { speaker: "bos", role: "solusi", text: "Makanya kontennya harus viral. Biar nggak usah bayar." },
    { speaker: "panda", role: "keberatan", text: "Biar viral biasanya pakai artis, Pak." },
    { speaker: "bos", role: "solusi", text: "Ya udah, pakai artis." },
    { speaker: "panda", role: "tanya", text: "Bayarnya, Pak?" },
    { speaker: "bos", role: "eskalasi", text: "Dari lima puluh ribu itu." },
    { speaker: "panda", role: "jeda", text: "" },
    { speaker: "bos", role: "punchline", text: "Sama kembaliannya jangan lupa ya." },
    { speaker: "panda", role: "tag", text: "...Siap, Pak." },
  ],
};

/**
 * Teladan prompt skit.v4 (mesin "klaim → tanya polos → pengakuan lebih
 * parah", docs/skit-studio-teknik-lelucon.md). ARTIS = versi Budget yang
 * dinilai lucu oleh pemilik; FOTOGRAFER & RAPAT = disetujui pemilik
 * ("much better"). Tes memastikan ketiganya lolos lint.
 */
export const ARTIS_SCRIPT: SkitScript = {
  pattern: 3,
  game: "Masalah apa pun bisa diselesaikan tanpa keluar uang saya.",
  thread: "lima puluh ribu",
  punchTechnique: "callback",
  punchlineLink: "Setelah budget lima puluh ribu sebulan dan 'artis' kenalan ponakan, Bos masih menagih kembaliannya.",
  lines: [
    { speaker: "bos", role: "hook", text: "Target bulan ini: seribu pembeli." },
    { speaker: "panda", role: "tanya", text: "Siap, Pak. Budget iklannya?" },
    { speaker: "bos", role: "eskalasi", text: "Lima puluh ribu." },
    { speaker: "panda", role: "tanya", text: "...Sehari, Pak?" },
    { speaker: "bos", role: "eskalasi", text: "Sebulan." },
    { speaker: "bos", role: "solusi", text: "Oh iya, sekalian endorse artis ya. Biar cepat viral." },
    { speaker: "panda", role: "tanya", text: "Artis yang mana, Pak?" },
    { speaker: "bos", role: "eskalasi", text: "Yang followers-nya sejuta. Ponakan saya kenal." },
    { speaker: "panda", role: "tanya", text: "...Ponakan Bapak artis, Pak?" },
    { speaker: "bos", role: "eskalasi", text: "Bukan. Dia pernah foto bareng." },
    { speaker: "panda", role: "jeda", text: "" },
    { speaker: "bos", role: "punchline", text: "Sama kembaliannya jangan lupa ya." },
    { speaker: "panda", role: "tag", text: "...Siap, Pak." },
  ],
};

export const FOTOGRAFER_SCRIPT: SkitScript = {
  pattern: 0,
  game: "Profesional itu asal bukan saya yang bayar.",
  thread: "fotografer",
  punchTechnique: "pengakuan",
  punchlineLink: "'Fotografer profesional' ternyata anak Bos yang dibayar dari budget konten, dan pekerjaannya tetap jatuh ke Panda.",
  lines: [
    { speaker: "bos", role: "hook", text: "Mulai bulan ini konten kita harus profesional." },
    { speaker: "panda", role: "tanya", text: "Siap, Pak. Sewa fotografer?" },
    { speaker: "bos", role: "eskalasi", text: "Nggak usah. Udah ada." },
    { speaker: "panda", role: "tanya", text: "...Siapa, Pak?" },
    { speaker: "bos", role: "eskalasi", text: "Anak saya. HP-nya baru." },
    { speaker: "panda", role: "tanya", text: "Dibayar, Pak?" },
    { speaker: "bos", role: "eskalasi", text: "Dibayar. Pakai budget konten." },
    { speaker: "panda", role: "tanya", text: "...Budget konten kita berapa, Pak?" },
    { speaker: "bos", role: "eskalasi", text: "Ya itu. Pas buat uang jajannya." },
    { speaker: "panda", role: "jeda", text: "" },
    { speaker: "bos", role: "punchline", text: "Editnya kamu ya. Dia harus sekolah." },
    { speaker: "panda", role: "tag", text: "...Siap, Pak." },
  ],
};

export const RAPAT_SCRIPT: SkitScript = {
  pattern: 0,
  game: "Waktu saya mahal, waktu kalian fleksibel.",
  thread: "rapat",
  punchTechnique: "pengakuan",
  punchlineLink: "Rapat 'pagi' ternyata pesan suara Bos malam sebelumnya, dan karyawan masih wajib membalas.",
  lines: [
    { speaker: "bos", role: "hook", text: "Mulai besok kita rapat tiap pagi." },
    { speaker: "panda", role: "tanya", text: "Siap, Pak. Jam berapa?" },
    { speaker: "bos", role: "eskalasi", text: "Jam tujuh. Biar semangat." },
    { speaker: "panda", role: "keberatan", text: "...Kantor buka jam sembilan, Pak." },
    { speaker: "bos", role: "solusi", text: "Makanya rapatnya di grup chat." },
    { speaker: "panda", role: "tanya", text: "Bapak ikut, Pak?" },
    { speaker: "bos", role: "eskalasi", text: "Ikut. Saya kirim pesan suara." },
    { speaker: "panda", role: "tanya", text: "...Jam tujuh, Pak?" },
    { speaker: "bos", role: "eskalasi", text: "Bukan. Malam sebelumnya. Biar kalian siap." },
    { speaker: "panda", role: "jeda", text: "" },
    { speaker: "bos", role: "punchline", text: "Sama dibalas ya. Jangan cuma dibaca." },
    { speaker: "panda", role: "tag", text: "...Siap, Pak." },
  ],
};

export const BUDGET_DIRECTION: SkitDirection = {
  setting: "kantor",
  shots: [
    { line: 1, expression: "bangga", camera: "dua", move: "none", listener: "mengantuk", prop: "none", sfx: "none" },
    { line: 2, expression: "siap", camera: "dua", move: "none", listener: "bangga", prop: "none", sfx: "none" },
    { line: 3, expression: "percayaDiri", camera: "dekat", move: "none", listener: "none", prop: "uang", sfx: "none" },
    { line: 4, expression: "mengantuk", camera: "dekat", move: "none", listener: "none", prop: "none", sfx: "none" },
    { line: 5, expression: "santai", camera: "dekat", move: "none", listener: "none", prop: "none", sfx: "none" },
    { line: 6, expression: "datar", camera: "dekat", move: "none", listener: "none", prop: "none", sfx: "none" },
    { line: 7, expression: "percayaDiri", camera: "dekat", move: "dorong", listener: "none", prop: "none", sfx: "none" },
    { line: 8, expression: "datar", camera: "dekat", move: "none", listener: "none", prop: "none", sfx: "none" },
    { line: 9, expression: "santai", camera: "dekat", move: "none", listener: "none", prop: "none", sfx: "none" },
    { line: 10, expression: "mengantuk", camera: "dekat", move: "none", listener: "none", prop: "none", sfx: "none" },
    { line: 11, expression: "bangga", camera: "dekat", move: "none", listener: "none", prop: "none", sfx: "none" },
    { line: 12, expression: "datar", camera: "wajah", move: "none", listener: "none", prop: "none", sfx: "none" },
    { line: 13, expression: "percayaDiri", camera: "dekat", move: "snap", listener: "none", prop: "none", sfx: "none" },
    { line: 14, expression: "siap", camera: "dua", move: "none", listener: "bangga", prop: "uang", sfx: "none" },
  ],
};
