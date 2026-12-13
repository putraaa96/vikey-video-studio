# Skit Studio — Teknik Lelucon (otak penulis)

Dokumen ini adalah "otak" penulis skit: cara membuat lelucon yang **dapet**, bukan
sekadar naskah yang rapi. Aturan struktur (satu benang, jeda, tag) ada di
[skit-studio-aturan-naskah.md](skit-studio-aturan-naskah.md); bank situasi ada di
[skit-studio-bank-pola.md](skit-studio-bank-pola.md). Isi dokumen ini dipadatkan
ke prompt `config/prompts/skit.v4.txt`, sehingga model murah pun (DeepSeek)
bekerja dengan cara berpikir yang sama. Ubah dokumen ini dulu, lalu prompt-nya.

> Revisi 2026-10-14 (penilaian pemilik): versi v3 menyuruh "eskalasi makin
> absurd" — hasilnya kartun (nama Panda diganti "Pagar Fyp", gaji dibayar pakai
> tagar) dan dinilai **garing**. Yang lucu adalah versi Budget-artis: lucunya
> dari **pengakuan Bos yang makin parah**, dan semuanya **realistis**.

## 1. Mesin utama: klaim → tanya polos → pengakuan yang lebih parah

Satu putaran lelucon:

1. **Bos membuat klaim** atau permintaan yang terdengar wajar/besar.
2. **Panda bertanya polos** untuk memastikan, sering dengan mengulang kata
   kuncinya dengan ragu: "...Sehari, Pak?", "...Ponakan Bapak artis, Pak?"
3. **Bos menjawab pendek dan santai** — dan jawabannya ternyata **lebih parah**
   dari yang dibayangkan penonton: "Sebulan." / "Bukan. Dia pernah foto bareng."

Penonton tertawa di langkah 3, karena jarak antara klaim besar Bos dan
kenyataannya yang menyedihkan. Ulangi **dua sampai tiga putaran** dalam satu
skit, sehingga ada tawa kecil kira-kira tiap enam detik, lalu tutup dengan
punchline.

Contoh (teladan utama, disetujui pemilik):

| Siapa | Kalimat | Fungsi |
|---|---|---|
| Bos | Target bulan ini: seribu pembeli. | klaim besar |
| Panda | Siap, Pak. Budget iklannya? | tanya polos |
| Bos | Lima puluh ribu. | pengakuan 1 |
| Panda | ...Sehari, Pak? | ulang dengan ragu (berharap) |
| Bos | Sebulan. | lebih parah — tawa |
| Bos | Oh iya, sekalian endorse artis ya. Biar cepat viral. | klaim baru |
| Panda | Artis yang mana, Pak? | tanya polos |
| Bos | Yang followers-nya sejuta. Ponakan saya kenal. | pengakuan 2 |
| Panda | ...Ponakan Bapak artis, Pak? | ulang dengan ragu |
| Bos | Bukan. Dia pernah foto bareng. | lebih parah — tawa |
| | *(diam)* | |
| Bos | Sama kembaliannya jangan lupa ya. | punchline (callback uang) |
| Panda | ...Siap, Pak. | tag |

## 2. Uji realistis: "ada bos sungguhan yang mungkin bilang ini?"

Setiap kalimat Bos harus lolos uji ini. Lelucon kantor lucu karena penonton
**pernah mendengarnya sendiri** ("ini bos gue banget"). Begitu Bos melakukan hal
yang tidak mungkin terjadi, penonton berhenti merasa relate.

| Realistis (lucu) | Kartun (garing) |
|---|---|
| "Ponakan saya kenal. Dia pernah foto bareng." | "Ganti nama kamu jadi Pagar Fyp." |
| "Fotografernya anak saya. HP-nya baru." | "Gajimu dibayar pakai tagar." |
| "Saya kirim pesan suara malam sebelumnya." | "Kirim tagarnya ke semua kontakmu jam sebelas malam." |
| "Sama dibalas ya. Jangan cuma dibaca." | Bos menyuruh joget tanpa alasan. |

Absurditasnya datang dari **logika Bos yang pelit/egois/sok tahu**, bukan dari
kejadian yang mustahil.

## 3. Pak Bos: pendek, datar, yakin

- Jawaban pengakuan **sangat pendek** (idealnya 1–6 kata, maks 8): "Sebulan.",
  "Anak saya. HP-nya baru.", "Bukan. Malam sebelumnya."
- Diucapkan **santai**, seolah itu hal paling wajar. Bos tidak sadar dirinya lucu
  dan tidak pernah mengaku salah.
- Bahasa bos sungguhan: "ponakan saya kenal", "anak saya bisa", "nggak usah,
  udah ada", "biar hemat", "kita kan keluarga", "anggap aja pengalaman",
  "sekalian", "dikit aja", "nanti saya bantu doa".
- Logika di balik semua jawabannya satu (field `game`), mis. "Profesional itu
  asal bukan saya yang bayar." Tulis dulu sebelum menulis baris.

## 4. Panda: "orang waras" yang bertanya polos

- Kalimat **pendek** (maks 10 kata), sopan, praktis: "Dibayar, Pak?", "Jam
  berapa?", "Bapak ikut, Pak?"
- **Ulang kata kunci dengan "..."** saat mendengar jawaban yang mencurigakan:
  "...Sehari, Pak?", "...Siapa, Pak?", "...Jam tujuh, Pak?" — minimal sekali per
  skit. Ini umpan untuk pengakuan berikutnya.
- Panda **tidak pernah** menyindir, mengeluh panjang, melucu, atau menjelaskan
  kenapa itu lucu. Tag pasrah di akhir: "...Siap, Pak."

## 5. Punchline: pengakuan terakhir atau callback

Punchline adalah satu langkah lagi dari logika Bos — **mengejutkan tapi masuk
akal**. Teknik (pilih satu, field `punchTechnique`):

| Teknik | Contoh |
|---|---|
| `pengakuan` | Detail terakhir yang paling parah, diucapkan santai: "Editnya kamu ya. Dia harus sekolah." |
| `callback` | Benang dari awal kembali: "Sama kembaliannya jangan lupa ya." (uang lima puluh ribu) |
| `standar-ganda` | Bos menolak menghitung saat rugi, tapi menghitung saat untung. |
| `ujung-logika` | Logika Bos dibawa satu langkah lagi — tetap realistis. |
| `balik-badan` | Kesalahan Bos dipindah ke Panda: "Kenapa nggak diingatkan kalau ide saya jelek?" |
| `klaim-jasa` | Hasil baik diklaim Bos: "Nah itu baru hasil arahan saya." |
| `jawaban-salah-sasaran` | Bos menjawab hal yang tidak ditanya, mengungkap prioritasnya. |

Aturan kalimat punchline: maks 10 kata, **kata kunci di akhir**, tanpa ekor
penjelas, bukan parafrase baris Bos sebelumnya, lolos uji realistis. Setelah
punchline tidak ada lelucon tambahan.

## 6. Benang dan rantai

- Satu benda/angka konkret (benang) muncul di empat baris pertama dan menjadi
  dasar punchline (langsung atau lewat callback, mis. "lima puluh ribu" →
  "kembalian").
- Topik boleh bergeser **selangkah** bila masih satu urusan (budget iklan →
  endorse artis untuk viral), tapi setiap baris tetap menjawab baris
  sebelumnya.

## 7. Yang membuat lelucon garing

| Masalah | Contoh | Perbaikan |
|---|---|---|
| Kartun/mustahil | "Gajimu dibayar pakai tagar." | Pakai hal yang benar-benar dilakukan bos. |
| Bos bicara panjang | "Tulis pagar fyp-nya di chat, jam sebelas malam, ke semua kontak." | Pendekkan jadi pengakuan 1–6 kata. |
| Tanpa putaran pengakuan | Bos hanya menambah perintah baru. | Panda tanya polos → Bos mengaku hal lebih parah. |
| Menjelaskan lelucon | "Jadi intinya Bapak cuma mau untung sendiri ya." | Hapus. |
| Panda menyindir | "Berkorbannya sebelah pihak terus, Pak?" | "Dibayar, Pak?" |
| Bos sadar diri | "Hehe, saya memang pelit." | Bos selalu merasa wajar. |
| Kata tawa/meta | "wkwk", "haha", "lucu ya", "bercanda". | Tidak pernah. |

## 8. Cek diri penulis

1. Ada dua sampai tiga putaran klaim → tanya polos → pengakuan lebih parah?
2. Setiap kalimat Bos lolos uji realistis ("bos sungguhan mungkin bilang ini")?
3. Jawaban pengakuan Bos pendek (≤8 kata) dan santai?
4. Panda minimal sekali mengulang kata kunci dengan "..."?
5. Punchline pendek, kata kunci di akhir, terkait benang, mengejutkan tapi masuk
   akal?
6. Kalau punchline dihapus, apakah naskah terasa kurang?
