# remotion/ — Fondasi render motion-first (PROMPT-v2)

Proyek Remotion terpisah dari root workspace: dipasang dan dijalankan dari
folder ini (`npm install` di sini), karena menarik runtime Chromium yang
tidak dibutuhkan image api/agent-worker. Jalur render default repo TETAP
FFmpeg (`RENDERER=ffmpeg`); Fase 3 menambahkan jalur `RENDERER=hybrid|motion`
(scene motion lewat Remotion per-scene + cache, b-roll tetap FFmpeg).

## Status Fase 3 (template motion-first + integrasi render)

- **5 template wajib** di `src/templates/`: `KineticText` (kata muncul saat
  diucapkan; emphasis serif italic + aksen), `PhoneMock` (bingkai HP + baris
  UI + kursor bergerak ke tombol pada cue), `UiCards` (1-3 kartu dashboard +
  HudLabel; angka besar hanya dari naskah), `Checklist` (item tersembunyi
  sebelum cue, tercentang tepat saat cue), `CtaCard` (wordmark serif + tagline
  + poin + CTA dari brief). Template opsional `before_after`/`stat_counter`
  sengaja TIDAK terdaftar di registry (null + TODO — bukan setengah jadi).
- **Penjadwalan cue satu sumber**: `src/templates/schedule.ts` memakai
  `cueStart` yang SAMA dengan jalur ASS — item tidak terlihat sebelum frasa
  pemicunya diucapkan; cue tidak ketemu -> fallback proporsional pada rentang
  suara + penanda `cueMissing` (diuji `scripts/test-motion-schedule.ts`).
- **Maskot** di `src/mascot/`: `DefaultMascot` = karakter 2D VEKTOR ORISINAL
  buatan kode ("kacang Vikey": kepala bulat + jambul daun, SVG murni + gradien
  linear sederhana, TANPA filter/blur/shadow). Pose berbasis data
  (idle/wave/point/thumbsup/think, sudut lengan diinterpolasi spring),
  ekspresi (neutral/happy/surprised), kedip periodik, bob halus, masuk geser+
  fade, dan lip-sync sederhana dari wordTimings (mulut buka saat kata aktif).
  **Sengaja sederhana/flat**: untuk tampilan 3D/halftone gunakan jalur aset
  pemilik di bawah — bukan meniru karakter referensi.
- **Prioritas sumber maskot (§4.4)**: (1) aset pemilik — isi
  `src/mascot/manifest.json` (`{"poses": {"wave": "wave.png", ...}}`) dan
  letakkan PNG transparan di `public/mascot/`; (2) `DefaultMascot`; (3)
  `mascot: false` pada spec -> tidak dirender. Posisi per template ada di
  `src/design/mascot-layout.ts` (satu sumber dengan
  `scripts/test-mascot-layout.ts`: maskot selalu di dalam safe area dan tidak
  pernah menutupi konten/zona subtitle).
- **Integrasi render**: `RENDERER=hybrid|motion` -> scene motion dirender
  PER SCENE lewat komposisi `MotionScene` (durasi via `calculateMetadata`;
  segmen video-only, audio di-mux FFmpeg; kontrak durasi ±1 frame diuji),
  scene lain tetap FFmpeg, perakitan final lewat helper yang sama dengan
  jalur lama. Cache segmen: `storage/renders/<job>/motion/<hash>.mp4`
  (hash = MOTION_SCHEMA_VERSION + spec + aksen + fps/resolusi/skala).
  Kegagalan Remotion (browser tak ada/timeout) -> fallback kartu FFmpeg per
  scene + log jelas; job tidak gagal. Black-frame guard hanya di jalur FFmpeg
  (tema `dark` motion memang nyaris hitam, bukan frame kosong).
- **Draft mode**: `RENDER_MOTION_DRAFT=true` -> segmen dirender pada
  `REMOTION_DRAFT_SCALE` (default 0.5 -> 540x960).
- **Font bundel lokal** (`public/fonts/`, dimuat `src/design/fonts.ts` via
  `delayRender`): Inter 700 (sans), Playfair Display 700 Italic (serif
  emphasis/wordmark), JetBrains Mono 400 (HUD) — semuanya SIL OFL 1.1;
  render tidak bergantung jaringan/font OS.

## Status Fase 2 (fondasi)

- Scaffold diperbaiki: entry `src/index.tsx` (JSX; `.ts` lama mematahkan
  bundler), semua import di folder ini **tanpa ekstensi** (`./Video`, bukan
  `./Video.js`), `video/renderer/index.ts` menunjuk `index.tsx`.
- `src/Video.tsx` mengikuti `Timeline` v2 (`scenes`, `wordTimings`,
  `voiceStartMs/voiceEndMs`, audio per scene). Tipe mirror di
  `src/timeline-types.ts` — sengaja mirror, karena modul timeline backend
  menarik prisma ke bundel Remotion.
- Sistem desain di `src/design/` (tokens 3 tema, tipografi, safe area,
  `HudLabel`, `MascotSlot`, `SceneTransition`).
- Skema zod props template **satu sumber** di `src/templates/schema.ts` —
  diimpor identik backend (`../remotion/src/templates/schema.js`) dan
  Remotion. LLM hanya memilih template + mengisi props; props luar skema
  ditolak (`.strict()`).
- Komposisi uji gerbang: `MotionTest` (kinetic_text sederhana).

## Perintah penting

```bash
cd remotion
npm install
npx tsc --noEmit                       # typecheck gerbang (harus bersih)
npx remotion browser ensure            # unduh Chrome Headless Shell (sekali)

# Komposisi uji (gerbang Fase 2):
npm run render:test:light
npm run render:test:dark
# atau manual:
npx remotion render src/index.tsx MotionTest out/motion-test-dark.mp4 \
  --props=props/motion-test-dark.json --codec=h264

# Studio pratinjau interaktif:
npm run preview
```

### Browser headless

1. **Default**: biarkan Remotion mengunduh Chrome Headless Shell
   (`npx remotion browser ensure`). Di mesin owner/network terbuka ini
   berhasil (Remotion 4.0.530, shell 113 MB).
2. **Bila unduhan diblokir** (mis. sandbox), pakai browser sistem:
   - flag CLI: `--browser-executable=<path>`
   - atau env: `REMOTION_BROWSER_EXECUTABLE=<path>` (dibaca `core/env.ts`)
   - Windows dev: `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`
   - Docker target `render-worker`: `/usr/bin/chromium` (paket sistem, sudah
     di-set ENV di Dockerfile).
3. Docker produksi (target `render-worker`, opsional):
   `docker build --target render-worker -t vikey-render-worker .`

Env render (`core/env.ts` + `.env.example`): `REMOTION_BROWSER_EXECUTABLE`,
`REMOTION_CONCURRENCY` (default 1, aman 1 vCPU), `REMOTION_TIMEOUT_S`
(default 300), `REMOTION_DRAFT_SCALE` (default 0.5 → draft 540x960).

## Aturan performa template (WAJIB — baseline §2.3: render ≈ 22x durasi di 1 vCPU)

Render motion adalah bottleneck utama. Aturan berikut tidak boleh dilanggar
template baru:

**Dilarang:**
- `backdropFilter` (blur latar) — sangat mahal per frame.
- `box-shadow` besar/berlapis.
- Filter SVG runtime (`feTurbulence`, blur besar), `filter: blur()` pada
  elemen besar.
- Ratusan `<span>`/elemen animasi per frame.

**Pakai:**
- Latar semi-transparan **solid** untuk kartu (bukan blur).
- Bayangan tipis 1 lapis, atau bayangan yang dibakar ke aset gambar.
- Animasi lewat **transform/opacity** saja (bukan layout: hindari mengubah
  width/height/top/left per frame).
- Efek halftone/grain: **praproses ke aset gambar**, bukan filter runtime.
- Gambar/font dimuat **lokal** (tanpa jaringan saat render).

### Font

Ter-bundle lokal sejak Fase 3 (`public/fonts/`, OFL): Inter 700, Playfair
Display 700 Italic, JetBrains Mono 400 — dimuat `src/design/fonts.ts`
(`delayRender` menahan frame pertama sampai siap). Fallback stack sistem
tetap ada di `src/design/typography.ts` untuk keamanan.

## Safe area 9:16 (`src/design/safe-area.ts`)

- Atas 250 px, bawah 380 px, samping 64 px (px desain 1080x1920).
- Semua konten/subtitle/maskot WAJIB di dalam safe area (tuning setelah cek
  HP nyata cukup mengubah konstanta, bukan template).
- Bungkus konten dengan `<AbsoluteFill style={safeAreaInsetStyle()}>`.

## Cara menambah template (Fase 3)

1. **Skema dulu** di `src/templates/schema.ts`: props `.strict()`, batas
   panjang/jumlah yang masuk akal, angka/teks HANYA dari brief/naskah
   (placeholder jelas seperti "•••" bila data tidak ada). Tambah id ke
   `MOTION_TEMPLATE_IDS`. Naikkan `MOTION_SCHEMA_VERSION` bila bentuk lama
   berubah (cache per-scene basi).
2. **Komponen** di `src/templates/<Nama>.tsx`: props = hasil zod + `theme`
   (hasil `resolveTheme`) + `wordTimings` (audio master clock). Animasi
   `transform/opacity`; patuhi safe area; tanpa item dari §"Dilarang".
3. **Daftar** di `src/templates/registry.tsx` — template belum siap
   dikembalikan `null` (jujur), JANGAN placeholder palsu.
4. **Bukti**: render via `MotionTest`-style composition atau
   `npx remotion render`, lalu masukkan ke bench (§ bawah) dan contact sheet
   (Fase 3).

## Cara menjalankan bench

```bash
# Benchmark per template (± maskot) + video contoh 25 dtk:
npx tsx scripts/bench-remotion.ts

# Contact sheet 30 tile (5 template x 3 tema x on/off maskot):
npx tsx scripts/motion-contact-sheet.ts   # -> samples/contact-sheet.png
```

Angka mesin pemilik (Fase 3, i5-1335U 12 thread, concurrency=1, Chrome
Headless Shell): scene 3 dtk ≈ 15–20 dtk per run (termasuk bundling);
video 25 dtk penuh = 100,3 dtk ≈ 4,0x durasi video. Baseline §2.3 (1 vCPU,
Chromium 153, swangle): 22x durasi. Maskot menambah ≈ 6% rata-rata.

## Catatan versi

- Remotion/`@remotion/cli` ^4.0.190 → terpasang **4.0.530**. File
  `@remotion/cli/tsconfig.json` tidak lagi disertakan di versi ini, jadi
  `tsconfig.json` di folder ini kini berdiri sendiri (tidak `extends`).
- zod di folder ini sengaja **3.x** (sejajar root workspace ^3.23.8) supaya
  file `src/templates/schema.ts` dievaluasi dengan keluarga API yang sama
  oleh backend dan Remotion. `npx remotion versions` mencetak peringatan
  bahwa ia "ingin" zod 4.5.4 untuk `@remotion/zod-types` — modul itu tidak
  kita pakai, peringatan aman diabaikan (didokumentasikan di sini supaya
  tidak dikira error).

## Catatan audio

Segmen Remotion dirender **video-only**; audio master (narasi + musik)
disambung & di-mux oleh FFmpeg di tahap akhir (kontrak Fase 3). Elemen
`<Audio>` di `Video.tsx` hanya aktif bila `voiceOverPath` tersedia untuk
pratinjau; render per-scene produksi tidak memakainya.
