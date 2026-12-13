import type { SkitBeat } from "../types";

// Dihasilkan agent penulis skit (pola 15, benang "sertifikat"); bidikan: agent sutradara.
// Bos terus-menerus menolak hitung-hitungan soal lembur dan sertifikat demi 'keluarga', tapi begitu ada untung dari sertifikat itu, dia langsung menghitung bagiannya sampai detail.
export const skit_keluarga: SkitBeat[] = [
  {
    "seconds": 2.9425925925925926,
    "shot": "bos",
    "expression": "bangga",
    "text": "Malam ini kita kejar sertifikat karyawan teladan.",
    "camera": "dua",
    "listenerExpression": "mengantuk"
  },
  {
    "seconds": 1.4611111111111108,
    "shot": "panda",
    "expression": "mengantuk",
    "text": "Lemburnya dibayar, Pak?"
  },
  {
    "seconds": 2.572222222222222,
    "shot": "bos",
    "expression": "santai",
    "text": "Lembur sedikit ya, kita kan keluarga."
  },
  {
    "seconds": 2.572222222222222,
    "shot": "panda",
    "expression": "datar",
    "text": "Ini sudah jam sebelas malam, Pak."
  },
  {
    "seconds": 2.2018518518518517,
    "shot": "bos",
    "expression": "tersinggung",
    "text": "Masa sama keluarga hitung-hitungan jam."
  },
  {
    "seconds": 1.8314814814814815,
    "shot": "panda",
    "expression": "mengantuk",
    "text": "Sertifikatnya buat apa, Pak?"
  },
  {
    "seconds": 2.572222222222222,
    "shot": "bos",
    "expression": "percayaDiri",
    "text": "Dipajang di depan toko, biar rame.",
    "move": "dorong"
  },
  {
    "seconds": 2.9425925925925926,
    "shot": "panda",
    "expression": "datar",
    "text": "Nama saya nggak ada di sertifikatnya, Pak."
  },
  {
    "seconds": 2.9425925925925926,
    "shot": "bos",
    "expression": "bangga",
    "text": "Nama Bapak lebih pas, kan pemilik usaha."
  },
  {
    "seconds": 2.572222222222222,
    "shot": "panda",
    "expression": "mengantuk",
    "text": "Terus sertifikat ini punya siapa, Pak?"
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
    "text": "Punya saya tujuh puluh, kamu tiga puluh persen.",
    "move": "snap"
  },
  {
    "seconds": 1.2,
    "shot": "panda",
    "expression": "siap",
    "text": "...Siap, Pak.",
    "speechDelay": 0.9,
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
