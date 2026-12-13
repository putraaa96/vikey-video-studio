import type { SkitBeat } from "../types";

// Dihasilkan agent penulis skit (pola 13, benang "pesan suara"); bidikan: agent sutradara.
// Bos menolak balas pesan di jam normal karena 'capek', tapi sanggup rekam pesan suara empat menit dan minta direkap jadi laporan pagi — kerja sebelah pihak, tenaganya dari Panda terus.
export const skit_chat_malam: SkitBeat[] = [
  {
    "seconds": 4.424074074074073,
    "shot": "bos",
    "expression": "santai",
    "text": "Jam dua puluh dua empat puluh tujuh: maaf ganggu, cuma sebentar.",
    "setting": "rumah",
    "camera": "dua",
    "listenerExpression": "mengantuk"
  },
  {
    "seconds": 2.2018518518518517,
    "shot": "panda",
    "expression": "siap",
    "text": "Siap, Pak. Ada yang mendesak?",
    "setting": "rumah"
  },
  {
    "seconds": 2.572222222222222,
    "shot": "bos",
    "expression": "percayaDiri",
    "text": "Dengerin pesan suara ini aja dulu.",
    "setting": "rumah"
  },
  {
    "seconds": 2.2018518518518517,
    "shot": "panda",
    "expression": "melek",
    "text": "Pesan suaranya empat menit, Pak.",
    "setting": "rumah",
    "sfx": [
      {
        "name": "ding",
        "at": 0.1
      }
    ]
  },
  {
    "seconds": 2.9425925925925926,
    "shot": "bos",
    "expression": "percayaDiri",
    "text": "Nggak usah dibales teks, biar hemat kuota.",
    "setting": "rumah",
    "move": "dorong"
  },
  {
    "seconds": 2.572222222222222,
    "shot": "panda",
    "expression": "datar",
    "text": "Tapi saya perlu catat poin-poinnya, Pak.",
    "setting": "rumah"
  },
  {
    "seconds": 2.9425925925925926,
    "shot": "bos",
    "expression": "santai",
    "text": "Ya udah, dengerin dua kali biar hafal.",
    "setting": "rumah"
  },
  {
    "seconds": 1.8314814814814815,
    "shot": "panda",
    "expression": "mengantuk",
    "text": "Direkap jadi laporan, Pak?",
    "setting": "rumah"
  },
  {
    "seconds": 2.2018518518518517,
    "shot": "bos",
    "expression": "bangga",
    "text": "Iya, satu halaman, poin-poin rapi.",
    "setting": "rumah"
  },
  {
    "seconds": 2.9425925925925926,
    "shot": "panda",
    "expression": "datar",
    "text": "Jam segini saya rekap, selesai subuh, Pak.",
    "setting": "rumah"
  },
  {
    "seconds": 1.2,
    "shot": "panda",
    "expression": "datar",
    "setting": "rumah",
    "camera": "wajah"
  },
  {
    "seconds": 4.053703703703703,
    "shot": "bos",
    "expression": "percayaDiri",
    "text": "Besok pagi ya. Pagi banget. Saya juga capek ngomong lama.",
    "setting": "rumah",
    "move": "snap"
  },
  {
    "seconds": 1.2,
    "shot": "panda",
    "expression": "siap",
    "text": "...Siap, Pak.",
    "speechDelay": 0.9,
    "setting": "rumah",
    "camera": "dua",
    "listenerExpression": "percayaDiri",
    "sfx": [
      {
        "name": "trombone",
        "at": 0.2
      }
    ]
  }
];
