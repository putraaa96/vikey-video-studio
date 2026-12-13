import type { SkitBeat } from "../types";

// Skit #1 "Budget Keluarga" — pola 3 (budget kecil, mimpi besar) → 15 ("kita
// kan keluarga") → 18 (gagal = salah bawahan). Lihat docs/skit-studio-bank-pola.md.
// Angka ditulis sebagai kata agar terbaca benar oleh TTS.
export const budgetKeluarga: SkitBeat[] = [
  { seconds: 3, shot: "bos", expression: "bangga", text: "Ini budget iklan, lima puluh ribu rupiah.", prop: "uang" },
  { seconds: 2, shot: "panda", expression: "mengantuk", text: "Untuk berapa lama, Pak?" },
  { seconds: 3, shot: "bos", expression: "percayaDiri", text: "Sebulan. Targetnya seribu pembeli." },
  { seconds: 2.2, shot: "panda", expression: "siap", text: "...Siap, Pak.", speechDelay: 0.9 },
  { seconds: 2, shot: "jam", time: "22.47", chat: "Maaf ganggu, cuma sebentar..." },
  { seconds: 3.5, shot: "bos", expression: "santai", setting: "rumah", text: "Lembur sedikit ya. Kita kan keluarga." },
  { seconds: 2, shot: "panda", expression: "datar", text: "Lemburnya dibayar, Pak?" },
  { seconds: 3, shot: "bos", expression: "tersinggung", setting: "rumah", text: "Masa sama keluarga hitung-hitungan." },
  { seconds: 3, shot: "grafik", title: "Sebulan kemudian...", target: "Target: 1.000 pembeli", result: "3 pembeli" },
  { seconds: 2.8, shot: "bos", expression: "kesal", text: "Kok cuma tiga? Kamu nggak serius." },
  { seconds: 2.5, shot: "panda", expression: "datar", text: "Itu persis seperti yang Bapak minta." },
  { seconds: 3.2, shot: "bos", expression: "menyalahkan", text: "Kenapa nggak diingatkan kalau ide saya jelek?" },
  { seconds: 2.5, shot: "panda", expression: "tertidur" },
];
