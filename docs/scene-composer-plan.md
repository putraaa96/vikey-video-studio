# Rencana: Scene Composer (pola `scene` — benda + kejadian)

Tanggal: 2026-10-14. Status: **T1–T5 selesai; `scene` NYALA secara bawaan** (prompt arc v4 +
composition v6; `STORYBOARD_SCENE=0` untuk kembali ke v3/v5). Render contoh:
`npx tsx scripts/preview-scene.ts --mp4` (kasus revisi + rakitan AI) dan
`npx tsx scripts/preview-scene.ts storage/verification/scene-gallery --set=gallery --mp4 --themes`
(galeri P5–P6, 4 tema).

Hasil T5: 11 benda baru (wallet, coins, trend, ad, bars, number, icon, stamp, arrow, label,
phone) — galeri 7 adegan lolos resolver + lint di 4 tema. Live set 3 (beat iklan & uang):
`scene` 3/3, salah pakai 0/3, lint 7/7 setelah (a) pemicu "saldo habis / notifikasi masuk /
uang lari / grafik turun" ditambahkan ke arc v4 + composition v6, (b) kritik integritas untuk
`scene` meminta perbaikan di pola yang sama (sebelumnya model kabur ke icon-scene).
Celah tersisa: tidak ada ikon tidur/malam (bulan, kasur) untuk kalimat "padahal kamu lagi
tidur"; pemilihan pola masih bervariasi antar-run (set 2 ulang: 2/3).

Hasil T4 (`npx tsx --env-file=.env.local scripts/live-scene.ts [--set=2]`, Gemini Flash):
- Set 1 (10 beat, 5 beat perubahan berdekatan): `scene` 3/5 (2 sisanya dibatasi jatah variasi
  3× per video — disengaja), salah pakai di kontrol 0/4, lint PASS 10/10 setelah perbaikan.
- Set 2 (video realistis 8 beat, kalimat baru): `scene` 3/3, salah pakai 0/4, lint PASS 8/8.
- Perbaikan dari temuan live: pemadatan otomatis `stack` → `focus` + kritik "adegan terlalu
  tinggi"; arc v4 mengutamakan `scene` di atas aturan angka/icon-scene; jatah `scene` +1;
  subtitle chat-demo kepanjangan dipotong (sebelumnya menggagalkan beat); label "belum dibalas"
  hilang saat dibalas; pendamping tunggal formasi focus di tengah; teks keranjang digambar. Keputusan: pembeli/admin = ikon garis; jam kasus 2 digabung jadi badge
di chat; urutan pack P1 → P2–P4 → P5–P6.

## 1. Masalah

AI hanya bisa memilih 1 dari 11 pola tetap (`core/storyboard/patterns.ts`) dan mengisi
teksnya. Gerak di `config/motion-presets.json` hampir semuanya gerak *masuk* (fade, slide,
popIn), bukan gerak *perubahan keadaan*. Akibatnya beat yang punya cerita sebab-akibat
jatuh ke kartu statis:

- "Harga 50 ribu, pas checkout jadi 90 ribu" → `statement` (satu angka count-up) atau
  `compare-cards` (dua kartu diam).
- "Nunggu 15 menit tanpa balasan, pembeli checkout di toko sebelah" → `flow-cards` /
  `icon-scene` (kartu/ikon muncul saja).

## 2. Ide

Tambah pola ke-12, `scene`. Di pola ini AI **merakit** adegan dari kosakata tertutup:

- **Benda** (objek): label harga, jam, chat, pembeli, toko, keranjang, …
- **Kejadian** (event): muncul, coret, ganti, naik, pindah, jam berjalan, …
- **Formasi**: susunan benda di layar, dipilih dari daftar tertutup (bukan koordinat).

Setiap kejadian menempel ke **kata yang diucapkan di VO**, sama seperti caption karaoke.

Program tetap memegang semua hal teknis: posisi, ukuran, warna, durasi, easing, dan preset
gerak. Prinsip lama tetap berlaku (LLM tidak menulis koordinat/preset; gerak deterministik;
aturan gerak `docs/motion-audit.md` §2).

11 pola lama **tetap ada**. `scene` dipakai saat beat punya perubahan keadaan atau cerita
yang tidak bisa diperagakan pola lain.

## 3. Arsitektur

```
LLM (prompt composition v6)
  └─ choice { pattern: "scene", slots: { formation, objects[], events[] } }
        │  validasi: schema zod + kecocokan benda↔kejadian + integritas kata/angka VO
        ▼
buildScene()  (core/storyboard/scene.ts — baru)
  └─ IntentElement[]: elemen lama (heading, chatBubble, hero, sticker, connector, caption)
                      + elemen baru `prop` (benda) dengan daftar `actions` per kejadian
        ▼
resolver.ts   formasi → zona/anchor; target `moveTo`/`replace` dihitung dari rect
        ▼
Remotion      remotion/src/storyboard/Prop.tsx (baru) + preset aksi baru di motion.ts
```

Titik sambung ke kode lama:
- `PATTERN_IDS`, `PATTERNS`, `PatternChoiceSchema` di `patterns.ts` mendapat entri `scene`,
  sehingga direct/judge/variety/repair/freshness langsung ikut bekerja.
- `choiceIntegrityIssue` diperluas untuk `scene`.
- Elemen baru `prop` di `schema.ts` (satu tipe, sub-jenis lewat `kind`), supaya resolver dan
  still gate tidak perlu satu tipe per benda.
- Setiap perubahan tampilan menaikkan `STORYBOARD_RENDERER_VERSION`.

## 4. Format isian AI

```json
{"pattern":"scene","slots":{
  "heading": {"text":"Harga mendadak naik","accent":["naik"]},
  "formation": "swap",
  "objects": [
    {"id":"a","kind":"price","text":"Rp50 ribu","label":"Harga produk"},
    {"id":"b","kind":"price","text":"Rp90 ribu","label":"Saat checkout","tone":"bad"}
  ],
  "events": [
    {"word":"lima puluh","do":"appear","target":"a"},
    {"word":"checkout","do":"strike","target":"a"},
    {"word":"sembilan puluh","do":"replace","target":"a","with":"b"},
    {"word":"sembilan puluh","do":"rise","target":"b"}
  ]
}}
```

Batas per beat: heading opsional, 1–4 benda, 1–6 kejadian. `id` bebas tapi pendek.
`word` wajib kata yang benar-benar diucapkan di VO (urutan kejadian = urutan kata).

## 5. Formasi (tata letak tertutup)

| Formasi | Susunan | Cocok untuk |
|---|---|---|
| `single` | 1 benda besar di tengah | satu objek berubah keadaan |
| `swap` | benda B muncul di tempat benda A | harga berganti, status berubah |
| `pair` | 2 benda berdampingan | kita vs sebelah, sebelum vs sesudah |
| `stack` | 2–3 benda atas-bawah | chat di atas, jam di bawah |
| `journey` | A di kiri, B di kanan, "pelaku" berpindah A → B | pembeli pindah toko, uang pindah |
| `focus` | 1 benda utama + 1–2 benda kecil pendamping | struk + badge ongkir |

Formasi menentukan zona dan anchor; resolver yang menghitung piksel. Formasi yang tidak
cocok dengan jumlah benda ditolak validator (mis. `journey` butuh ≥ 2 tempat + 1 pelaku).

## 6. Kosakata benda (±30, per kelompok)

Kolom "bangun dari" = komponen yang sudah ada (dipakai ulang) atau baru.

**P1 — Harga & belanja**
| kind | isi | bangun dari |
|---|---|---|
| `price` | angka harga + label kecil; bisa dicoret | baru |
| `product` | kartu produk: nama + harga | `card` + `price` |
| `cart` | keranjang + badge jumlah | baru (ikon phosphor + badge) |
| `checkout` | tombol checkout/bayar | `button` |
| `receipt` | struk: 1–4 baris + total | baru |
| `fee` | baris biaya tambahan (ongkir, admin) | baru (baris struk mandiri) |
| `discount` | badge diskon/persen | `sticker` |

**P2 — Chat & CS**
| kind | isi | bangun dari |
|---|---|---|
| `chat` | jendela chat + 1–3 bubble | `chatWindow` + `chatBubble` |
| `message` | satu bubble lepas (tanpa jendela) | `chatBubble` |
| `notification` | banner notifikasi di atas | baru |
| `admin` | avatar admin/CS + status (online/offline) | baru |

**P3 — Waktu**
| kind | isi | bangun dari |
|---|---|---|
| `clock` | jam analog; jarum berputar | baru (SVG, rotate = transform) |
| `timer` | angka mm:ss / "15 menit" berjalan | `text` + count |
| `calendar` | kalender; tanggal melompat | baru |

**P4 — Orang & toko**
| kind | isi | bangun dari |
|---|---|---|
| `buyer` | avatar pembeli (ikon garis) + ekspresi | `hero` (user, smiley, smiley-sad) |
| `store` | etalase toko + nama ("Toko kamu", "Toko sebelah") | baru (ikon storefront + papan nama) |
| `crowd` | 3–5 avatar (ramai) | baru (kumpulan `hero` kecil) |

**P5 — Iklan & uang**
| kind | isi | bangun dari |
|---|---|---|
| `wallet` | dompet + saldo | baru |
| `coins` | tumpukan koin | `hero` (coins) |
| `trend` | garis tren naik/turun | baru (SVG path, digambar) |
| `ad` | kartu iklan + biaya | `card` |
| `bars` | 2–4 batang | `barChart` |

**P6 — Umum**
| kind | isi | bangun dari |
|---|---|---|
| `number` | angka besar + satuan | `text` + countUp |
| `icon` | ikon dari katalog metafora | `hero` |
| `stamp` | stempel/stiker teks pendek | `sticker` |
| `arrow` | panah/garis penghubung | `connector` |
| `label` | teks pendek | `text` |
| `phone` | bingkai HP polos berisi benda lain | baru (bingkai dari `Screen`) |

## 7. Kosakata kejadian (±20)

Semua kejadian = aksi pada elemen, waktu dari `word`. Implementasi hanya transform /
opacity / clip-path inset / stroke path SVG kecil (sesuai §2 motion-audit).

| do | yang terjadi di layar | berlaku untuk |
|---|---|---|
| `appear` | benda masuk (preset dipilih program sesuai kind) | semua |
| `disappear` | benda keluar/memudar | semua |
| `strike` | garis coret melintang digambar kiri→kanan, benda meredup | price, fee, label, product |
| `replace` | benda A keluar, B masuk di tempat yang sama | semua (formasi `swap`) |
| `rise` | angka naik ke nilai baru + panah naik merah + getar kecil | price, number, fee, trend, wallet |
| `fall` | angka turun + panah turun | price, number, wallet, trend |
| `countTo` | angka berjalan sampai nilai | price, number, timer, wallet |
| `tick` | jam berputar / timer berjalan sampai durasi yang disebut | clock, timer |
| `skip` | kalender melompat ke tanggal/hari berikut | calendar |
| `moveTo` | benda berpindah ke benda lain (lintasan lengkung) | buyer, coins, message, cart |
| `send` | bubble masuk ke chat | message, chat |
| `unread` | centang tetap abu-abu + label "belum dibalas" | message, chat |
| `reply` | bubble balasan masuk + centang biru | chat |
| `typing` | titik-titik mengetik | chat, admin |
| `offline` | status admin jadi offline, avatar redup | admin |
| `check` | centang hijau muncul | checkout, product, receipt |
| `fill` | badge/isi bertambah (keranjang 0→1) | cart, bars |
| `empty` | isi berkurang / jadi sepi | cart, crowd, store |
| `highlight` | sorot lembut (angkat + garis bawah) | semua |
| `shake` | getar (gagal/kecewa) | semua |
| `stamp` | stempel menghantam di atas benda | semua (teks maks 3 kata) |
| `mood` | ekspresi pembeli berubah (senang → kecewa) | buyer |

Matriks benda↔kejadian disimpan di kode; kombinasi di luar matriks ditolak validator
dengan pesan kritik yang jelas ke AI (dipakai di retry yang sudah ada).

## 8. Aturan validasi (deterministik, tanpa biaya LLM)

1. `word` setiap kejadian ada di VO (pencocokan sama dengan `icon-scene`).
2. Angka/harga/durasi di teks benda wajib diucapkan VO (`voiceMentionsNumber`); dilarang
   mengarang. "Rp50 ribu" cocok dengan "lima puluh ribu".
3. `target`/`with` merujuk `id` benda yang ada; tiap benda dipakai minimal sekali.
4. Kejadian sesuai matriks; `tick` hanya bila VO menyebut waktu; `rise`/`fall` hanya bila
   ada dua nilai atau kata naik/turun/jadi.
5. Batas jumlah: 1–4 benda, 1–6 kejadian, maks 1 `stamp`, maks 1 `shake`.
6. Formasi cocok dengan jumlah/jenis benda.
7. Teks pendek (label maks 20 karakter, harga maks 14).

## 9. Prompt & judge

- Prompt composition v6: tambah blok `scene` (daftar benda, kejadian, formasi, contoh
  singkat). Aturan 6 (angka → `statement`) diubah: **dua angka yang berubah, atau kata
  naik/turun/jadi → `scene`**.
- Katalog di prompt hanya memuat benda yang relevan dengan beat (penyaring kata, seperti
  `rankAssetsForBeat`) supaya prompt tidak membengkak dan AI tidak salah pilih.
- Judge storyboard: tambah pertanyaan "apakah perubahan yang disebut VO terlihat di layar?"

## 10. Contoh untuk dua kasus revisi

**Kasus 1** — VO: "Harga produk lima puluh ribu, pas checkout jadi sembilan puluh ribu."
Formasi `swap`. Saat "lima puluh ribu": label harga Rp50 ribu masuk. Saat "checkout":
tombol checkout ditekan, garis coret ditarik di Rp50 ribu. Saat "sembilan puluh ribu":
angka naik berjalan ke Rp90 ribu berwarna merah, panah naik, getar kecil.

**Kasus 2** — VO: "Nunggu lima belas menit tanpa balasan, pembeli checkout di toko sebelah."
Formasi `journey` + chat di atas.
```json
{"formation":"journey",
 "objects":[{"id":"chat","kind":"chat","messages":[{"side":"out","text":"Kak, masih ada?"}]},
            {"id":"jam","kind":"clock"},
            {"id":"kita","kind":"store","text":"Toko kamu"},
            {"id":"sebelah","kind":"store","text":"Toko sebelah"},
            {"id":"pembeli","kind":"buyer"}],
 "events":[{"word":"nunggu","do":"send","target":"chat"},
           {"word":"lima belas menit","do":"tick","target":"jam","value":"15 menit"},
           {"word":"tanpa balasan","do":"unread","target":"chat"},
           {"word":"pembeli","do":"mood","target":"pembeli","value":"kecewa"},
           {"word":"toko sebelah","do":"moveTo","target":"pembeli","with":"sebelah"},
           {"word":"checkout","do":"stamp","target":"sebelah","value":"Checkout"}]}
```
(5 benda melebihi batas 4 → saat implementasi, `jam` digabung sebagai badge di `chat`
atau batas formasi `journey` dinaikkan ke 5. Diputuskan saat render contoh.)

## 11. Tahapan kerja

Setiap tahap ditutup dengan render yang ditonton bersama (lihat aturan "konfirmasi dengan
contoh & tonton output").

| Tahap | Isi | Selesai bila |
|---|---|---|
| T1 Mesin | schema `scene` + elemen `prop`, `buildScene`, formasi di resolver, preset aksi baru, validator, tes (schema, determinisme, still gate, lint) | fixture tulisan tangan lolos semua tes |
| T2 Pack Harga & belanja | 7 benda P1 + kejadian terkait; render **kasus 1** | Anda setuju hasil kasus 1 |
| T3 Pack Chat, Waktu, Orang | P2–P4; render **kasus 2** | Anda setuju hasil kasus 2 |
| T4 Prompt v6 + judge | AI memilih `scene` sendiri; uji live pada beberapa skrip digital marketing | AI memilih `scene` di beat yang tepat dan tidak salah pakai di beat lain |
| T5 Pack Iklan & uang, Umum | P5–P6; render galeri semua benda (terang/gelap) | galeri lolos still gate |
| T6 Penyetelan | ukur waktu render (`bench-remotion.ts`), variasi pola, biaya prompt | waktu render & biaya tidak naik signifikan |

## 12. Risiko & penanganan

| Risiko | Penanganan |
|---|---|
| Benda jelek/terpotong pada teks panjang atau tema gelap | galeri render per pack + still gate; batas panjang teks di schema |
| AI salah pilih kejadian (mis. `tick` tanpa waktu di VO) | matriks + aturan 8.4 + kritik ke retry; judge |
| Kombinasi formasi bentrok tata letak | formasi tertutup, batas jumlah benda, tes resolver per formasi |
| Prompt membengkak → biaya naik | katalog benda disaring per beat |
| Render melambat | hanya transform/opacity/path kecil; ukur di T6 |
| `scene` dipakai berlebihan, video jadi seragam | `variety.ts` memperlakukan `scene` + formasi sebagai pola |

## 13. Keputusan yang perlu dari Anda

1. **Gaya pembeli/admin**: ikon garis (phosphor, seragam dengan `icon-scene`) atau karakter
   sederhana? Saran: ikon garis dulu.
2. **Kasus 2 punya 5 benda**: gabung jam ke chat (badge "15 menit") atau izinkan 5 benda
   khusus formasi `journey`? Saran: gabung, diputuskan setelah lihat render.
3. **Urutan pack**: P1 lalu P2–P4 (langsung menjawab revisi), baru P5–P6. Setuju?

## T6 — hasil penyetelan (2026-10-14)

**Waktu render** (`scripts/bench-scene.ts`, 0 token; i5-1335U, concurrency 1, 1080×1920@30,
2 putaran median): pola lama 9 beat golden **170,0 ms/frame (5,10× durasi)**, pola `scene`
12 adegan **162,9 ms/frame (4,89×)** → selisih −4,2% (dalam derau). `scene` tidak memperlambat render.

**Ukuran prompt** (`scripts/prompt-size-scene.ts`, 0 token): composition per beat v5 10.184 →
v6 19.550 karakter (+92%; kosakata scene 5.223 kar). Arc v3 5.014 → v4 6.178 (+23%).
Kalibrasi dengan usage Gemini asli: ≈3,5 karakter/token (v6 ≈5.700 token input per beat).

**Biaya nyata per video 8 beat** (Gemini 3.8 Flash, `live-scene.ts --set=2`, kurs Rp16.300/USD):
| Run | scene dipilih | salah pakai | lint | Biaya |
|---|---|---|---|---|
| ON #1 | 2/3 (1 beat error skema, sudah diperbaiki) | 0/4 | 7/8 | Rp1.340 (arc berpikir 16.048 token = Rp662) |
| ON #2 | 3/3 | 0/4 | 8/8 | Rp815 |
| OFF (v3/v5) | 0/3 | 0/4 | 8/8 | Rp579 + arc ±Rp90 (arc gagal diam-diam) |
Tambahan biaya `scene` ≈ **+Rp150/video (+22%)** pada umumnya; puncak hingga +Rp650 bila
perencana arc "berpikir" panjang. Biaya didominasi token keluaran (termasuk token pikir).

**Temuan & perbaikan**
- `chat-demo` bubble `time` maks 8 karakter menggagalkan seluruh beat ("besok siang") →
  `dropIfLonger(8)`: jam terlalu panjang dibuang, beat tetap jalan.
- `planArc` menelan galat tanpa jejak → kini `console.warn` sebelum jatuh ke rencana heuristik.
- Gemini Flash berpikir 1.800–16.000 token untuk arc (JSON-nya ±500 token); gateway
  mengabaikan `max_tokens` dan `reasoning_effort` (diuji "low"/"none") → tidak bisa dibatasi
  dari sisi kita. Arc v4 berpikir lebih lama daripada v3.

## Scene sebagai pola UTAMA (bawaan sejak 2026-10-14)

Permintaan pemilik setelah melihat galeri: video mayoritas `scene`. Blok `{{#scenePrimary}}` di
arc v4 + composition v6 (pola lain hanya untuk daftar 3+ item, tutorial bot/layar, cta, kalimat
tanpa benda); variasi: `scene` tanpa batas & boleh berturut-turut. `STORYBOARD_SCENE=mixed` =
campuran lama, `=0` = tanpa scene.

| Set (Gemini 3.8 Flash) | scene | lint | biaya |
|---|---|---|---|
| set 2, 8 beat — primary | 6/8 | 8/8 | Rp926 |
| set 2, 8 beat — campuran (pembanding) | 2/8 | 7/8 | Rp924 |
| set 3, 7 beat iklan — primary | 5/7 | 6/7 → 7/7 setelah perbaikan | ~Rp930 |

Beat abstrak justru membaik ("bukan harga paling murah" → kartu "Paling Murah" dicoret; "bukan cuma
like" → ikon jempol berganti chat pembeli). Biaya sama: prompt kosakata scene sudah terkirim di
setiap beat sejak mode campuran. Video: `storage/verification/scene-live/{primary,bawaan,primary-set3}/video.mp4`
(`scripts/render-scene-live.ts`).

Perbaikan: adegan yang kelebihan tinggi sedikit (HP + jam lebih 10 px) kini dipadatkan — jarak
antar-benda dipersempit sampai min 24 px (`layout.gapPx`, resolver) — alih-alih lolos ke lint dan gagal.
Sisa: pembeli belum benar-benar berpindah saat "kabur"; benda kecil dengan ruang kosong di formasi
pair; ikon tidur/malam.
