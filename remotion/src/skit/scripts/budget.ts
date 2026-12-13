import type { SkitBeat } from "../types";

// Skit #2 "Budget" — pola 3 (budget kecil, mimpi besar). Contoh acuan di
// docs/skit-studio-aturan-naskah.md: satu benang ("lima puluh ribu") muncul di
// awal, tengah, dan punchline; tiap baris Bos menjawab keberatan Panda.
// Bidikan (disetujui pemilik): buka "dua" → bergantian "dekat" → reaksi
// "wajah" Panda → punchline "snap" ke wajah Bos → tag mundur ke "dua".
// `seconds` hanya dipakai bila render tanpa suara (durasi ikut audio).
export const budget: SkitBeat[] = [
  { seconds: 2, shot: "bos", camera: "dua", expression: "bangga", listenerExpression: "mengantuk", text: "Target bulan ini: seribu pembeli." },
  { seconds: 2, shot: "panda", camera: "dua", expression: "siap", listenerExpression: "bangga", text: "Siap, Pak. Budget iklannya?" },
  { seconds: 2, shot: "bos", expression: "percayaDiri", text: "Lima puluh ribu.", prop: "uang" },
  { seconds: 2, shot: "panda", expression: "mengantuk", text: "...Sehari, Pak?", speechDelay: 0.8 },
  { seconds: 1.5, shot: "bos", expression: "santai", text: "Sebulan." },
  { seconds: 3, shot: "panda", expression: "datar", text: "Pak, itu sehari cuma seribu enam ratus." },
  { seconds: 3, shot: "bos", expression: "percayaDiri", move: "dorong", text: "Makanya kontennya harus viral. Biar nggak usah bayar." },
  { seconds: 2, shot: "panda", expression: "datar", text: "Biar viral biasanya pakai artis, Pak." },
  { seconds: 1.5, shot: "bos", expression: "santai", text: "Ya udah, pakai artis." },
  { seconds: 1.5, shot: "panda", expression: "mengantuk", text: "Bayarnya, Pak?" },
  { seconds: 2, shot: "bos", expression: "bangga", text: "Dari lima puluh ribu itu." },
  { seconds: 1.2, shot: "panda", camera: "wajah", expression: "datar" },
  { seconds: 2.5, shot: "bos", move: "snap", expression: "percayaDiri", text: "Sama kembaliannya jangan lupa ya." },
  {
    seconds: 3,
    shot: "panda",
    camera: "dua",
    expression: "siap",
    listenerExpression: "bangga",
    text: "...Siap, Pak.",
    speechDelay: 0.9,
    prop: "uang",
    sfx: [{ name: "trombone", at: 0.2 }],
  },
];
