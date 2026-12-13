import type { SkitBeat } from "../types";

// Dihasilkan agent penulis skit (pola 20, benang "sejuta views"); bidikan: agent sutradara.
// Bos menolak membayar artis dengan uang, tapi di punchline ia tetap menghitung untung dengan memotong hasil endorse dari gaji Panda sendiri, membuktikan ia hanya menghindari keluar uang miliknya, bukan menolak konsep bayar-membayar.
export const skit_toko_sebelah: SkitBeat[] = [
  {
    "seconds": 3.312962962962963,
    "shot": "bos",
    "expression": "bangga",
    "text": "Toko sebelah sejuta views. Bikin yang sama, sekarang.",
    "camera": "dua",
    "listenerExpression": "mengantuk"
  },
  {
    "seconds": 1.8314814814814815,
    "shot": "panda",
    "expression": "datar",
    "text": "Itu pakai artis, Pak."
  },
  {
    "seconds": 2.9425925925925926,
    "shot": "bos",
    "expression": "santai",
    "text": "Kita pakai kamu aja. Kamu lucu kok."
  },
  {
    "seconds": 2.2018518518518517,
    "shot": "panda",
    "expression": "mengantuk",
    "text": "Saya nggak punya pengikut, Pak."
  },
  {
    "seconds": 3.312962962962963,
    "shot": "bos",
    "expression": "percayaDiri",
    "text": "Makanya nanti kalau sudah sejuta views, baru punya.",
    "move": "dorong"
  },
  {
    "seconds": 2.2018518518518517,
    "shot": "panda",
    "expression": "datar",
    "text": "Toko sebelah bayar artisnya, Pak."
  },
  {
    "seconds": 3.312962962962963,
    "shot": "bos",
    "expression": "santai",
    "text": "Ya kita juga bayar. Pakai jam lembur kamu."
  },
  {
    "seconds": 1.4611111111111108,
    "shot": "panda",
    "expression": "melek",
    "text": "Lemburnya dibayar, Pak?"
  },
  {
    "seconds": 2.9425925925925926,
    "shot": "bos",
    "expression": "bangga",
    "text": "Dibayar pengalaman. Lebih mahal dari uang itu.",
    "prop": "uang"
  },
  {
    "seconds": 3.683333333333333,
    "shot": "panda",
    "expression": "datar",
    "text": "Toko sebelah dari sejuta views itu dapat endorse, Pak."
  },
  {
    "seconds": 1.2,
    "shot": "panda",
    "expression": "datar",
    "camera": "wajah"
  },
  {
    "seconds": 3.312962962962963,
    "shot": "bos",
    "expression": "percayaDiri",
    "text": "Nah itu, potong tiga puluh persen buat perusahaan.",
    "move": "snap"
  },
  {
    "seconds": 1.2,
    "shot": "panda",
    "expression": "siap",
    "text": "...Siap, Pak.",
    "speechDelay": 0.9,
    "camera": "dua",
    "listenerExpression": "bangga",
    "sfx": [
      {
        "name": "trombone",
        "at": 0.2
      }
    ]
  }
];
