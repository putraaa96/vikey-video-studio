# Aturan Penulisan Naskah — Skit Studio

Status: disetujui pemilik · Tanggal: 2026-10-14
Berlaku untuk semua naskah skit (ditulis manusia, Claude, maupun agent penulis skit).
Sumber pola: [skit-studio-bank-pola.md](skit-studio-bank-pola.md). Contoh acuan: naskah "Budget" (bagian 4).

## 1. Prinsip inti

**Naskah adalah rantai sebab-akibat, bukan tumpukan lelucon.** Setiap baris harus menjawab baris sebelumnya. Kalau satu baris bisa dihapus tanpa membuat baris berikutnya aneh, baris itu tidak menyambung.

## 2. Aturan

### A. Struktur
1. **Satu benang dari awal sampai akhir.** Pilih satu benda/angka konkret (mis. "lima puluh ribu"). Benang itu disebut di awal dan menjadi dasar punchline, langsung atau lewat callback ("lima puluh ribu" → "kembalian"). Mesin leluconnya ada di [skit-studio-teknik-lelucon.md](skit-studio-teknik-lelucon.md): klaim → tanya polos → pengakuan yang lebih parah.
2. **Satu pola utama per video.** Pola tambahan hanya boleh bila memperkuat benang utama; lelucon yang membawa topik baru dibuang.
3. **Rantai keberatan → solusi.** Panda menyodorkan kenyataan (keberatan), Bos menjawab dengan "solusi" yang makin absurd, lalu Panda menyodorkan kenyataan berikutnya. Uji tiap pasangan baris: bisakah disambung dengan "karena itu" / "tapi"? Kalau tidak, rantai putus.
4. **Tiga eskalasi.** Absurditas naik tiga kali; eskalasi ketiga = punchline.
5. **Punchline = eskalasi terakhir dari benang yang sama**, bukan topik yang muncul kembali setelah lama hilang.
6. **Tag setelah punchline:** satu reaksi kecil (running gag "...Siap Pak.", trombon sedih, Panda tertidur).

### B. Peran karakter
7. **Pak Bos:** selalu yakin, tidak pernah mengaku salah, solusinya selalu menghindari keluar uang/tenaga sendiri. Tidak pernah sadar bahwa ia lucu.
8. **Panda:** suara kenyataan. Keberatannya berupa **fakta atau angka**, bukan sindiran. Tidak pernah marah, tidak pernah menjelaskan leluconnya ("Itu persis seperti yang Bapak minta" = dilarang, terlalu menjelaskan).
9. **Penonton yang menyimpulkan.** Tidak ada baris yang menyebut moral atau maksud lelucon.

### C. Tempo
10. **Hook ≤ 3 detik:** kalimat pertama memuat klaim besar DAN detail konkret yang janggal (benang) — bukan klaim umum yang baru lucu di baris ketiga. Konteks (siapa/di mana) lewat teks layar `pov` (maks 8 kata, tanpa membocorkan lelucon); papan tembok `poster` maks 3 kata dari benang (prompt v5).
11. **Eskalasi tiap 3–5 detik.** Durasi panjang (sampai ±30 dtk) datang dari eskalasi, bukan topik baru.
12. **Jeda tawa:** satu beat diam (±1 dtk) sebelum punchline atau setelah eskalasi kunci.

### D. Bahasa
13. **Lisan dan pendek:** ≤ 10 kata per baris, bahasa sehari-hari ("nggak", "ya udah").
14. **Angka ditulis sebagai kata** dan **harus benar** (hitung dulu: 50.000 / 30 hari ≈ 1.667 → "seribu enam ratus").
15. **Detail spesifik yang dikenali orang Indonesia** (jam chat 23.12, pesan suara 4 menit, file `final_v7`) lebih lucu daripada kalimat umum. Di naskah, detail itu tetap ditulis sebagai kata ("jam sebelas lewat dua belas", "final revisi tujuh") karena dibacakan TTS; angka berupa digit hanya untuk visual (kartu jam/grafik).
16. **Tanpa merek/toko nyata**; pakai "toko sebelah", "kompetitor".

## 3. Checklist sebelum naskah dipakai

- [ ] Tes rantai: setiap baris Bos menjawab baris Panda sebelumnya (dan sebaliknya).
- [ ] Tes benang: benda/angka utama muncul di awal dan menjadi dasar punchline.
- [ ] Tes hapus: tidak ada baris yang bisa dihapus tanpa merusak baris berikutnya.
- [ ] Tes jelaskan: tidak ada baris yang menjelaskan leluconnya.
- [ ] Tes hook: detik 0–3 sudah memuat klaim/kontras.
- [ ] Tes angka: semua hitungan benar.
- [ ] Ada jeda tawa dan tag.

## 4. Contoh acuan — "Budget" (pola 3, ±30 dtk)

| Isi | Fungsi |
|---|---|
| **Bos:** "Target bulan ini: seribu pembeli." | Hook (klaim besar) |
| **Panda:** "Siap Pak. Budget iklannya?" | Pertanyaan wajar |
| **Bos:** "Lima puluh ribu." *(kaching)* | Benang muncul |
| **Panda:** "...Sehari, Pak?" | Keberatan halus |
| **Bos:** "Sebulan." | Eskalasi 1 |
| **Panda:** "Pak, itu sehari cuma seribu enam ratus." | Keberatan berbasis angka |
| **Bos:** "Makanya kontennya harus viral. Biar nggak usah bayar." | Solusi absurd |
| **Panda:** "Biar viral biasanya pakai artis, Pak." | Keberatan |
| **Bos:** "Ya udah, pakai artis." | |
| **Panda:** "Bayarnya, Pak?" | |
| **Bos:** "Dari lima puluh ribu itu." | Eskalasi 2 (benang kembali) |
| *(Panda diam)* | Jeda tawa |
| **Bos:** "Sama kembaliannya jangan lupa ya." | Eskalasi 3 = punchline |
| **Panda:** "...Siap Pak." *(trombon)* | Tag |

## 5. Contoh yang salah (dan kenapa)

Versi awal "Budget" memotong benang uang dengan "sekalian endorse artis" (tanpa alasan) lalu lelucon ponakan ("Ponakan saya kenal" → "Dia pernah foto bareng"), baru kembali ke "kembaliannya jangan lupa" 15 detik kemudian.

- Benang putus: ide artis tidak lahir dari keberatan Panda.
- Pola tambahan (ponakan) membawa topik baru selama ±8 detik.
- Punchline merujuk benda yang sudah lama tidak disebut → ketegangan hilang.
- Panda hanya bertanya klarifikasi ("Artis yang mana, Pak?"), tidak menyodorkan kenyataan.

Skit #1 "Budget Keluarga" juga melanggar: tiga pola sekaligus, dan Panda menjelaskan lelucon ("Itu persis seperti yang Bapak minta").
