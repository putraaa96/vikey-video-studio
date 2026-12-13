# PROMPT LANJUTAN v2 — Vikey Video Studio: audio-master timing + CTA berbasis data + motion-first 9:16 (Remotion)

> Simpan file ini di repo (`docs/PROMPT-v2.md`). Repo ada di direktori kerja saat ini; kerjakan langsung di sini, **satu fase per sesi** (prompt pendek per fase ada di `docs/PROMPT-per-fase.md`).
> Hasil akhirnya: perubahan langsung di repo (commit per fase). Tidak perlu zip.
> Beda dari prompt v1: motion graphics kini **mode utama** (bukan tempelan), ada sistem desain, template mockup HP/kartu UI wajib jadi, dan format dikunci **9:16**.

---

## 0. PERAN & CARA KERJA

Kamu adalah **senior software engineer** yang mengerjakan langsung kode di repo ini (direktori kerja saat ini). Bukan menulis saran, bukan menulis patch setengah jadi: **ubah file di repo, jalankan, buktikan, lalu commit.**

Aturan kerja (wajib):

1. **Baca dulu, tulis kemudian.** Sebelum mengubah apa pun, baca file yang akan disentuh (lihat §3). Jangan menebak kontrak.
2. **Bukti, bukan klaim.** Jangan menulis "sudah jalan" tanpa output perintah yang kamu jalankan. Kalau sesuatu tidak bisa dijalankan di lingkunganmu (DB, Piper, API key, unduhan Chromium), katakan **persis** apa yang tidak teruji dan sediakan skrip agar aku menguji sendiri.
3. **Bertahap dengan gerbang.** Kerjakan fase berurutan (§5). Setiap fase punya kriteria lulus. Jangan lanjut kalau fase sebelumnya belum lulus tesnya.
4. **Tidak ada regresi.** Jalur FFmpeg yang sekarang tetap default dan berperilaku sama untuk job lama (preset, batch, budget, repair tidak boleh rusak). Semua fitur baru di belakang flag/preset, default **mati** kecuali dinyatakan lain.
5. **Biaya per video tidak boleh naik berarti.** Tidak menambah API berbayar wajib. Tambahan LLM hanya yang opsional dan dibatasi (§5 Fase 4).
6. **Ikuti konvensi repo:** TypeScript ESM (`.js` di import untuk kode backend), zod untuk skema, `childLogger`, tes berbentuk skrip `scripts/test-*.ts` yang mencetak `N/N`, catatan tahap di `PROGRESS.md`, prompt berversi di `config/prompts/*.vN.txt`, dan aturan versi (`WORKFLOW_VERSION` di `core/orchestrator/run-agent.ts`, `SCHEMA_VERSION` di `core/validator/schemas.ts`) dinaikkan **hanya** bila keluaran agent berubah.
7. **Rahasia:** repo berisi `.env` dan `.env.local` dengan kunci asli. **Jangan membuka, mencetak, atau menyalin isinya** ke output, log, atau dokumen. Pastikan keduanya ada di `.gitignore` dan **tidak ikut commit**; hanya `.env.example` yang diperbarui.
8. **Jangan menyalin merek/angka/teks/karakter dari video referensi.** Contoh teks di fixture dan template harus netral atau memakai `brand.name` dari brief; maskot bawaan harus desain orisinal.
9. **Commit per fase** dengan pesan jelas. Jangan commit `node_modules/`, `dist/`, atau video/PNG besar (contoh boleh di `samples/`). Setelah gerbang sebuah fase lulus, **berhenti** dan tunggu perintah fase berikutnya.

---

## 1. TUJUAN PRODUK

Output video pendek **vertikal 9:16, 1080×1920, 30 fps** yang layak ditonton dan dibagikan (TikTok/Reels/Shorts). Tiga keluhan utama pemilik produk:

1. **Teks/subtitle muncul sebelum audionya diucapkan**; bagian tengah terasa tumpang tindih.
2. **CTA tidak sesuai** (model mengarang promo/ongkir yang tidak ada).
3. **Kurang menarik**: visual stok generik yang bertentangan dengan narasi, kartu CTA cuma gradien polos.

Arah desain yang disepakati:

- **Audio adalah master clock.** Semua visual/teks dijadwalkan dari waktu kata yang nyata.
- **Motion-first.** Video bergaya motion graphics (kode-driven, digerakkan cue) adalah mode utama untuk konten baru. Footage stok menjadi opsional (mis. satu scene pendukung), bukan tulang punggung.

### 1.1 Referensi gaya (video `ssstwitter_com_...mp4`, sudah dianalisis)

Spesifikasi referensi: 15 dtk, 1280×720, 60 fps (kita **tidak** meniru resolusi/fps ini; kita adaptasi ke 9:16 @30fps). Elemen yang membuatnya menarik:

| Elemen | Bagaimana muncul di referensi | Padanan di sistem kita |
|---|---|---|
| Teks kinetik | Kata muncul satu-satu; kata kunci ditekan dengan **serif miring** berwarna aksen ("sell?", "minutes.") | `kinetic_text` + `emphasis` + pasangan font sans + serif italic |
| Mockup HP | Layar HP berisi UI (daftar produk, kursor bergerak, tombol) | `phone_mock` |
| Kartu UI / dashboard | Kartu checkout, harga per bulan, slider, daftar tercentang, angka | `ui_cards` (+ `checklist`) |
| Label HUD | Teks mono kecil di pojok atas/tiap kartu | komponen `HudLabel` |
| Ganti suasana | Putih → biru solid → putih → hitam | tema `light` / `accent` / `dark` per scene |
| Karakter maskot | Karakter 3D bergaya halftone di pojok, ganti pose | `MascotSlot` + **maskot bawaan buatan kode** (2D vektor orisinal; lihat §4.4 dan Fase 3) |
| Penutup | Wordmark serif besar + tagline + tombol CTA | `cta_card` / `brand_end` |
| Transisi | Potongan cepat, elemen geser/masuk antar scene | `SceneTransition` (§5 Fase 2) |

---

## 2. TEMUAN YANG SUDAH TERVERIFIKASI (gunakan sebagai titik awal; jangan verifikasi ulang dari nol)

### 2.1 Akar masalah timing (dari membaca kode + mengukur video hasil render 26,6 dtk)

| # | Masalah | Lokasi | Detail |
|---|---|---|---|
| A | Subtitle mendahului suara | `video/timeline/index.ts` (`computeWordTimings(scene.voiceOver, sceneDurS * 1000)`) + `video/timeline/word-timings.ts` | Waktu kata dibagi proporsional jumlah huruf di seluruh `sceneDurS`, padahal `sceneDurS` = durasi WAV **+ 0,5 dtk tail gap** (`SCENE_TAIL_GAP_S` default 0.5 di `core/env.ts`). Hening awal/akhir WAV Piper juga tidak diperhitungkan. Semua kata bergeser. |
| B | Overlay list muncul tanpa acuan audio | `video/renderer/ass.ts` → `cardEvents()` (≈ baris 236: `startS = delayS + span*(i+1)/(items.length+1)`) | Item list dijadwalkan pembagian rata, bukan dari kapan frasanya diucapkan. Overlay dan subtitle menumpuk di area sama. |
| C | Dead air | tail gap + hening bawaan Piper | 5 jeda ≈ 0,8–0,94 dtk pada video 26,6 dtk (≈ 15% sunyi). |
| D | Visual bertentangan dengan narasi | `video/asset-engine`, `agents/production` | Narasi "HP aja" tapi footage kru kamera profesional; tidak ada verifikasi hasil pencarian stok. |
| E | CTA tanpa dasar | `core/validator/schemas.ts:27` (`cta: z.string().min(1)`), `config/prompts/script.v3.txt` | Prompt tidak menyebut CTA; model mengarang promo/ongkir. |
| F | QA menilai rencana, bukan hasil | `agents/review/index.ts` | `runReviewAgent` hanya mengirim `visualDirection` + `voiceOver` dari DB ke LLM. Tidak melihat frame, tidak mengukur waktu. |

Catatan: masalah D (stok bertentangan dengan narasi) sebagian besar **hilang dengan sendirinya** pada mode motion-first karena visual dibangun dari template, bukan dicari di stok.

### 2.2 Bug di scaffold Remotion (sudah direproduksi; **harus diperbaiki**)

1. `remotion/src/index.ts` berisi JSX tetapi berekstensi `.ts` → bundler gagal (`Unexpected ">"`). **Ganti ke `index.tsx`.**
2. Import `./Video.js` tidak resolve di webpack Remotion (file aslinya `Video.tsx`). Untuk folder `remotion/`, **gunakan import tanpa ekstensi** (`./Video`).
3. `video/renderer/index.ts` `renderWithRemotion` menunjuk `remotion/src/index.ts`; sesuaikan ke `index.tsx`.
4. `remotion/src/Video.tsx` masih scaffold: video asset dirender kotak polos, tidak ada `wordTimings`, tidak ada audio. Interface `TimelineProps` di sana adalah versi legacy (`clips`), bukan `Timeline` v2 (`scenes`).
5. `Dockerfile` tidak memasang Chromium; Remotion butuh browser headless.

### 2.3 Benchmark waktu render Remotion (terukur di sandbox pemilik: 1 vCPU, 4 GB RAM, Remotion 4.x, Chromium 153, `--concurrency=1 --gl=swangle`)

Komposisi uji: 1080×1920, 30 fps, 30 dtk = **900 frame**.

| Ukuran | Hasil |
|---|---|
| Render penuh 900 frame (bundling + encode) | **655,6 dtk** (≈ 11 menit; ≈ 22× durasi video) |
| 100 frame kartu checklist, blur + shadow berat | 98,3 dtk |
| 100 frame kartu checklist sama, **tanpa** blur + shadow | 65,0 dtk (**≈ 34% lebih cepat**) |
| Pembanding kasar FFmpeg (warna solid + `drawtext` + `boxblur`, 900 frame, 1 core) | 30,7 dtk |
| Ukuran file hasil | 4,8 MB |

Catatan kejujuran angka:
- Tiap run 100 frame sudah termasuk overhead bundling + peluncuran browser (perkiraan ±25 dtk), jadi selisih 98,3 vs 65,0 mengecilkan selisih biaya per frame sebenarnya.
- Pembanding FFmpeg itu **sintetis**, bukan jalur render repo yang asli.
- Angka mesin multi-core **belum terukur**. Jangan menyatakan estimasi core-scaling sebagai fakta.
- Unduhan Chromium bawaan Remotion (`remotion.media`) diblokir di sandbox pemilik; dipakai binary dari `@sparticuz/chromium` lewat `--browser-executable`. Di Docker produksi pakai `npx remotion browser ensure` atau paket sistem.

**Implikasi untuk motion-first (baru di v2):**
- Karena seluruh video kini motion, waktu render adalah **bottleneck utama**. Anggap ≈ 20× durasi video pada 1 vCPU sebagai titik awal, dan tugasmu adalah **menurunkannya** lewat aturan performa §4.3, cache per scene, dan concurrency.
- Render **per scene** + **cache berdasarkan hash props+versi template+fps/resolusi**, supaya repair/render ulang hanya menyentuh scene yang berubah.
- Sediakan **mode draft** (skala 0,5 → 540×960) untuk QA/repair/pratinjau cepat; render final penuh hanya setelah lolos.
- `REMOTION_CONCURRENCY` lewat env, default aman rendah (1–2).

### 2.4 Biaya (dari `storage-backups/backup-*.json`, 26 video)

LLM ≈ $0,03–0,04 per video (satu-satunya yang ditagih; naskah dengan Sonnet ≈ setengahnya). Piper $0, stok Pexels/Pixabay tidak ditagih, render lokal $0. **Batas keras:** rancangan baru tidak boleh menaikkan biaya LLM rata-rata per video lebih dari ≈ $0,02. Penambahan waktu render = biaya komputasi, bukan tagihan penyedia.

---

## 3. FILE YANG WAJIB DIBACA SEBELUM MENGUBAH

```
core/env.ts                         core/validator/schemas.ts
core/orchestrator/run-agent.ts      core/orchestrator/workflow-engine.ts
video/voice-engine/index.ts         video/voice-engine/normalize.ts
video/timeline/index.ts             video/timeline/word-timings.ts
video/renderer/index.ts (732 baris) video/renderer/ass.ts
agents/script/index.ts              agents/production/index.ts
agents/review/index.ts              agents/repair/index.ts
config/prompts/script.v3.txt        config/prompts/production.v3.txt
config/prompts/review.v1.txt        config/workflows.json
core/studio/presets.ts              prisma/schema.prisma
scripts/test-word-timings.ts        scripts/test-subtitle-ass.ts
scripts/render-fixture.ts           PROGRESS.md   README.md
remotion/*
```

Kontrak yang **tidak boleh berubah** tanpa alasan tertulis: `WordTiming { word, startMs, endMs }` (scene-relatif), bentuk `Timeline`/`TimelineScene` (boleh **ditambah** field opsional), dan alur `preset → renderConfig`.

---

## 4. ATURAN DESAIN LINTAS FASE

### 4.1 Timing & teks
- **Audio = master clock.** Durasi scene = durasi WAV ter-trim + gap kecil yang konsisten. Kata dijadwalkan pada rentang **suara**, bukan rentang scene.
- **Satu layer teks dominan per waktu.** Subtitle + overlay list/kartu tidak boleh menempati area yang sama pada saat yang sama.
- **Overlay dijadwalkan dari cue (frasa pemicu)**, bukan pecahan durasi. Cue tidak ketemu → log peringatan + fallback proporsional pada rentang suara + tandai `cueMissing` untuk QA. Jangan diam-diam.

### 4.2 Konten & validasi
- **Tidak ada angka/klaim/penawaran karangan.** CTA berjenis penawaran (promo, diskon, ongkir, kode, harga) hanya bila `brief` menyediakan `offerId`.
- **Semua props template divalidasi zod** di satu tempat bersama (backend dan Remotion mengimpor skema yang sama). LLM tidak menghasilkan layout bebas; hanya memilih template + mengisi props terbatas.
- **Angka/teks di UI mockup harus datang dari brief atau naskah**, bukan dikarang. Bila brief tidak menyediakan data (mis. harga), template memakai placeholder netral yang jelas (mis. "•••"), bukan angka palsu.
- **Deterministik dulu, LLM kemudian.**

### 4.3 Aturan performa template (wajib ditulis di `remotion/README.md`)
> Catatan 2026-10-13: ringkasan turunan "hanya transform/opacity" dilonggarkan — animasi path/Lottie pada
> ikon kecil boleh (lihat `docs/motion-audit.md` §2). Larangan efek mahal di bawah ini tetap berlaku.
- **Dilarang**: `backdropFilter`, `box-shadow` besar/berlapis, filter SVG runtime (`feTurbulence`, blur besar), `filter: blur()` pada elemen besar.
- **Pakai**: latar semi-transparan solid, bayangan tipis 1 lapis atau bayangan yang dibakar ke gambar, transform/opacity untuk animasi (bukan layout).
- **Efek halftone/grain**: **prapenerapan pada aset gambar**, bukan filter runtime.
- Gambar/font dimuat lokal (tanpa jaringan saat render); font di-bundle di `remotion/public/fonts/` (mis. sans + serif italic; pilih font berlisensi terbuka dan catat lisensinya di README).
- Jumlah elemen animasi per frame dijaga kecil; hindari ratusan `<span>` per frame.

### 4.4 Kanvas 9:16 & aset maskot
- **Safe area** (konstanta bersama, mis. `remotion/src/design/safe-area.ts`): sisakan margin atas ≈ 250 px dan bawah ≈ 380 px dari UI platform (tunggu tuning; jadikan konstanta yang mudah diubah), margin samping ≈ 64 px. Subtitle dan konten utama berada di dalam safe area.
- **Maskot dibuat oleh kode, tapi jujur soal batasnya.** Agent membuat maskot bawaan `DefaultMascot` sebagai **karakter 2D vektor orisinal** (SVG murni), bukan karakter 3D halftone seperti referensi dan bukan tiruan karakter referensi. Detail di Fase 3.
- **Sumber maskot, urutan prioritas:** (1) aset buatan pemilik bila ada `assets/mascot/manifest.json` + PNG transparan; (2) `DefaultMascot` bawaan; (3) `mascot: off` → tidak dirender. Layout harus tetap rapi pada ketiganya.
- Maskot tidak boleh menutupi teks/subtitle: posisinya (kiri-bawah, kanan-bawah, tengah-bawah) ditentukan per template di dalam safe area.
- **Di luar lingkup:** memanggil API generator gambar untuk membuat maskot (biaya, kunci API, dan konsistensi antar pose tidak terjamin). Bila pemilik ingin karakter 3D/halftone, itu dibuat di luar repo dan dimasukkan lewat jalur (1).

---

## 5. RENCANA KERJA (berfase, dengan gerbang lulus)

### FASE 0 — Fondasi timing dari audio nyata *(prioritas tertinggi)*

**Perubahan:**
1. `video/voice-engine/index.ts`: setelah Piper menulis WAV, jalankan `ffmpeg silenceremove` (awal + akhir) ke WAV baru; pakai WAV ter-trim untuk semua langkah berikutnya. Ambang awal yang disarankan: `-45dB`, `start_silence=0.05`, `stop_silence=0.12` (**verifikasi** pada 3+ WAV di `storage/voice` atau `voice-compare/`; jangan memangkas huruf akhir kata).
2. `core/env.ts`: `SCENE_TAIL_GAP_S` default 0.5 → **0.15** (tetap bisa di-override env).
3. `video/timeline/aligner.ts` (baru), abstraksi `WordAligner`:
   - `heuristic-trimmed` (**default, tanpa dependensi baru**): pakai `computeWordTimings` yang ada, tapi pada **durasi WAV ter-trim (bukan `sceneDurS`)**, ditambah jeda di tanda baca.
   - `whisper` (**opsional**, env `WORD_ALIGNER=whisper`): `faster-whisper`/`whisper-timestamped` (`word_timestamps=True`, `language=id`) per scene, petakan kata ASR ke kata naskah (fuzzy, normalisasi huruf/angka); kata tak terpetakan → interpolasi. Binary/model tak ada → **fallback otomatis** ke `heuristic-trimmed` + log. Tanpa dependensi wajib di `package.json`; dokumentasikan instalasi di README dan target Docker opsional.
4. `video/timeline/index.ts`: ganti `computeWordTimings(scene.voiceOver, sceneDurS * 1000)` dengan aligner; simpan `voiceStartMs`/`voiceEndMs` sebagai field **opsional** pada `TimelineScene`.
5. `video/qa/timeline-lint.ts` (baru, **murni, tanpa LLM**): `lintTimeline(timeline): LintIssue[]` dengan aturan `DEAD_AIR` (hening tak terencana > 0,4 dtk), `OVERLAY_BEFORE_CUE`, `TEXT_OVERLAP`, `CUE_MISSING`, `SCENE_TOO_SHORT`. Bentuk `{code, sceneIndex, tSecond, message, severity}`.

**Gerbang lulus Fase 0:**
- `scripts/test-word-timings.ts` dan `scripts/test-subtitle-ass.ts` lama **tetap lulus**; tambah `scripts/test-aligner.ts` dan `scripts/test-timeline-lint.ts` (termasuk: kata pertama tidak boleh mulai sebelum `voiceStartMs`, kata terakhir tidak boleh melewati `voiceEndMs`, dead air fixture turun signifikan).
- Ukur dan **tampilkan** dead air sebelum vs sesudah pada satu fixture. Target: total jeda tak terencana ≤ 1,0 dtk untuk video ±25 dtk (sebelumnya ≈ 4 dtk).

### FASE 1 — Cue + brief/CTA berbasis data

**Perubahan:**
1. `video/timeline/cues.ts` (baru): `cueStart(words, cue): number | null` (huruf kecil, hapus tanda baca, cocok prefiks ≥ 4 huruf per token, urutan berurutan; `null` bila tidak ketemu).
2. `video/renderer/ass.ts` → `cardEvents`: item list dijadwalkan dari `cueStart`; item lama diredupkan saat item baru masuk; hormati satu layer teks dominan. Perilaku lama (tanpa cue) tetap sama persis (`card.items` sebagai `string[]` tetap valid; tambah `items: Array<string | {text, cue?}>` kompatibel mundur).
3. `core/validator/schemas.ts`: tambah `BriefSchema` (opsional; job lama tanpa brief tetap jalan):
   ```ts
   BriefSchema = z.object({
     audience: z.string().min(1),
     singleMessage: z.string().min(1),
     cta: z.object({
       type: z.enum(["save","follow","comment","link","offer"]),
       text: z.string().min(1),
       offerId: z.string().optional(),
     }),
     brand: z.object({ name: z.string(), accent: z.string().optional() }).optional(),
   })
   ```
   `validateCtaAgainstBrief` (deterministik): tolak `type:"offer"` tanpa `offerId`; tolak kata penawaran (promo, diskon, gratis ongkir, kode, potongan, harga) di teks CTA bila tak ada `offerId`; tolak CTA yang tak selaras dengan `cta.type`.
4. Prisma: simpan `brief` sebagai kolom JSON opsional di `video_jobs` lewat **migrasi baru** (jangan edit migrasi lama). API/Studio: field brief opsional; tanpa brief → CTA bawaan aman bertipe `save`/`follow` yang dibangun dari topik (**bukan** dikarang LLM).
5. `config/prompts/script.v4.txt` (baru, v3 tetap): sebut CTA eksplisit, masukkan `{{cta}}` dari brief sebagai **instruksi keras** ("CTA harus: …; dilarang menyebut promo/harga/ongkir/kode"), hook menyebut masalah spesifik. Naikkan `WORKFLOW_VERSION` dan `SCHEMA_VERSION` sesuai aturan repo; catat di `PROGRESS.md`.

**Gerbang lulus Fase 1:**
- `scripts/test-cta-validator.ts` (kasus tolak/terima, termasuk "Ketik MAU… promo ongkir hari ini" tanpa `offerId` → ditolak) dan `scripts/test-cues.ts` (ditemukan/tidak, urutan, tanda baca, angka).
- Pada fixture: frame tepat sebelum cue, item list **tidak** terlihat; sesudah cue, terlihat (boleh via event ASS/timeline).

### FASE 2 — Fondasi Remotion & sistem desain *(baru di v2)*

**Perubahan:**
1. Perbaiki scaffold (§2.2): `index.tsx`, import tanpa `.js`, path di `renderer/index.ts`, `Video.tsx` mengikuti `Timeline` v2 (`scenes`, `wordTimings`, audio).
2. `remotion/src/design/`:
   - **Design tokens**: tiga tema (`light`, `accent`, `dark`) berisi warna latar/teks/aksen; aksen dari `brand.accent` bila ada, jika tidak pakai default netral.
   - **Tipografi**: pasangan sans + serif italic (untuk `emphasis`), skala ukuran untuk 1080×1920.
   - Konstanta **safe area** (§4.4), `HudLabel` (teks mono kecil pojok/kartu), `MascotSlot` (opsional, §4.4).
   - `SceneTransition`: 2–3 transisi murah (geser/wipe/fade, hanya transform/opacity), dipilih deterministik dari tipe scene, bukan LLM.
3. `remotion/src/templates/schema.ts`: satu sumber zod untuk semua props template (diimpor backend dan Remotion). Tambah `MotionTemplateId`.
4. `remotion/README.md`: aturan performa §4.3, cara menambah template, cara menjalankan bench.
5. Dockerfile: target opsional untuk render-worker (dependensi Chromium + `npm ci` di `remotion/`). Jangan menaikkan ukuran image `api`/`agent-worker` bila tidak perlu.
6. Env di `core/env.ts` dan `.env.example`: `REMOTION_BROWSER_EXECUTABLE`, `REMOTION_CONCURRENCY`, `REMOTION_TIMEOUT_S`, `REMOTION_DRAFT_SCALE` (default 0.5).

**Gerbang lulus Fase 2:**
- `cd remotion && npx tsc --noEmit` bersih; `npx remotion render` berhasil untuk satu komposisi uji (mis. `kinetic_text` sederhana) dengan tema `light` dan `dark`.
- Tes `scripts/test-motion-schema.ts`: skema zod menolak props liar, menerima props valid, dan diimpor identik oleh backend.

### FASE 3 — Template motion-first & integrasi render

**Template (semua membaca `wordTimings` + cue; semua props via zod bersama; semua mematuhi §4.3 dan safe area):**

*Wajib jadi (bukan kerangka):*
- `kinetic_text` — kata muncul saat diucapkan; kata `emphasis` tampil serif miring + warna aksen. Untuk scene hook.
- `phone_mock` — bingkai HP (CSS/SVG sederhana, tanpa filter berat) berisi layar UI dari props terbatas: header, 2–4 baris item (teks + tag), tombol aksi; kursor animasi yang bergerak ke tombol pada cue. Untuk scene demo/solusi.
- `ui_cards` — 1–3 kartu bergaya dashboard: judul + `HudLabel`, daftar item, satu angka besar **hanya bila datang dari brief/naskah**, tanpa angka karangan. Untuk scene manfaat.
- `checklist` — item tercentang bertahap sesuai cue, dengan tombol "Simpan". Untuk scene poin-poin.
- `cta_card` (`brand_end`) — ringkasan ≤ 3 poin + CTA dari brief + wordmark `brand.name` serif besar + tagline + tombol; tema `light` atau `dark`.

*Opsional (kerangka + TODO bila waktu habis; jangan setengah jadi):* `before_after`, `stat_counter`.

**Maskot bawaan (`remotion/src/mascot/`), wajib jadi:**
- `DefaultMascot.tsx`: karakter setengah badan, kepala bulat + rambut bentuk sederhana, warna dari token tema (aksen dari `brand.accent` bila ada). **SVG murni**: bentuk dasar + gradien linear sederhana; tanpa `filter`, blur, atau shadow (§4.3).
- Pose berbasis data (konfigurasi sudut lengan + ekspresi), bukan gambar terpisah: `idle`, `wave`, `point`, `thumbsup`, `think`; ekspresi `neutral`, `happy`, `surprised`. Perpindahan pose diinterpolasi antar konfigurasi (`interpolate`/`spring`).
- Animasi murah (transform saja): naik-turun halus, kedip berkala, masuk dengan geser+fade.
- **Lip-sync sederhana** dari `wordTimings`: mulut membuka saat ada kata aktif, menutup saat jeda (2–3 bentuk mulut, tanpa fonem).
- Pemilihan pose deterministik dari tipe template (mis. hook→`wave`, demo→`point`, manfaat→`happy`, penutup→`thumbsup`); production v4 boleh memilih dari enum pose terbatas, tervalidasi zod.
- Prioritas sumber §4.4; loader `assets/mascot/manifest.json` untuk aset PNG buatan pemilik (format manifest: nama pose → file, ditulis di `remotion/README.md`).
- Tulis di README: maskot bawaan sengaja sederhana dan hasilnya tampak "flat"; untuk tampilan 3D/halftone gunakan jalur aset pemilik.

**Alur & pemilihan template:**
- Tambah `sceneType: "motion"` ke `TimelineScene` (bersama `"broll" | "stat" | "list" | "textcard"`), plus `motion?: { template: MotionTemplateId; props: unknown; theme?: "light"|"accent"|"dark"; mascotPose?: string }`.
- `config/prompts/production.v4.txt` + skema production v4 (baru; v3 tetap): LLM hanya memilih `template` + `props` yang lolos zod. Panduan urutan default (bukan aturan keras): hook → `kinetic_text`; demo → `phone_mock`; manfaat → `ui_cards`/`checklist`; penutup → `cta_card`. Tema berselang-seling secara deterministik agar ada "ganti suasana" seperti referensi. Tanpa v4, keluaran lama tetap valid.

**Integrasi render (flag `RENDERER=ffmpeg|hybrid|motion`, **default `ffmpeg`**):**
- `ffmpeg`: perilaku lama, tidak berubah.
- `hybrid`: b-roll lewat FFmpeg, scene `motion` lewat Remotion.
- `motion`: semua scene motion lewat Remotion; scene b-roll (bila ada) tetap FFmpeg.
- Remotion dirender **per scene** menjadi segmen video (tanpa audio), lalu FFmpeg menyambung + mux audio master + musik. Kontrak: durasi segmen = durasi scene ±1 frame (verifikasi `ffprobe`).
- Cache: hash(props + versi template + fps/resolusi/skala) → `storage/renders/<job>/motion/`.
- Mode draft (`REMOTION_DRAFT_SCALE`) untuk pratinjau/repair cepat.
- Kegagalan Remotion (browser tak ada, timeout) → **fallback otomatis** ke kartu FFmpeg yang ada + log jelas; job tidak gagal.
- Subtitle karaoke ASS tetap dibakar oleh FFmpeg pada tahap akhir kecuali template motion sudah menampilkan teksnya sendiri (hindari teks ganda; aturan satu layer teks dominan §4.1).

**Gerbang lulus Fase 3:**
- `scripts/bench-remotion.ts` (atau `remotion/bench.sh`) mencetak waktu render **per template** dan total untuk satu video contoh ±25 dtk pada mesinmu; **laporkan angka baru** dan bandingkan dengan baseline §2.3 (≈ 22× durasi). Sebutkan konfigurasi (vCPU, concurrency, browser).
- Hasilkan `samples/contact-sheet.png` (FFmpeg `tile`) berisi 1 frame tengah tiap template × tema, **dengan dan tanpa maskot**, agar pemilik bisa menilai tampilan dengan cepat.
- `scripts/test-mascot-layout.ts`: bounding box maskot tidak beririsan dengan zona subtitle maupun konten utama pada tiap template/posisi, dan seluruhnya berada di dalam safe area.
- Benchmark tambahan: waktu render satu scene **dengan vs tanpa** maskot; laporkan selisihnya (tujuannya menunjukkan maskot tidak mahal).
- Verifikasi: item/checklist pada template **tidak** terlihat sebelum cue dan terlihat sesudahnya (cek frame atau props hasil jadwal).
- `RENDERER=ffmpeg` (default) berfungsi identik dengan sebelum perubahan (jalankan `scripts/render-fixture.ts` sebelum & sesudah, bandingkan metadata `ffprobe`).
- Bila Chromium tak bisa diunduh di lingkunganmu, pakai `--browser-executable` (mis. `@sparticuz/chromium`) dan katakan di laporan.

### FASE 4 — QA berbasis hasil render (murah, dibatasi)

1. `agents/review/index.ts`: sertakan **hasil `lintTimeline`** dalam input `review`. Isu severity tinggi memaksa `NEEDS_REPAIR` **tanpa** menunggu LLM.
2. `mustShow`/`mustAvoid` per beat pada production v4 (opsional) untuk scene b-roll ("HP aja" → show: handphone; avoid: kamera profesional, kru). Untuk scene motion, cek deterministik: semua props lolos zod dan tidak ada teks di luar safe area.
3. **Opsional & dibatasi** (`REVIEW_VISION=on`, default off): 1 frame tengah per scene b-roll yang dicurigai (`isNeutralFallback` / `matchLevel` rendah), kirim ke model vision ekonomis (Gemini Flash) untuk mencocokkan `mustAvoid`. ≤ 4 frame per video; catat biaya di `cost_events`. Gagal → pakai template motion, bukan stok acak.
4. Repair hanya untuk scene yang gagal; hormati `sceneRepairLimit`; render ulang hanya scene tersebut (cache §2.3).

**Gerbang lulus Fase 4:** `scripts/test-review-lint.ts` (video dengan `TEXT_OVERLAP`/`OVERLAY_BEFORE_CUE` tidak bisa `APPROVED`); biaya LLM tambahan per video tercatat dan ≤ batas §2.4.

---

## 6. DEFINISI SELESAI

- [ ] Semua tes lama dan baru lulus; tampilkan ringkasan `N/N` tiap skrip.
- [ ] `npm run typecheck` bersih (root) dan `tsc --noEmit` bersih di `remotion/`.
- [ ] `npm run build` bersih.
- [ ] Bukti dead air sebelum vs sesudah (angka).
- [ ] Bukti "sebelum cue" vs "sesudah cue" (frame atau event ASS).
- [ ] Benchmark render per template (angka nyata dari mesinmu).
- [ ] `samples/contact-sheet.png` (frame tiap template × tema, dengan/tanpa maskot) untuk penilaian visual.
- [ ] `docs/RUNBOOK-OPENCODE.md`: urutan perintah untuk menjalankan sendiri (setup env, migrasi Prisma, menyalakan tiap flag/`RENDERER`, memakai maskot bawaan atau aset PNG sendiri, cara melihat log tiap fase, apa yang diharapkan muncul, dan tabel "belum teruji di lingkungan agent").
- [ ] `PROGRESS.md` diperbarui per fase (perubahan, file, tes, versi dinaikkan atau tidak beserta alasan).
- [ ] `.env` / `.env.local` tidak ikut commit (cek `git status`/`.gitignore`); `.env.example` mutakhir.
- [ ] Commit per fase sudah dibuat; tidak ada `node_modules/`, `dist/`, atau video/PNG besar di root (contoh di `samples/`).

---

## 7. FORMAT LAPORAN AKHIR (singkat, di chat)

1. **Ringkasan per fase** (lulus/tidak, satu-dua kalimat).
2. **Daftar file berubah/baru** (per fase).
3. **Bukti**: cuplikan output tes dan angka pengukuran.
4. **Belum teruji / risiko** (jujur; mis. whisper, Docker Chromium, multi-core, tampilan template di layar HP nyata, aset maskot).
5. **Langkah pertamaku setelah ini** (3–5 perintah).

Bila ada keputusan yang mengubah kontrak (§3), berhenti dan tanyakan; untuk yang lain, pilih opsi paling aman, tulis asumsinya, dan lanjut.
