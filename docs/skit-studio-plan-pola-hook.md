# Plan — Bank pola 50, papan konteks, hook + POV

Status: SELESAI dikerjakan 2026-10-14 (prompt v5, POV, papan konteks, bank 50 pola). Catatan: aturan lint "benang di dua baris pertama" diganti "hook wajib memuat benang" (hanya naskah v5; teladan Budget lama tetap lolos). Uji model sungguhan dan render video tidak dijalankan. · Tanggal: 2026-10-14
Konteks: lanjutan perbaikan naskah kembar (cache per job + daftar "jangan ulangi").

Urutan kerja yang disarankan: **3 → 2 → 1**. Hook paling besar dampaknya. Papan konteks ikut satu perubahan skema dengan hook. Bank pola cuma menambah data dan perlu kamu saring dulu.

---

## 3. Hook nendang + teks POV

### Masalah (dari naskah nyata di DB)
| Hook sekarang | Kenapa lemah |
|---|---|
| "Konten kita harus viral minggu ini." | Klaim biasa, anehnya baru muncul di baris 3 ("Nol. Kita andalkan grup keluarga.") |
| "Kamu kan anak muda, pasti bisa." | Bisa apa? Penonton belum tahu situasinya |
| "Revisi dikit aja ya. Ini versi tujuh." | Sudah lumayan, tapi siapa dan di mana masih belum jelas |

### Perubahan
1. **Aturan hook baru (prompt skit v5 + lint).** Baris 1 harus memuat **klaim + detail konkret yang janggal** sekaligus, jadi benang sudah muncul di baris 1, bukan di baris 3.
   - Sebelum: "Konten kita harus viral minggu ini."
   - Sesudah: "Minggu ini harus viral. Modalnya grup pengajian."
   - Sebelum: "Kamu kan anak muda, pasti bisa."
   - Sesudah: "Kamu kan anak muda. Besok joget di depan toko."
   - Lint: benang wajib muncul di **dua baris pertama** (sekarang empat). Hook tetap maks 8 kata.
2. **Field baru `pov` (ditulis AI bersama naskah).** Teks layar yang menjelaskan siapa dan di mana, **tanpa** membocorkan lelucon. Maks 8 kata.
   - "POV: jadi admin sosmed di toko kue"
   - "POV: bosmu baru dengar kata 'viral'"
   - Lint: maks 8 kata, tidak boleh memuat kata punchline.
3. **Render.** Teks POV tampil di atas layar: besar di 0–3 dtk, lalu mengecil dan tetap ada sampai akhir (format umum skit TikTok). Posisinya tidak bertabrakan dengan caption bawah atau wajah karakter.
4. **Prompt naik ke v5** (`config/prompts/skit.v5.txt`). Contoh hook di prompt diganti versi "sesudah". Cache v4 otomatis tidak terpakai.

### Verifikasi
- Tulis ulang naskah untuk pola 1, 6, 9 (yang hook-nya lemah di atas) dengan v5. Biayanya sekitar Rp150. Hook + POV ditaruh berdampingan dengan versi v4 **untuk kamu nilai sebelum render**.
- Setelah disetujui: render 1 video, ditonton utuh (hook ≤3 dtk, POV terbaca, tidak menutupi wajah).
- Tes offline: `test-skit-lint` ditambah kasus benang di baris 3 (harus ditolak) dan POV kepanjangan.

---

## 2. Papan tembok jadi papan konteks

### Masalah
"TARGET VIRAL!!" tertulis mati di latar kantor ([SkitVideo.tsx:76](../remotion/src/skit/SkitVideo.tsx)), muncul di semua skit, termasuk pola revisi dan lembur.

### Perubahan
1. **Field baru `poster`** (opsional, ditulis AI bersama naskah): maks 3 kata / 18 huruf, diambil dari benang. Contoh: "REVISI KE-7", "BUDGET 50RB", "LEMBUR = KELUARGA".
2. **Render:** papan memakai teks `poster`. Kalau kosong, **papan tidak ditampilkan** (tidak ada lagi tulisan bawaan). Latar rumah tidak memakai papan.
3. **Lint:** panjang ≤ 3 kata / 18 huruf, tidak boleh membocorkan punchline. Kalau melanggar, field dibuang dan naskah tidak ditolak, supaya tidak menambah biaya percobaan ulang.

Satu perubahan skema dan satu prompt v5 bersama poin 3, jadi cukup satu kali uji.

---

## 1. Bank pola 21 → 50

### Perubahan
1. Tambah 29 pola di bawah ke `agents/skit/patterns.ts` dan `docs/skit-studio-bank-pola.md`. Ada satu grup baru, **G. Alat dan fasilitas**.
2. **Acak lebih pintar:** opsi "Acak" di form sekarang memilih rata dari semua pola. Diubah jadi lebih memilih pola yang **belum dipakai** dalam 10 job skit terakhir.
3. Komentar `1–21` di kode diganti. Validasi `patternId` sudah dinamis, tidak perlu diubah.

### Verifikasi
- Kamu coret atau ubah kandidat yang tidak relatable **sebelum** dimasukkan.
- Uji 3 pola baru acak (sekitar Rp150). Naskah dibaca, lalu 1 dirender dan ditonton.

### Kandidat pola baru (format: setup bos → jawaban Panda → pembalik bos)

**A. Viral dan target tak masuk akal**
22. **Tren basi.** "Bikin yang lagi tren itu, joget yang kemarin." → "Itu tren bulan lalu, Pak." → "Nggak apa-apa. Grup keluarga juga baru lihat."
23. **Satu video, semua platform.** "Upload ke TikTok, IG, YouTube, Facebook." → "Ukurannya beda-beda, Pak." → "Ya dipotong aja. Muka saya jangan."
24. **Posting sepuluh kali sehari.** "Mulai sekarang posting sehari sepuluh kali." → "Bahannya dari mana, Pak?" → "Foto produk kemarin. Dari sudut lain."
25. **Giveaway pelit.** "Bikin giveaway biar followers naik." → "Hadiahnya apa, Pak?" → "Stiker logo. Pemenangnya tiga orang."
26. **Endorse bayar produk.** "Endorse artis itu, bayar pakai produk aja." → "Followers-nya dua juta, Pak." → "Kasih dua kotak kalau gitu."

**B. Tidak paham, tapi yakin**
27. **Link di bio.** "Kok nggak ada yang klik link-nya?" → "Link-nya di bio, Pak." → "Pindahin ke tengah video. Yang gede."
28. **Nomor satu di Google.** "Website harus nomor satu di Google minggu ini." → "SEO butuh berbulan-bulan, Pak." → "Ketik nama toko kita. Muncul kan?"
29. **Iklan harus muncul di HP bos.** "Kok iklannya nggak muncul di HP saya?" → "Targetnya anak muda, Pak." → "Saya juga muda. Atur ulang."
30. **Istilah baru dari seminar.** "Mulai sekarang kita pakai funnel." → "Funnel yang mana, Pak?" → "Yang kayak corong. Pokoknya corong."
31. **Angka dibaca terbalik.** "Bounce rate sembilan puluh persen, bagus kan?" → "Artinya orang langsung kabur, Pak." → "Tapi kan tinggi."

**C. Revisi dan brief yang berubah**
32. **"Kurang wow".** "Desainnya kurang wow." → "Wow-nya di bagian mana, Pak?" → "Nggak tahu. Pokoknya nanti saya bilang wow."
33. **Revisi dari istri.** "Kata istri saya warnanya norak." → "Kemarin Bapak yang pilih, Pak." → "Iya, tapi istri saya yang lihat."
34. **Semua warna, semua huruf.** "Hurufnya yang tulisan tangan, warnanya pelangi." → "Nanti susah dibaca, Pak." → "Nggak apa-apa. Yang penting rame."
35. **Deadline kemarin.** "Poster buat promo minggu depan ya." → "Promonya mulai kapan, Pak?" → "Kemarin."
36. **Approval yang hilang.** "Kirim ke saya dulu sebelum posting." → (tiga hari tak dibalas) → "Kok belum posting? Telat terus kamu."
37. **Rapat untuk satu caption.** "Kita rapat dulu bahas caption." → (dua jam kemudian) → "Oke. Captionnya 'promo hari ini'."

**D. Jam kerja dan tugas di luar job desc**
38. **Cuti tapi standby.** "Silakan cuti, kamu berhak." → "Terima kasih, Pak." → "HP jangan dimatikan. Laptop dibawa."
39. **Live sampai stok habis.** "Live-nya sampai stok habis ya." → "Stoknya lima ratus, Pak." → "Makanya bawa bantal."
40. **Progress tiap lima menit.** "Sudah sampai mana?" → "Baru lima menit, Pak." → "Lho, belum selesai?"
41. **Gaji mundur, target tetap.** "Gajian mundur seminggu ya." → "Targetnya juga mundur, Pak?" → "Target tetap. Itu beda."
42. **Balas chat dalam semenit.** "Chat pelanggan dibalas maksimal semenit." → "Termasuk jam dua pagi, Pak?" → "Pelanggan kan nggak kenal jam."

**E. Kredit dan kesalahan**
43. **Salah ketik yang viral.** "Siapa yang salah tulis harga?" → "Saya, Pak. Tapi videonya viral." → "Kalau gitu, salah lagi besok."
44. **Komentar jelek dihapus.** "Ada yang komen jelek. Hapus." → "Itu pelanggan komplain, Pak." → "Blokir sekalian. Biar rating bagus."
45. **Password tanggal lahir.** "Akun kita kok dibajak?" → "Passwordnya tanggal lahir Bapak, Pak." → "Itu rahasia. Cuma grup keluarga yang tahu."

**F. Banding-bandingkan**
46. **Contek toko sebelah.** "Tiru desain toko sebelah, ganti logo." → "Nanti dibilang plagiat, Pak." → "Warnanya dibalik. Beres."
47. **Iklan ala brand besar.** "Bikin iklan kayak iklan minuman di TV." → "Itu biayanya miliaran, Pak." → "Kita kecil. Cukup mirip aja."

**G. Alat dan fasilitas (grup baru)**
48. **Jernih kayak bioskop.** "Videonya harus jernih kayak bioskop." → "Kamera HP saya retak, Pak." → "Rekam dari bagian yang nggak retak."
49. **Studio di gudang.** "Studionya pakai gudang belakang aja." → "Ada karung beras, Pak." → "Bagus. Kesannya natural."
50. **Aplikasi gratisan.** "Pakai aplikasi edit yang gratis." → "Nanti ada watermark-nya, Pak." → "Nggak apa-apa. Biar kelihatan profesional."

Catatan: seperti bank lama, ini **bahan**, bukan naskah jadi. Uji realistisnya tetap berlaku: kalimat bos harus mungkin diucapkan bos sungguhan.

---

## Ringkasan biaya & risiko
- Biaya uji: sekitar Rp300 (6 naskah) + 2 render lokal.
- Risiko: lint benang di dua baris pertama bisa menaikkan jumlah percobaan ulang. Diukur di uji pola 1, 6, 9. Kalau rata-rata percobaan > 2, aturannya dilonggarkan jadi tiga baris.
- Job skit lama tetap bisa dibuka: `pov` dan `poster` opsional di skema.
