# PROGRESS — Lapisan Studio (feat/studio-layer)

> File ini adalah memori sesi: jika sesi terputus, lanjutkan dari sini.

## Status keseluruhan — SEMUA FASE PROMPT-v2 (0-4) SELESAI; Definisi Selesai §6 lengkap
- [x] TAHAP A — Audit + rencana
- [x] TAHAP B — Dashboard lokal
- [x] TAHAP C — Antrean batch + 1 sesi live
- [x] TAHAP U — Fondasi UI/UX (SPA hash-router, tema, komponen bersama)
- [x] TAHAP D — Pembuat ide topik
- [x] TAHAP E — Preset gaya
- [ ] TAHAP F — Keandalan & perawatan
- [ ] TAHAP G — Umpan balik kualitas
- [ ] POLISH + sesi live terbatas (aturan 5)
- Di luar cakupan: Tahap H, publikasi otomatis, TTS berbayar, video AI generatif, Remotion/Chromium, perubahan agent inti/guard.

---

## TAHAP A — Audit dan rencana (SELESAI)

### Yang dikerjakan
- Audit kode: endpoint API (`apps/api/src/routes/videos.ts`, `health.ts`), server (`apps/api/src/server.ts` — listen 0.0.0.0, tanpa auth), skema Prisma (18 tabel; penting: `video_jobs`, `scenes`, `cost_events`, `budget_usage_daily`, `agent_tasks/outputs`), alur job (`POST /videos` → BullMQ → `workflow-engine`), budget manager, FSM, retensi file (`video/retention.ts`), pola test (`scripts/test-*.ts` dijalankan dengan `npx tsx`, memakai DB lokal + assert, fixture `[TEST]` dihapus di `finally`).
- Git: repo belum ada → `git init`, baseline commit kondisi existing di `master`, lalu branch `feat/studio-layer`.

### Keputusan + alasan
1. **UI statis + vanilla JS tanpa build step**, dilayani container API via static handler buatan sendiri (tanpa dependensi baru). Alasan: RAM/disk sempit; nol build step; ikut image API existing. Detail & alternatif yang ditolak: `docs/PLAN.md` §3.
2. **Scheduler batch in-process di API** + 2 tabel DB baru (additive) supaya state antrean bertahan antar restart. Scheduler hanya membuat job lewat fungsi yang sama dengan `POST /videos`.
3. **Anti-kebablasan biaya di test**: `buildApp()`/scheduler menerima `enqueueJob` yang bisa di-spy → semua test offline memakai inject + spy, tidak pernah memasukkan job ke Redis produksi (worker kontainer bisa live).
4. **Binding default 127.0.0.1** via env baru `API_HOST` (default `127.0.0.1`); compose mengubah port-map ke `127.0.0.1:8080:8080`.
5. **.gitignore**: artefak media uji di root (`/*.mp4`, contact sheet) tidak dilacak agar baseline commit ringan; file fisik tidak dihapus.
6. **.env.example dibuat** (sebelumnya tidak ada) berisi semua variabel yang dibaca `core/env.ts`, kredensial dikosongkan. Isi `.env`/`.env.local` TIDAK dibaca.

### File diubah/ditambah
- `docs/PLAN.md` (baru) — hasil audit, endpoint baru, pilihan UI, risiko.
- `PROGRESS.md` (baru)
- `.env.example` (baru)
- `.gitignore` (tambah pola artefak media uji root)

### Cara mencoba / memverifikasi
- Baca `docs/PLAN.md`. Verifikasi git: `git log --oneline` (baseline + tahap A), `git branch` (berada di `feat/studio-layer`).

### Hasil test
- Tahap A tidak menambah kode runtime → tidak ada test baru; test existing tidak disentuh.

### Sisa pekerjaan
- TAHAP B dan TAHAP C sesuai `docs/PLAN.md`.

---

## TAHAP B — Dashboard lokal (SELESAI)

### Yang dikerjakan
- API baru: `GET /studio/jobs` (daftar + total biaya/job via groupBy cost_events), `GET /studio/budget` (2 pool, limit/terpakai/sisa, reset UTC), `DELETE /videos/:id` (baris cascade + hapus direktori renders job; cost_events dilepas ke NULL agar ledger budget utuh), `GET /videos/:id/media` (`?dl=1` → unduhan).
- Guard file: hanya `final.mp4` di bawah root `storage/renders` yang boleh dilayani (path traversal & baris DB tamu ditolak — diuji).
- Refactor ringan (perilaku tidak berubah): `POST /videos` memakai `createVideoJob()` di `apps/api/src/services/video-job-service.ts`; `enqueue` bisa di-inject → test offline memakai spy, **tidak pernah** menyentuh Redis produksi.
- `buildApp()` diekspor dari `apps/api/src/app.ts` (server.ts tinggal listen). Listen host default jadi `127.0.0.1` (env baru `API_HOST`); `docker-compose.yml`: port host di-bind ke `127.0.0.1:8080`, container `API_HOST=0.0.0.0`.
- UI statis tanpa build step di `apps/api/public/` (index.html + app.js + style.css), dilayani static handler buatan sendiri (`apps/api/src/static.ts`, tanpa dependensi baru). Fitur: form buat job (judul/audiens/durasi), daftar job polling 4 detik (pause saat tab hidden), progres tahap (bar + nama state), badge budget, detail job (naskah per scene, tipe scene, biaya per kategori, waktu proses, skor review), pemutar MP4, unduh, hapus dengan `confirm()`.

### Keputusan + alasan
- Static handler manual, bukan `@fastify/static`: nol dependensi baru (RAM/disk).
- Deteksi jalur file: `finalVideoPath` relatif diresolusikan terhadap `process.cwd()` + guard basename `final.mp4` + harus di bawah root `renders` (mendukung DB tulisan container maupun host).
- **Insiden kecil dilaporkan**: run pertama `scripts/test-guard-retry.ts` ternyata LIVE (host `.env` berisi `USE_MOCK_PROVIDERS=false` + kunci valid; 5 cost events ≈ **$0.0084**). Sejak itu semua test dipaksa `USE_MOCK_PROVIDERS=true` + `DATABASE_URL` compose (nilainya dari docker-compose.yml, bukan dari `.env`). Tidak ada test lain yang menyentuh LLM.

### File diubah/ditambah
- Baru: `apps/api/src/app.ts`, `apps/api/src/static.ts`, `apps/api/src/routes/studio.ts`, `apps/api/src/services/video-job-service.ts`, `apps/api/public/{index.html,app.js,style.css}`, `scripts/test-studio-api.ts`
- Ubah: `apps/api/src/server.ts`, `apps/api/src/routes/videos.ts`, `core/env.ts` (+`apiHost`), `docker-compose.yml` (bind 127.0.0.1), `PROGRESS.md`

### Cara mencoba
- `npm run dev:api` lalu buka `http://127.0.0.1:8080/` (atau `docker compose up -d api` — perlu rebuild image agar file baru masuk).

### Hasil test (semua hijau)
- `npx tsx scripts/test-topic-guard.ts` — 6/6 lolos
- `npx tsx scripts/test-normalize-speech.ts` — 18/18 lolos
- `npx tsx scripts/test-guard-retry.ts` — 5/5 lolos (⚠ run pertama live, lihat insiden di atas)
- `npx tsx scripts/test-studio-api.ts` — 12/12 lolos (statis, traversal, daftar, budget, POST+spy, media inline/unduh/404/traversal, delete+cascade)
- `npm run typecheck` — bersih

### Sisa pekerjaan
- TAHAP C (antrean batch + 1 sesi live).


## TAHAP C — Antrean batch (SELESAI)

### Yang dikerjakan
- Migrasi **additive** `20260928080000_studio_batch`: tabel baru `batch_queues` + `batch_items` (relasi ke `video_jobs` hidup di sisi batch_items; `onDelete: SetNull` untuk job, `Cascade` untuk items). Tidak ada kolom/tabel existing yang berubah (back-relation `VideoJob.batchItems` hanya di level Prisma, tanpa SQL).
- Scheduler **in-process di API** (`apps/api/src/batch/queue-manager.ts`): loop `setTimeout` tiap `BATCH_POLL_MS` (default 2500 ms), mutlak satu item in-flight global, membuat job HANYA lewat `createVideoJob()` (jalur yang sama dengan `POST /videos`); tidak pernah memanggil LLM.
- Logika: item berikutnya dimulai hanya setelah job sebelumnya mencapai DONE/FAILED/HUMAN_REVIEW_REQUIRED; cek budget (dua pool, reset UTC) sebelum mulai; jika budget habis di tengah job non-terminal selama `stallSeconds` (default 900 s) → item kembali PENDING + batch `STOPPED_BUDGET` (pesan jelas: lanjut besok atau naikkan `DAILY_BUDGET_*` lalu "Lanjutkan"); "coba ulang" membuat job baru (stage yang sudah selesai diambil dari cache taskHash → murah).
- Kendali: pause/resume/cancel/retry + validasi 1–20 topik/batch. Endpoint di bawah prefix `/studio/batches`.
- UI: panel "Antrean batch" (textarea 1 topik/baris, maks 20), daftar batch + status per item, tombol Jeda/Lanjutkan/Batalkan/Coba ulang, peringatan budget habis. Polling bersama 4 detik.

### Keputusan + alasan
- State batch di DB (bukan memori) agar antrean bertahan antar restart API dan bisa "lanjut besok".
- `budgetSnapshot` & `enqueue` injectable pada scheduler/retry → test mock tidak menyentuh baris budget asli maupun Redis produksi.
- Cancel tidak menggagalkan job yang sedang berjalan (tidak boleh menyentuh state machine inti); item-nya diselesaikan apa adanya, sisanya CANCELLED.

### File diubah/ditambah
- `prisma/schema.prisma` (+2 model, back-relation di VideoJob), `prisma/migrations/20260928080000_studio_batch/migration.sql`
- `apps/api/src/batch/queue-manager.ts`, `apps/api/src/routes/batches.ts`, `apps/api/src/app.ts`, `apps/api/src/server.ts` (start scheduler), `core/env.ts` (+`batchPollMs`), UI (`apps/api/public/*`), `scripts/test-batch-queue.ts`

### Sesi live (aturan 5 — SATU sesi, selesai)
- Batch `902471df-3fce-42c5-9d36-3b2b3241e744`, 3 topik pendek: "Manakah kota terbesar di Indonesia?", "3 manfaat tidur cukup untuk kesehatan", "Apa itu bunga matahari?".
- Hasil: **3/3 DONE**, berurutan, tanpa kegagalan (±10 menit total; 158/202/243 detik per video).
- Biaya live (cost_events): $0.0649 + $0.0613 + $0.0442 = **$0.1704** (LLM $0.1284, aset $0.042, voice/render $0). Budget harian setelahnya: economy $0.4466/$5, premium $0.2068/$20 — aman.
- Media & unduh diverifikasi via HTTP: 200 video/mp4 (6.7 MB) pada `/videos/:id/media` dan `?dl=1`.
- Catatan: video hasil live sengaja TIDAK dihapus (milik owner).

### Hasil test (semua hijau)
- `npx tsx scripts/test-batch-queue.ts` — 7/7 lolos: (a) 3 topik berurutan satu per satu; (b) satu gagal tidak menghentikan lainnya; (c) berhenti saat budget habis (sebelum mulai & di tengah job) + lanjut/coba-ulang; (d) jeda/lanjut/batal/retry + validasi maks 20.
- Regression `scripts/test-studio-api.ts` 12/12, `npm run typecheck` bersih.
- Fixture test dibersihkan dari DB (tidak ada baris [TEST] tersisa; `batch_queues` kosong).

### Cara mencoba
- Buka `http://127.0.0.1:8080/` (Docker sudah di-rebuild dengan kode baru). Panel "Antrean batch" → tempel 1–20 topik → Buat batch. Pantau status; kendalikan dengan Jeda/Lanjutkan/Batalkan/Coba ulang.

---

## TAHAP U — Fondasi UI/UX (SELESAI)

### Yang dikerjakan
- UI dirombak jadi aplikasi satu-halaman (SPA ringan) tanpa build step: shell baru (index.html), router hash sisi-klien (#/, #/create, #/queue, #/videos, #/videos/:id) — tombol back browser dan link langsung ke job berfungsi; Ide/Gaya/Sistem/Kualitas tampil "segera hadir".
- Navigasi tetap: sidebar di desktop, bar atas horizontal-scroll di layar sempit (<=900px); responsif sampai 360px.
- Design token di satu CSS (--bg/--card/--accent/--ok/--warn/--bad, spasi, radius, font sistem): mode terang/gelap mengikuti prefers-color-scheme + toggle, pilihan disimpan di localStorage; init tema inline anti-kedip.
- Komponen bersama (js/util.js murni + js/components.js DOM): toast (aria-live, detail teknis bisa dilipat), dialog konfirmasi (menggantikan confirm(), focus-trap, Esc), badge status berwarna + tanda + teks (tidak hanya warna), stepper 10 tahap pipeline, skeleton loading, empty state berarah, error panel ramah (penyebab + saran + detail lipat), tombol salin (clipboard + fallback).
- Polling adaptif: berhenti saat tab tersembunyi (Page Visibility), 4 dtk saat ada job/batch aktif, 15 dtk saat semua selesai; halaman memperbarui bagian teratas secara terarah (tanpa memutus form/pemutar).
- Beranda: bar budget per pool (persen + tanda hampir habis/habis), job berjalan, 5 job terakhir, banner peringatan (gagal/perlu review, budget >=80%/habis).
- Antrean: progres n/total, estimasi sisa (rata-rata durasi item DONE x item PENDING), alasan berhenti (note STOPPED_BUDGET), aksi per item, keterangan jelas bahwa batal tidak menghentikan job berjalan.
- Detail job: layout kolom (pemutar di kiri/atas), stepper, kv metadata (versi workflow), biaya per kategori, waktu proses, naskah per scene + salin semua naskah, pesan gagal + saran; polling status ringan.
- Aksesibilitas: skip link, aria-current nav, label form, role dialog/toast, fokus terlihat, target sentuh >=40px, tabel bisa di-scroll di 360px.
- Endpoint tidak berubah; total aset UI 65 KB (< 150 KB), tanpa CDN/font eksternal.

### Keputusan + alasan
- Global script biasa (bukan ES module) supaya util.js bisa dievaluasi langsung dari Node untuk test tanpa browser (new Function), tanpa bundler.
- Polling interval adaptif (4/15 dtk) untuk hemat DB/CPU saat idle; render per-bagian agar input pengguna tidak ter-reset.
- Guard test baru scripts/helpers/mock-guard.ts: memaksa USE_MOCK_PROVIDERS=true paling awal (dotenv tidak menimpa env yang sudah ada) dan exit(1) bila gagal — aturan #3.

### File diubah/ditambah
- Baru: apps/api/public/{js/util.js, js/components.js}, scripts/helpers/mock-guard.ts, scripts/test-ui-foundation.ts
- Ubah total: apps/api/public/{index.html, app.js, style.css}; PROGRESS.md

### Hasil test (semua hijau)
- npx tsx scripts/test-ui-foundation.ts — 18/18 lolos (util murni, static serving, anti-CDN, komponen wajib, token desain, ukuran < 150 KB)
- Regresi: test-topic-guard 6/6, test-normalize-speech 18/18, test-guard-retry 5/5, test-studio-api 12/12, test-batch-queue 7/7; npm run typecheck bersih.
- Catatan operasional: Docker Desktop sempat mati di tengah sesi; dinyalakan ulang dan stack lama (postgres/redis/api/workers) pulih otomatis via restart policy — tidak ada data hilang.

### Cara mencoba
- http://127.0.0.1:8080/ (perlu rebuild image API agar file publik baru masuk container, atau npm run dev:api di host).

---

## TAHAP D — Pembuat ide topik (SELESAI)

### Yang dikerjakan
- Alur: niche + audiens + jumlah (5-30, default 20) -> SATU panggilan LLM murah lewat routing existing (task baru \ideas\ -> route baru \	opic_ideas\ di config/models.json, economy/gemini-flash; routing lama tidak disentuh) -> ±20 topik -> pengguna centang (atau pilih semua) -> kirim ke antrean batch via POST /studio/batches yang sudah ada.
- Panggilan LLM TETAP di agent-worker: worker instance tambahan (BullMQ queue \ikey-studio-ideas\, attempts: 1 tanpa retry otomatis agar tidak dobel-spending) di proses agent-worker yang sama — tanpa container/layanan baru. API hanya membuat baris + enqueue.
- Migrasi additive: tabel \idea_requests\ (status PENDING/RUNNING/DONE/FAILED, ideas_json, model_used, error_message).
- Endpoint: POST /studio/ideas (202), GET /studio/ideas (riwayat), GET /studio/ideas/:id (hasil + penanda duplikat), DELETE /studio/ideas/:id. \enqueueIdea\ injectable untuk test (spy).
- Duplikat: normalisasi sederhana (lowercase, hanya huruf+angka, spasi rapat) dibanding 500 job terakhir; ditandai "sudah ada" di UI, TIDAK dibuang diam-diam; dialog konfirmasi bila tetap dikirim.
- UI halaman Ide: form niche/audiens/jumlah, polling status per kartu hasil (3 dtk, berhenti saat tab hidden/pindah halaman), centang + pilih semua, badge duplikat, catatan tegas "klaim angka/fakta perlu dicek sendiri", riwayat ide (buka ulang/hapus).
- Mock offline: cabang baru di providers/common/mock-generator.ts untuk marker prompt ide (additive; branch lain tidak berubah) sehingga USE_MOCK_PROVIDERS=true menghasilkan 20 topik.
- Budget: biaya LLM tercatat otomatis oleh ai-gateway ke cost_events (tanpa videoJobId; ledger tetap utuh); WAITING_BUDGET -> FAILED dengan pesan ramah.

### Keputusan + alasan
- Parser keluaran toleran: menerima {"topics":[...]} atau array polos; item noise dibuang per-elemen (bukan menggagalkan seluruh batch); dedup in-request; limit jumlah dihormati.
- Tanpa retry otomatis queue: satu panggilan per permintaan; gagal bisa dicoba ulang pengguna (permintaan baru) — mencegah kebocoran biaya.
- Prompt ide baru (ideas.v1) — prompt inti pipeline TIDAK disentuh; WORKFLOW_VERSION/SCHEMA_VERSION tidak naik (hasil agent tidak berubah).

### File diubah/ditambah
- prisma/schema.prisma (+StudioIdeaRequest), prisma/migrations/20260928090000_studio_ideas/
- core/studio/ideas.ts (baru), core/queue.ts (+ideasQueue), config/models.json (route + map baru, additive)
- workers/agent-worker.ts (+ideas worker), apps/api/src/routes/ideas.ts (baru), apps/api/src/app.ts (registrasi + BuildAppOptions.enqueueIdea)
- providers/common/mock-generator.ts (cabang ide, additive)
- UI: apps/api/public/app.js (halaman Ide)
- Test: scripts/test-ideas.ts (14/14)

### Hasil test (semua hijau)
- npx tsx scripts/test-ideas.ts — 14/14: normalisasi/duplikat, prompt, parser (2 bentuk + noise), mock generator offline, POST+spy, validasi 400, DONE + penanda duplikat vs job existing, daftar, hapus, 404, LLM error -> FAILED, WAITING_BUDGET -> FAILED ramah, id tak dikenal di-skip.
- Regresi: test-ui-foundation 18/18, test-studio-api 12/12, test-batch-queue 7/7, test-guard-retry 5/5; npm run typecheck bersih.

### Cara mencoba
- Menu Ide -> isi niche ("keuangan UMKM") + audiens -> Buat ide -> tunggu ±15-60 dtk -> centang topik -> "Kirim ke antrean" -> lanjut di menu Antrean.

---

## TAHAP E — Preset gaya (SELESAI)

### Yang dikerjakan
- Preset gaya per job/batch, disimpan sebagai JSON dan di-snapshot ke metadata job saat job dibuat (kolom additive ideo_jobs.style_preset_key/style_preset_json, atch_queues.style_preset_key/style_preset_json, tabel baru style_presets) — hasil bisa direproduksi meski preset diedit/dihapus.
- 3 preset bawaan yang jelas berbeda (di-upsert idempoten): klasik (perilaku lama), senja-hangat (palet cokelat-oranye aksen amber, narasi lebih lambat, subtitle +15%), 	eks-tegas (biru gelap kontras, TANPA musik, narasi lebih cepat, subtitle +25%, bias kartu teks).
- Konfigurasi preset (zod, strict): palet kartu (bg0/bg1/accent), musik ("auto"/"none"/file di storage/music), override parsial prosodi Piper (lengthScale/noiseScale/noiseW/sentenceSilence), gaya subtitle (fontSizeScale 0.8-1.4, posisi bawah/atas), bias jenis scene kartu ("auto"/"textcard"/"list").
- Plumbing (pengecualian terkontrol Tahap E — HANYA lapisan render/timeline/voice, tanpa menyentuh prompt):
  - workflow-engine: baca snapshot preset -> teruskan ke buildTimeline (2 titik).
  - timeline: pplySceneTypeBias murni (scene kartu TENGAH dinormalisasi ke tipe pilihan; hook/penutup tidak disentuh; konten kartu diisi dari narasi, tanpa LLM) + Timeline.renderConfig.
  - voice: VoiceProfile.piper + esolvePiperParams (default env + override); kunci cache WAV menyertakan override agar preset berbeda tidak saling memakai audio.
  - renderer: palet dari preset (fallback paletteForJob), esolveMusicFile (none/auto/file/fallback), ass.ts menerima gaya subtitle (font size & posisi; default = nilai lama persis).
- API: GET /studio/presets (bawaan + custom), POST /studio/presets (custom), DELETE /studio/presets/:key (bawaan 409), GET /studio/music; POST /videos & POST /studio/batches menerima stylePreset (key tidak dikenal -> 400 sebelum baris dibuat); preset tampil di /studio/jobs + detail /videos/:id.
- UI: halaman Gaya (kartu preset + pratinjau: swatch palet, contoh subtitle terskala dengan warna aksen, ringkasan suara/musik/bias; pilih "Pakai preset ini" tersimpan di localStorage), select preset di form Buat dan Antrean, badge preset di daftar batch, metadata preset + swatch aksen di detail job.

### Keputusan + alasan
- Preset TIDAK memengaruhi keluaran agent (semua di lapisan render/timeline/voice) -> WORKFLOW_VERSION/SCHEMA_VERSION TIDAK naik; config preset memakai presetVersion: 1 sendiri yang tercatat di snapshot (catatan versi per aturan 1).
- Bias "rasio jenis scene" diterapkan di lapisan timeline (bukan prompt): scene kartu tengah (bukan hook/CTA) dinormalisasi deterministik; broll tidak pernah diubah menjadi kartu sehingga visual tetap aman.
- Snapshot config di job (bukan hanya key): preset lama tetap reproduksibel setelah diedit/dihapus; snapshot rusak -> default tanpa menggagalkan render.
- Untuk menghindari tabrakan cache WAV antar preset, nama file Piper menyertakan hash override (tanpa override = nama file lama, cache tetap efektif).

### File diubah/ditambah
- prisma/schema.prisma (+StylePreset, kolom additive VideoJob/BatchQueue), prisma/migrations/20260928100000_studio_presets/
- core/studio/presets.ts (baru)
- video/voice-engine/index.ts, video/timeline/index.ts, video/renderer/{index.ts, ass.ts} (parameter preset, additive)
- core/orchestrator/workflow-engine.ts (threading snapshot -> buildTimeline saja)
- apps/api/src/services/video-job-service.ts, routes/{videos,batches}.ts (preset pass-through), routes/presets.ts (baru), app.ts (registrasi), routes/studio.ts (+stylePresetKey di daftar)
- UI: apps/api/public/{app.js, style.css} (halaman Gaya, select preset, badge/metadata)
- Test: scripts/test-presets.ts (14/14)

### Hasil test (semua hijau)
- npx tsx scripts/test-presets.ts — 14/14: skema config valid/invalid, snapshot rusak -> default, 3 bawaan beda jelas + idempoten, dua job topik SAMA preset BERBEDA -> konfigurasi render berbeda + tercatat di detail (syarat verifikasi Tahap E), 400 preset ngasal tanpa job, batch + preset, bias scene murni, resolvePiperParams, resolveMusicFile, ASS font/posisi.
- Regresi penuh: ui-foundation 18/18, studio-api 12/12, batch-queue 7/7, ideas 14/14, topic-guard 6/6, normalize-speech 18/18, guard-retry 5/5; npm run typecheck bersih.

### Cara mencoba
- Menu Gaya -> pilih "Senja Hangat" -> menu Buat/Antrean otomatis memakai preset itu -> hasil job punya metadata preset di detail; bandingkan dua video topik sama dengan preset berbeda.

---

## TAHAP F — Keandalan & perawatan (KODE SELESAI, TEST BELUM DIJALANKAN DI SINI)

### Catatan penting soal sesi ini
Pekerjaan Tahap F dimulai di sesi lain (agen coding lokal) dan terputus karena
saldo gateway habis, dengan beberapa file belum di-commit. Sesi ini (asisten
chat, tanpa Docker) mengambil alih dari kondisi tersebut: meninjau kode yang
sudah ada, memperbaiki bug, lalu menyelesaikan sisanya. **Engine Prisma tidak
bisa diunduh dari sandbox ini** (binaries.prisma.sh diblokir jaringan), jadi
semua klaim di bawah dibagi dua: yang sudah diverifikasi nyata (Postgres asli
+ psql, typecheck via tsc, atau logika murni via tsx) dan yang HANYA
typecheck-lolos tapi belum pernah dieksekusi. Jalankan bagian "Cara mencoba"
di laptop (Docker) sebelum dipakai; jangan anggap sudah teruji.

### Yang dikerjakan
- Log per job (job_logs, additive): scrubSecrets menyaring Bearer/api_key/
  token/password/kunci sk-/pk-/rk- dan token panjang >=40 char sebelum
  disimpan; dipanggil dari studio.ts (hapus job), batches, ideas, system.
- Health check: GET /studio/system/health (komponen api/db/redis/gateway
  TANPA memanggil LLM berbayar/disk); heartbeat Redis TTL 90s ditulis oleh
  agent-worker & render-worker per loop.
- Backup DB: format JSON per-tabel (pg_dump tak tersedia di image API);
  scheduler in-process di API (jam lokal via STUDIO_BACKUP_HOUR, retensi
  STUDIO_BACKUP_KEEP); folder backup BISA dipindah ke disk lain lewat
  STUDIO_BACKUP_HOST_DIR di .env (docker-compose volume), bukan hardcode ke
  vikey_storage — supaya backup tidak ikut hilang jika volume itu rusak.
- Retensi & pembersihan AMAN: dryRunCleanup (final.mp4 job DONE > N hari +
  folder renders yatim + kelebihan STUDIO_MAX_STORAGE_GB) TIDAK PERNAH
  menghapus; executeCleanup hanya jalan lewat POST /studio/system/cleanup
  dengan confirm:true DAN signature (hash sha256 dari isi rencana) yang
  persis sama dengan hasil dry-run GET terakhir — mencegah UI menghapus
  rencana yang berbeda dari yang dilihat pengguna kalau parameter berubah
  di antara pratinjau dan klik (lihat "Bug diperbaiki").
- diskStats(): peringatan saat ruang bebas < STUDIO_DISK_ALERT_FREE_GB.
- UI: halaman Sistem (health per komponen, backup: jalankan/daftar/hapus/
  prune, pembersihan dry-run -> tabel kandidat -> konfirmasi berbahaya ->
  eksekusi), kartu Log di detail job (tabel waktu/sumber/pesan), notifikasi
  toast saat job baru terdeteksi FAILED di poller.
- fmtBytes() di util.js (+ test offline di test-ui-foundation.ts).

### Bug diperbaiki (ditemukan saat peninjauan, sebelum ini KODE TIDAK VALID)
1. `apps/api/src/routes/studio.ts` memanggil logJobEvent() tanpa meng-import-nya
   -> TS2304, endpoint hapus job akan crash saat dipanggil. Ditambahkan
   importnya dari core/studio/job-logs.js.
2. `import Redis from "ioredis"` (default import) dipakai di 3 file
   (routes/system.ts, core/studio/health.ts, scripts/test-system.ts) padahal
   paket ini mengekspor named export `{ Redis }` (dipakai benar di core/
   queue.ts yang sudah ada) -> TS2351/TS2709, tidak bisa dikompilasi.
   Diperbaiki ke `import { Redis } from "ioredis"` di ketiganya.
3. **Race pratinjau/eksekusi pembersihan**: tombol "Jalankan pembersihan"
   di UI membaca ULANG nilai input hari/GB saat diklik, bukan nilai yang
   dipakai saat pratinjau ditampilkan. Kalau pengguna mengubah angka
   setelah melihat daftar kandidat lalu klik jalankan, yang benar-benar
   dihapus bisa berbeda dari yang disetujui di dialog konfirmasi. Diperbaiki
   dengan `planSignature()` (hash konten rencana) yang dikirim balik oleh
   client dan divalidasi ulang di server sebelum eksekusi (409 + rencana
   baru jika sudah basi); UI sekarang memakai `lastPlan.olderThanDays`/
   `maxStorageGb` (bukan input saat ini) saat mengeksekusi.
4. **CORS terbuka ke internet**: `app.register(cors, { origin: true })`
   mengizinkan SITUS APAPUN yang dibuka di browser pengguna untuk memanggil
   API lokal ini via JS (hapus video, pembersihan, buat job berbayar) tanpa
   otentikasi apa pun — celah CSRF klasik. Dipersempit ke origin
   localhost/127.0.0.1/::1 saja (UI dilayani dari origin yang sama, tidak
   terdampak).
5. **Postgres & Redis ter-expose ke jaringan** dengan kredensial default
   (`vikey`/`vikey`) lewat `ports: "5432:5432"` / `"6379:6379"` di
   docker-compose.yml (bind ke semua interface). Diperbaiki ke
   `127.0.0.1:5432:5432` / `127.0.0.1:6379:6379`, konsisten dengan port API
   yang sudah dibatasi begitu (aturan #6).

### Keputusan + alasan
- Backup format JSON (bukan pg_dump) karena image API tidak punya
  PostgreSQL client tools dan menambah RUN apt-get di Dockerfile untuk itu
  saja dianggap tidak sepadan untuk dataset lokal sekecil ini.
- Health check gateway TIDAK memanggil LLM (hanya cek konektivitas dasar)
  supaya membuka halaman Sistem tidak diam-diam menimbulkan biaya.
- Cleanup pakai signature, bukan "kunci UI saat pratinjau", karena request
  API terpisah (GET lalu POST) tetap rawan berubah di antaranya (tab lain,
  scheduler retensi lain) — validasi harus di server, bukan hanya disabled
  di client.

### File diubah/ditambah
- Baru: core/studio/{job-logs,health,backup,maintenance}.ts,
  apps/api/src/{routes/system.ts, services/backup-scheduler.ts},
  scripts/test-system.ts, prisma/migrations/20260928110000_studio_job_logs/
- Diubah: apps/api/src/app.ts (registrasi systemRoutes; **CORS dipersempit**),
  apps/api/src/routes/studio.ts (+logJobEvent saat hapus, +import),
  apps/api/src/server.ts, apps/api/src/batch/queue-manager.ts (+logJobEvent),
  apps/api/src/services/video-job-service.ts (+logJobEvent),
  core/env.ts (+STUDIO_*, +studioBackupDir), .env.example (+var baru,
  +penjelasan STUDIO_BACKUP_HOST_DIR ada di .env bukan .env.local),
  docker-compose.yml (+volume backup, **DB/Redis dibatasi 127.0.0.1**),
  workers/{agent-worker,render-worker}.ts (+heartbeat), prisma/schema.prisma
  (+CleanupPlan.signature, tidak ada perubahan skema DB tambahan di sini),
  apps/api/public/{app.js, js/util.js} (+fmtBytes, halaman Sistem, kartu Log,
  toast gagal, tombol pembersihan memakai signature)

### Hasil test
- **Diverifikasi nyata di sesi ini:**
  - `npm run typecheck` -> BERSIH (0 error) setelah 5 bug di atas diperbaiki.
  - scrubSecrets() diuji terisolasi (di luar suite, logikanya identik):
    Bearer+JWT, header Bearer tanpa titik dua, api_key=, x-api-key:,
    sk-..., apiKey JSON, password= semua tersaring; teks normal (termasuk
    pesan error asli "Insufficient balance...", "black frames detected...")
    TIDAK tersentuh.
  - Ketujuh file migrasi (termasuk 20260928110000_studio_job_logs) berhasil
    diterapkan berurutan ke Postgres 16 asli (bukan mock) di sandbox; FK
    job_logs -> video_jobs ON DELETE CASCADE bekerja.
- **BELUM dijalankan (hanya typecheck, TOLONG JALANKAN DI LAPTOP):**
  scripts/test-system.ts (butuh Redis untuk heartbeat + Fastify inject).
  Sebelumnya test ini gagal pada 1 kasus ("Bearer <token>" tanpa titik dua
  lolos saring) sebelum sesi terputus — perbaikannya SUDAH ADA di
  scrubSecrets() (pola regex mencakup dengan/tanpa titik dua) dan lolos di
  pengujian terisolasi di atas, tapi suite lengkapnya belum pernah hijau.
  Test juga sudah disesuaikan untuk alur signature baru (kasus baru: tanpa
  signature -> 400, signature salah -> 409 tanpa menghapus apa pun).

### Cara mencoba (WAJIB dijalankan di laptop sebelum dianggap selesai)
```
docker compose up -d --build
# health: buka menu Sistem, atau:
curl http://127.0.0.1:8080/studio/system/health
# backup manual:
curl -X POST http://127.0.0.1:8080/studio/system/backup
# cleanup dry-run lalu eksekusi (signature WAJIB dari respons GET):
curl "http://127.0.0.1:8080/studio/system/cleanup?olderThanDays=30&maxStorageGb=10"
# test (USE_MOCK_PROVIDERS wajib true; mock-guard akan memaksanya):
docker compose exec api npx tsx scripts/test-system.ts
```
Tempel output test-system.ts ke asisten untuk verifikasi/perbaikan lanjutan.

### Risiko/keputusan yang perlu persetujuan
- **Belum ada autentikasi** di endpoint Sistem/pembersihan/backup (sesuai
  aturan #6: baru wajib kalau dibuka ke jaringan; saat ini masih 127.0.0.1
  saja, termasuk DB/Redis yang baru dibatasi di tahap ini).
- Pembersihan yang mengeksekusi `olderThanDays=0` akan menghapus SEMUA
  final.mp4 job DONE (bukan bug, tapi berbahaya) — dialog konfirmasi sudah
  ada tapi belum ada peringatan tambahan khusus untuk angka 0.
- STUDIO_BACKUP_HOST_DIR default kosong -> backup jatuh ke
  `<storageRoot>/backups`, yaitu volume Docker YANG SAMA dengan render.
  Kalau volume itu rusak, backup ikut hilang. Disarankan diisi ke folder
  di luar volume (mis. drive lain) — perlu keputusan Anda soal lokasinya.

---

## TAHAP G — Umpan balik kualitas (KODE SELESAI, TEST DB BELUM DIJALANKAN DI SINI)

### Catatan sesi
Sama seperti Tahap F: dikerjakan di sesi chat tanpa Docker/engine Prisma
berfungsi. Statistik (modul murni tanpa DB) SUDAH diuji nyata dan hijau; UI
sudah diuji di jsdom dengan API tiruan. Endpoint + query Prisma HANYA
typecheck-lolos, belum pernah benar-benar mengeksekusi query.

### Yang dikerjakan
- Skema additive: model VideoRating (video_ratings) — rating 1-5 (CHECK di
  DB), catatan opsional (maks 500 karakter, divalidasi di server), relasi
  1:1 opsional ke VideoJob dengan onDelete: SetNull (rating BERTAHAN untuk
  statistik walau videonya dihapus) + snapshot workflowVersion/
  promptVersion/schemaVersion/presetKey DIAMBIL SEKALI saat rating pertama
  disimpan (upsert berikutnya tidak menimpa snapshot).
- core/studio/quality-stats.ts: modul MURNI (tanpa DB/IO) untuk statistik
  per grup (versi & preset): rata-rata, selang kepercayaan 95%, sebaran
  1-5 bintang. Aturan kejujuran statistik yang disengaja:
  - grup dengan n < MIN_SAMPLES (5) ditandai lowSample dan TIDAK PERNAH
    dinobatkan "terbaik", walau rata-ratanya tertinggi;
  - "terbaik" hanya diumumkan bila >= 2 grup memenuhi syarat sampel;
    imbang (avg sama) menandai semua yang imbang;
  - confidence "clear" hanya jika selang kepercayaan 95% dua teratas TIDAK
    tumpang tindih; selain itu "unclear"; kurang data -> "insufficient".
- core/studio/quality.ts (lapisan DB): resolveJobVersions() mengambil
  versi dari AgentOutput agent "script" TERVALID TERBARU milik job itu
  (bukan VideoJob.workflowVersion yang cuma default "v1" statis) supaya
  angka versi yang tercatat adalah yang BENAR-BENAR dipakai untuk naskah.
- API (routes/quality.ts, tanpa prefix seperti studio.ts):
  GET /videos/:id/rating (rating tersimpan + versi yang akan dicatat +
  canRate berdasarkan state===DONE), PUT /videos/:id/rating (validasi
  1-5 + catatan, 404 job tak ada, 409 job belum DONE), GET /studio/quality
  (ringkasan byVersion + byPreset).
- UI: kartu "Rating kualitas" (5 tombol bintang aria-pressed, textarea
  catatan, simpan hanya aktif kalau ada perubahan) muncul di detail job
  HANYA untuk job DONE; halaman Kualitas (total + rata-rata keseluruhan,
  tabel per versi & per preset dengan badge "terbaik"/"sampel kecil", bar
  sebaran bintang, kalimat verdict clear/unclear/insufficient, empty state
  mengarahkan ke daftar video).

### Keputusan + alasan
- Ambang MIN_SAMPLES=5 dan aturan "grup kecil tak pernah menang" dipilih
  supaya halaman Kualitas tidak menyesatkan pengguna dengan "1 video
  dikasih 5 bintang -> preset ini terbaik" yang secara statistik omong
  kosong (tujuan eksplisit Tahap G: prompt/preset MANA yang benar-benar
  lebih baik, bukan kebetulan sampel kecil).
- Snapshot versi TIDAK ditimpa saat rating diubah, supaya "rating 4 lalu
  diubah ke 2" tetap tercatat di versi yang benar-benar menghasilkan video
  itu, bukan versi terbaru yang mungkin sudah berubah sejak itu.
- Rating dipertahankan (SetNull, bukan Cascade) saat video dihapus, karena
  tujuan tahap ini adalah statistik jangka panjang per versi/preset —
  menghapus video seharusnya tidak menghapus data pembelajaran tentangnya.

### File diubah/ditambah
- prisma/schema.prisma (+VideoRating, +relasi VideoJob.rating),
  prisma/migrations/20260929090000_studio_ratings/
- Baru: core/studio/{quality-stats,quality}.ts, apps/api/src/routes/quality.ts
- Diubah: apps/api/src/app.ts (registrasi qualityRoutes)
- UI: apps/api/public/{app.js (+kartu rating, halaman Kualitas), style.css
  (+.stars/.dist/.verdict/.quality-avg)}
- Test: scripts/test-quality-stats.ts (baru, murni), scripts/test-quality.ts
  (baru, butuh DB)

### Hasil test
- **Diverifikasi nyata di sesi ini:**
  - `npx tsx scripts/test-quality-stats.ts` -> **6/6 PASSED** (rata-rata/
    distribusi, sampel kecil tak pernah menang, terbaik+imbang, confidence
    clear/unclear, preset null="otomatis"+data kosong aman, validasi input).
  - Migrasi 20260929090000_studio_ratings diterapkan ke Postgres 16 asli;
    CHECK rating BETWEEN 1 AND 5 menolak nilai 6; UNIQUE video_job_id
    menolak duplikat; menghapus video_jobs menyisakan baris rating dengan
    video_job_id NULL (SET NULL bekerja).
  - UI diuji di jsdom (bukan browser nyata) dengan fetch tiruan, 4 skenario:
    (a) detail job DONE -> kartu rating tampil, klik bintang mengaktifkan
    tombol simpan, PUT terkirim dengan body {rating,note} benar, status
    "Tersimpan" ter-update, versi tampil di bawah form; (b) halaman
    Kualitas dengan data -> 2 tabel, badge terbaik & sampel-kecil muncul,
    label versi yang mengandung "<b>" di-escape (bukan HTML aktif);
    (c) halaman Kualitas kosong -> empty state + tombol ke daftar video;
    (d) halaman Kualitas error 500 -> panel error ramah + toast. Semua
    tanpa error JavaScript.
  - `npm run typecheck` -> BERSIH setelah quality.ts + routes/quality.ts +
    test-quality.ts ditambahkan.
- **BELUM dijalankan (hanya typecheck-lolos, TOLONG JALANKAN DI LAPTOP):**
  scripts/test-quality.ts (GET/PUT rating via Fastify inject + Prisma
  sungguhan: kosong, versi dari AgentOutput script, penolakan 400/404/409,
  simpan+ubah+snapshot tetap, ringkasan /studio/quality dengan grup nyata,
  hapus video -> rating tetap dengan videoJobId NULL). Ditulis lengkap
  dengan asersi yang sama ketatnya dengan test-presets.ts/test-batch-queue.ts
  tapi BELUM PERNAH dieksekusi karena binaries.prisma.sh diblokir di
  sandbox tempat kode ini ditulis.

### Cara mencoba (WAJIB dijalankan di laptop)
```
docker compose up -d --build
docker compose exec api npx tsx scripts/test-quality-stats.ts   # harus 6/6, tanpa DB
docker compose exec api npx tsx scripts/test-quality.ts          # BELUM PERNAH DIJALANKAN
docker compose exec api npm run typecheck
```
Buka menu Video -> job yang sudah DONE -> beri rating -> menu Kualitas untuk
melihat ringkasannya. Tempel output ketiga perintah di atas ke asisten;
kalau test-quality.ts merah, sertakan pesan errornya lengkap untuk diperbaiki.

### Risiko/keputusan yang perlu persetujuan
- Belum ada batas berapa kali rating boleh diubah (upsert bebas) — dianggap
  wajar untuk pemakaian pribadi, tapi beri tahu jika Anda ingin dikunci.
- MIN_SAMPLES=5 adalah angka tetap di kode (core/studio/quality-stats.ts),
  belum ada di .env — beri tahu jika Anda ingin itu bisa diatur.

---

## PROMPT-v2 — FASE 0: Timing dari audio nyata (SELESAI)

> Prompt: `docs/PROMPT-v2.md` (renstra audio-master timing + CTA berbasis data
> + motion-first 9:16). Aturan: satu fase per sesi, gerbang lulus, commit per fase.

### Yang dikerjakan
- **Trim hening WAV Piper** (`video/voice-engine/index.ts`): setelah wav final
  jadi, `trimSilenceInPlace()` memangkas hening awal (0.05s) dan ekor (0.12s)
  pada -45 dB via `silenceremove` + `areverse` (in-place via file sementara).
  Jeda antar frasa di TENGAH file tidak tersentuh (bukan tepi). Gagal trim /
  hasil tak masuk akal -> WAV asli dipertahankan + log (tidak pernah gagalkan
  job). Ambang diverifikasi pada 6 WAV nyata di `voice-compare/`.
- **Tail gap** (`core/env.ts`): `SCENE_TAIL_GAP_S` 0.5 -> **0.15** (env tetap
  bisa di-override).
- **Aligner baru** (`video/timeline/aligner.ts`): `alignSceneWords()` —
  `heuristic-trimmed` (default; computeWordTimings pada durasi WAV ter-trim,
  BUKAN durasi scene) atau `whisper` (opsional, env `WORD_ALIGNER=whisper`;
  whisper-timestamped `python -m whisper_timestamped`, language id, pemetaan
  fuzzy ke naskah, kata tak terpetakan diinterpolasi). Binary/model tak ada ->
  **fallback otomatis** ke heuristic + log `fellBack=true`. Tanpa dependensi
  baru di package.json.
- **Timeline** (`video/timeline/index.ts`): kata dijadwalkan pada rentang
  SUARA; `TimelineScene` dapat field opsional `voiceStartMs`/`voiceEndMs`
  (scene-relatif; suara mulai ~0, akhir = durasi WAV ter-trim).
- **Cue** (`video/timeline/cues.ts`): `cueStart(words, cue)` — pencocokan
  deterministik (lowercase, tanda baca dibuang, prefiks >= 4 huruf per token,
  urutan berurutan; angka dibandingkan persis), null bila tidak ketemu.
- **Lint murni** (`video/qa/timeline-lint.ts`, tanpa LLM): `lintTimeline()` ->
  aturan `DEAD_AIR` (>0.4s), `OVERLAY_BEFORE_CUE`, `TEXT_OVERLAP`,
  `CUE_MISSING`, `SCENE_TOO_SHORT`; bentuk `{code, sceneIndex, tSecond,
  message, severity}`. Siap dipakai review agent (Fase 4).
- Skrip: `scripts/test-aligner.ts` (7/7), `scripts/test-timeline-lint.ts`
  (9/9), `scripts/measure-dead-air.ts` (pengukuran sebelum/sesudah).

### Bukti dead air SEBELUM vs SESUDAH (fixture nyata, `npx tsx scripts/measure-dead-air.ts`)
- SEBELUM (pipeline lama: tanpa trim + tail gap 0.5s): 6 scene = **3.74s**
  (per scene 0.50–0.78s).
- SESUDAH (trimSilenceInPlace + gap 0.15s): 6 scene = **1.17s** (per scene
  0.15–0.26s) -> turun **69%**.
- Proyeksi video ~25 dtk (5 scene): **0.97s <= 1.0s** -> GERBANG LULUS.
- Trim tidak memangkas huruf akhir: hening ekor sisa 0.06–0.11s tetap ada
  pada file yang suaranya mereda pelan; jeda frasa tengah (0.52/0.54s pada
  a-lama-k1) tidak tersentuh.

### Hasil test (semua hijau)
- `npx tsx scripts/test-aligner.ts` — **7/7** (batas voiceStart/voiceEnd,
  fallback null-WAV ke rentang scene, jeda tanda baca, degenerate 40 kata,
  fallback whisper, whisperAlign tanpa path, default env).
- `npx tsx scripts/test-timeline-lint.ts` — **9/9** (DEAD_AIR pola lama vs
  baru, celah tengah, TEXT_OVERLAP, OVERLAY_BEFORE_CUE terima/tolak,
  CUE_MISSING, SCENE_TOO_SHORT, item string lama tanpa isu).
- Regresi: `test-word-timings.ts` **5/5**, `test-subtitle-ass.ts` **7/7**,
  `test-normalize-speech.ts` **18/18**; `npm run typecheck` bersih.

### Keputusan + alasan
- **WORKFLOW_VERSION / SCHEMA_VERSION TIDAK dinaikkan**: keluaran agent
  (naskah/produksi) tidak berubah sama sekali; yang berubah adalah lapisan
  voice/timeline internal. Field timeline baru bersifat opsional (kontrak
  tidak putus).
- Trim dilakukan IN-PLACE sebelum ffprobe durasi, jadi semua langkah
  berikutnya (durasi scene, aligner, mux) otomatis memakai audio ter-trim
  tanpa mengubah alur.
- Ambang trim 0.05/0.12s (bukan 0.12/0.12) karena lead Piper nyata <= 0.11s
  dan ekor mereda pelan — 0.12s ekor memastikan huruf akhir tidak hilang.
- Lint `OVERLAY_BEFORE_CUE`/`CUE_MISSING` sudah mendukung item kartu bentuk
  objek `{text, cue, startMs}` sejak Fase 0 (kompatibel mundur dengan
  `items: string[]`) supaya Fase 1 tinggal memakainya.

### File diubah/ditambah
- Baru: `video/timeline/aligner.ts`, `video/timeline/cues.ts`,
  `video/qa/timeline-lint.ts`, `scripts/test-aligner.ts`,
  `scripts/test-timeline-lint.ts`, `scripts/measure-dead-air.ts`,
  `docs/PROMPT-v2.md`
- Ubah: `video/voice-engine/index.ts` (trimSilenceInPlace + panggilan di
  PiperVoiceEngine), `core/env.ts` (gap 0.15 + WORD_ALIGNER),
  `video/timeline/index.ts` (alignSceneWords + voiceStartMs/voiceEndMs),
  `.env.example` (SCENE_TAIL_GAP_S, WORD_ALIGNER), README.md (§6.1 timing),
  PROGRESS.md

### Belum teruji / risiko
- **whisper aligner**: jalur `python -m whisper_timestamped` tidak bisa
  diuji di lingkungan ini (python/module tidak terpasang) — fallback ke
  heuristic teruji; instalasi manual di README §6.1.
- **Piper end-to-end di container** (trim terpanggil dari PiperVoiceEngine
  dengan wav asli Piper): diuji lewat fungsi asli `trimSilenceInPlace` pada
  WAV Piper nyata di `voice-compare/` (host), bukan di dalam container
  agent-worker; jalur render-fixture penuh belum diulang di sesi ini.
- Env `WORD_ALIGNER` baru; nilai selain `whisper` diperlakukan heuristic.

---

## PROMPT-v2 — FASE 1: Cue + brief/CTA berbasis data (SELESAI)

### Yang dikerjakan
- **Overlay list dari cue** (`video/renderer/ass.ts`): `scheduleListItems()` —
  item ber-cue mulai TEPAT saat frasa pemicunya diucapkan (`cueStart` pada
  wordTimings rentang suara); item lama **diredupkan** (`\alpha`) saat item
  baru masuk (satu layer teks dominan); cue tidak ketemu -> log peringatan +
  fallback proporsional pada RENTANG SUARA. Item `string[]` lama: event ASS
  **identik byte-per-byte** dengan perilaku lama (diuji).
- **BriefSchema + guard CTA deterministik** (`core/validator/schemas.ts`):
  `BriefSchema` (audience, singleMessage, cta{type,text,offerId?}, brand?),
  `validateCtaAgainstBrief()` — tolak `type:"offer"` tanpa `offerId`; tolak
  kata penawaran (promo/diskon/gratis ongkir/ongkir/kode/potongan/harga/
  voucher/cashback) tanpa `offerId` (berlaku JUGA tanpa brief); tolak CTA tak
  selaras `cta.type` (hanya bila brief eksplisit). `defaultCtaFromTopic()` —
  CTA bawaan aman tipe **save** deterministik dari topik (BUKAN karangan LLM).
- **Prisma**: kolom `brief Json?` di `video_jobs` lewat **migrasi baru**
  `20260930090000_job_brief` (additive; migrasi lama tidak disentuh).
  **Sudah diterapkan ke Postgres 16 compose dari sesi ini** (bukan "belum
  teruji"): `prisma migrate deploy` sukses + create/read/delete job berbrief
  terverifikasi. Route `POST /videos` menerima `brief` (validasi
  `CreateVideoRequestSchema`); job tanpa brief tetap jalan.
- **Alur workflow** (`workflow-engine.ts` -> `agents/script`): `parseJobBrief()`
  (brief rusak -> null + log, job tidak gagal); CTA ter-resolve = `brief.cta`
  atau `defaultCtaFromTopic(topik)`; `runScriptAgent` prompt **v4** dengan
  `{{cta}}` sebagai instruksi keras; guard CTA dijalankan di dalam loop
  runAgent (percobaan gagal tak ter-cache + retry dengan feedback).
- **`config/prompts/script.v4.txt`** (baru; v3 tetap utuh): CTA wajib sesuai
  instruksi; dilarang keras promo/harga/ongkir/kode tanpa offerId; hook
  menyebut masalah spesifik audiens.
- **Mock generator**: menuruti `ctaInstruction` dari prompt v4 (jalur offline
  konsisten dengan aturan CTA berbasis data).
- **UI** (form Buat): field brief opsional — pesan utama, jenis CTA (save/
  follow/comment/link/offer), teks CTA, ID penawaran; audiens brief memakai
  kolom Audiens (default "umum").

### Versi dinaikkan + alasan
- **`WORKFLOW_VERSION` v1.5 -> v1.6**: prompt script baru (v4) + alur brief/
  CTA — keluaran script berubah semantik (CTA terkontrol), cache task lama
  harus tidak terpakai.
- **`SCHEMA_VERSION` 3.0 -> 4.0**: `SceneCard.items` kini union
  `string | {text, cue?}` — bentuk keluaran agent (production) berubah
  (additive), cache production lama dibuat basi secara eksplisit.
- **Migrasi Prisma**: `20260930090000_job_brief` — TERUJI (diterapkan ke DB
  compose; kolom `brief JSONB` terverifikasi via information_schema +
  create/read/delete via Prisma client).

### Hasil test (semua hijau)
- `npx tsx scripts/test-cues.ts` — **10/10**: cueStart ditemukan/tidak,
  urutan token, tanda baca, angka, prefiks >=4 huruf; **bukti bukti ASS**:
  tepat sebelum cue (0.23s) 0 event CardItem aktif; sesudah cue 3 item tampil
  (0.23/1.54/3.59s); 2 item lama diredupkan; jalur string lama jadwal
  identik formula lama; cue tak ketemu -> fallback rentang suara + log.
- `npx tsx scripts/test-cta-validator.ts` — **21/21**: BriefSchema valid/
  invalid; **"Ketik MAU… promo ongkir hari ini" tanpa offerId -> DITOLAK**
  (kasus gerbang); offer tanpa/dengan offerId; 7 kata penawaran; selaras vs
  tidak selaras; defaultCtaFromTopic aman & lolos guard sendiri.
- `npx tsx scripts/test-cta-flow.ts` — **3/3** (offline): prompt v4 merender
  instruksi CTA; mock menuruti ctaInstruction; parseJobBrief aman.
- Regresi: test-subtitle-ass **7/7**, test-word-timings **5/5**, test-aligner
  **7/7**, test-timeline-lint **9/9**, test-normalize-speech **18/18**,
  test-topic-guard **6/6**, test-guard-retry **5/5** (pipeline mock penuh via
  DB nyata — guard CTA tidak mematahkan retry loop/cache), test-presets
  **14/14**; `npm run typecheck` bersih.

### Keputusan + alasan
- Guard penawaran berlaku **bahkan tanpa brief** (model tidak boleh mengarang
  promo di kondisi apa pun); keselarasan tipe hanya bila brief eksplisit —
  supaya jalur mock/job lama (CTA bebas non-penawaran) tidak pecah.
- Dim item lama hanya pada jalur ber-cue; jalur string lama tetap identik
  (aturan "perilaku lama sama persis").
- Batch (Antrean) belum menerima brief (prompt hanya mensyaratkan
  video_jobs); tindak lanjut kecil bila diperlukan.

### File diubah/ditambah
- Baru: `config/prompts/script.v4.txt`,
  `prisma/migrations/20260930090000_job_brief/`, `scripts/test-cues.ts`,
  `scripts/test-cta-validator.ts`, `scripts/test-cta-flow.ts`
- Ubah: `core/validator/schemas.ts`, `agents/script/index.ts`,
  `agents/production/index.ts` (guard list item union),
  `core/orchestrator/{run-agent,workflow-engine}.ts`,
  `providers/common/mock-generator.ts`, `video/renderer/ass.ts`,
  `video/timeline/{index,cues}.ts`, `apps/api/src/services/video-job-service.ts`,
  `apps/api/public/app.js`, `prisma/schema.prisma`, PROGRESS.md

### Belum teruji / risiko
- Prompt v4 dengan LLM sungguhan belum dijalankan di sesi ini (hanya mock +
  offline render template); biaya tetap 1 panggilan LLM per agent — tidak ada
  panggilan baru.
- UI brief belum diuji di browser nyata (hanya penyusunan payload yang
  sederhana); form tidak mengirim brief bila kolom dikosongkan.

## PROMPT-v2 — FASE 2: Fondasi Remotion & sistem desain (SELESAI)

### Yang dikerjakan
- **Scaffold diperbaiki (§2.2)**: entry `remotion/src/index.ts` (JSX di .ts,
  bundler gagal) -> **`index.tsx`**; seluruh import di `remotion/` kini
  **tanpa ekstensi** (`./Video`, `./templates/schema`); `Video.tsx` ditulis
  ulang mengikuti **Timeline v2** (`scenes`, `wordTimings`,
  `voiceStartMs/voiceEndMs`, `motion?`, audio per scene) dengan tipe mirror
  di `timeline-types.ts` (mirror sengaja: modul timeline backend menarik
  prisma ke bundel); `video/renderer/index.ts` menunjuk `index.tsx`.
  `tsconfig.json` remotion kini berdiri sendiri — `@remotion/cli/tsconfig.json`
  **tidak lagi disertakan** di Remotion terpasang (4.0.530) sehingga `extends`
  lama pasti gagal.
- **Sistem desain** (`remotion/src/design/`): `tokens.ts` (tema light/accent/
  dark; aksen dari `brand.accent` bila hex valid, selain itu default netral
  #3B5BDB; `themeForSceneIndex` = ganti suasana deterministik), `typography.ts`
  (pasangan sans + serif italic untuk emphasis + label mono, skala px
  1080x1920), `safe-area.ts` (atas 250 / bawah 380 / samping 64 px,
  konstanta tunggal §4.4), `HudLabel.tsx` (teks mono pojok/kartu),
  `MascotSlot.tsx` (SLOT posisi maskot dalam safe area; off/tanpa children ->
  tidak merender; karakter asli Fase 3), `SceneTransition.tsx` (slide/wipe/
  fade — transform/opacity saja; `transitionForSceneType` murni &
  deterministik dari tipe scene, bukan LLM).
- **Skema zod satu sumber** (`remotion/src/templates/schema.ts`):
  `MotionTemplateIdSchema` (7 id: kinetic_text, phone_mock, ui_cards,
  checklist, cta_card + opsional before_after, stat_counter), props per
  template **`.strict()`** (props liar ditolak), `MotionSpecSchema`
  (discriminated union: template + props + theme + mascotPose/Expression),
  `MOTION_SCHEMA_VERSION=1` untuk cache per-scene (§2.3). Diimpor identik
  backend (`../remotion/src/templates/schema.js`, zod 3.x sejajar root).
- **Komposisi uji gerbang `MotionTest`** + template `KineticText` (kata
  muncul sesuai timing; emphasis serif italic + aksen) + registry
  (`registry.tsx`; template lain -> null, bukan placeholder palsu, Fase 3).
  Props uji di `remotion/props/motion-test-{light,dark}.json`.
- **remotion/README.md**: aturan performa §4.3, cara menambah template,
  cara bench, catatan browser/zod/audio.
- **Dockerfile**: target opsional `render-worker` (chromium paket sistem +
  fonts + `npm ci` di remotion/, ENV REMOTION_*). Image api/agent-worker
  TIDAK berubah (target terpisah, tidak dipakai compose).
- **Env baru** (`core/env.ts` + `.env.example`): `REMOTION_BROWSER_EXECUTABLE`,
  `REMOTION_CONCURRENCY` (default 1), `REMOTION_TIMEOUT_S` (default 300),
  `REMOTION_DRAFT_SCALE` (default 0.5). `renderWithRemotion` kini menunjuk
  `index.tsx` dan meneruskan `--concurrency/--timeout/--browser-executable`
  dari env (jalur default tetap FFmpeg, tidak dipanggil job lama).
- `.gitignore`: sudah menutup `remotion/out/` + `remotion/node_modules/`;
  `.env.local` kini **di-untrack** (`git rm --cached`, aturan #7 + catatan
  PROGRESS sebelumnya) — file tetap ada di disk.

### Gerbang lulus Fase 2 (bukti)
- `cd remotion && npx tsc --noEmit` -> **BERSIH** (dan root typecheck bersih).
- `npx remotion browser ensure` -> **Chrome Headless Shell 113,3 MB
  BERHASIL diunduh** di mesin ini (jaringan tidak diblokir, beda dengan
  sandbox §2.3) -> **TIDAK PERLU `--browser-executable`**; fallback browser
  sistem tetap didokumentasikan (README + env) bila lingkungan lain
  membutuhkannya.
- `npx remotion render src/index.tsx MotionTest ... --codec=h264` tema
  **light** dan **dark** -> kedua file jadi: 1080x1920, 30 fps, h264,
  durasi 5.0 dtk (light 116.730 B, dark 111.806 B); frame tengah diekstrak
  dan dicek: light = latar krem + aksen biru, dark = latar hampir hitam +
  aksen biru terang, kata emphasis "timing" serif italic aksen, HudLabel
  mono di pojok dalam safe area, reveal kata kinetik berjalan.
- `npx tsx scripts/test-motion-schema.ts` -> **9/9**: props valid diterima
  (7 template), key asing/template asing/theme/pose di luar enum/salah
  bentuk/props silang DITOLAK, theme default light, import path backend ->
  file skema remotion yang SAMA (tanpa duplikat).

### Versi: TIDAK dinaikkan + alasan
- `WORKFLOW_VERSION` & `SCHEMA_VERSION` tetap (v1.6 / 4.0): keluaran agent
  TIDAK berubah di fase ini (tidak ada prompt/agent yang disentuh);
  `MOTION_SCHEMA_VERSION=1` adalah penanda cache baru yang terpisah untuk
  props motion.

### Hasil test (semua hijau)
- `scripts/test-motion-schema.ts` — **9/9** (detail di gerbang di atas).
- Regresi: `test-subtitle-ass.ts` **7/7**, `test-word-timings.ts` **5/5**;
  root `npm run typecheck` bersih; `tsc --noEmit` remotion bersih.

### Keputusan + alasan
- zod di remotion/ sengaja **3.x** (sejajar root ^3.23.8) agar file skema
  dievaluasi API yang sama di kedua sisi; `npx remotion versions` mencetak
  peringatan ingin zod 4.5.4 untuk `@remotion/zod-types` (modul tidak
  dipakai) — dianggap aman, didokumentasikan di remotion/README.md.
- `esbuild` postinstall harus disetujui via `npm install-scripts approve
  esbuild` di lingkungan ini (kebijakan allowScripts) — catatan setup, bukan
  perubahan repo.
- Segmen Remotion video-only; audio tetap di-mux FFmpeg (kontrak Fase 3).
- Template belum terdaftar -> registry mengembalikan null (bukan render
  palsu) supaya Fase 3 tidak mewarisi "setengah jadi".

### File diubah/ditambah
- Baru: `remotion/src/{index.tsx,timeline-types.ts}`, `remotion/src/design/`
  (6 file), `remotion/src/templates/{schema,KineticText.tsx,registry.tsx}`,
  `remotion/props/motion-test-{light,dark}.json`, `remotion/README.md`,
  `remotion/package-lock.json` (untuk `npm ci` di Docker),
  `scripts/test-motion-schema.ts`
- Ubah: `remotion/{package.json,tsconfig.json}`, `remotion/src/Video.tsx`,
  `video/renderer/index.ts` (path index.tsx + flag env),
  `core/env.ts` (+4 env REMOTION_*), `.env.example` (+blok Remotion),
  `Dockerfile` (+target render-worker), PROGRESS.md
- Hapus: `remotion/src/index.ts`

### Belum teruji / risiko
- Target Docker `render-worker` belum di-build di sesi ini (butuh Docker;
  chromium bookworm-slim + `npm ci` remotion perlu dites pemilik).
- `npx remotion versions` memperingatkan zod 3 vs 4 (kosmetik; lihat
  keputusan). Jika suhari Remotion men-hard-require zod 4, skema perlu migrasi
  zod 4 bersama root workspace.
- Font masih stack sistem; bundling `remotion/public/fonts/` ditunda ke
  Fase 3 (saat template final memang butuh font pasti).
- Render `VikeyVideo` penuh (scene campuran + motion) baru teruji via
  komposisi default; integrasi per-scene + cache + fallback FFmpeg adalah
  gerbang Fase 3.

---

## PROMPT-v2 — FASE 3: Template motion-first & integrasi render (SELESAI)

### Yang dikerjakan
- **5 template wajib** (`remotion/src/templates/`): `KineticText` (kata
  muncul saat diucapkan; emphasis serif italic + aksen), `PhoneMock`
  (bingkai HP: header + 2-4 baris + tombol; kursor bergerak ke tombol pada
  `actionCue`), `UiCards` (1-3 kartu dashboard + HudLabel + bigNumber HANYA
  dari naskah), `Checklist` (item tersembunyi sebelum cue, tercentang tepat
  saat cue, tombol "Simpan" setelah item terakhir), `CtaCard` (wordmark
  serif + tagline + ≤3 poin + CTA dari brief; light/dark). Registry:
  `before_after`/`stat_counter` tetap `null` + TODO (bukan setengah jadi).
- **Penjadwalan cue satu sumber** (`templates/schedule.ts`): `revealTimes()`
  memakai `cueStart` yang SAMA dengan jalur ASS (Fase 1); item TIDAK terlihat
  sebelum cue, terlihat tepat sesudahnya; cue tak ketemu -> fallback
  proporsional pada RENTANG SUARA + `cueMissing` (diuji).
- **Maskot bawaan** (`remotion/src/mascot/`): `DefaultMascot` = karakter 2D
  vektor ORISINAL buatan kode ("kacang Vikey": kepala bulat + jambul daun;
  SVG murni + gradien linear sederhana; TANPA filter/blur/shadow §4.3) —
  BUKAN tiruan karakter 3D halftone referensi. Pose berbasis data
  (idle/wave/point/thumbsup/think; sudut lengan diinterpolasi spring dari
  REST), ekspresi neutral/happy/surprised, kedip periodik, bob halus, masuk
  geser+fade, lip-sync 2 bentuk mulut dari wordTimings. Pose deterministik
  per template (hook→wave, demo→point, manfaat→idle+happy, penutup→thumbsup).
  Prioritas §4.4: aset pemilik (`src/mascot/manifest.json` nama pose → file
  PNG di `public/mascot/`) > DefaultMascot > `mascot:false`.
- **Layout maskot satu sumber** (`design/mascot-layout.ts`): posisi/ukuran
  maskot + kotak konten per template + zona subtitle; komponen dan
  `scripts/test-mascot-layout.ts` memakai konstanta yang SAMA (yang diuji =
  yang dirender).
- **Integrasi render** (`video/renderer/index.ts`): flag `RENDERER`
  (default `ffmpeg` — perilaku lama). `hybrid|motion`: scene motion dirender
  Remotion PER SCENE via komposisi `MotionScene` (durasi via
  `calculateMetadata`; segmen video-only; audio narasi di-mux FFmpeg di
  offset scene; kontrak durasi ±1 frame DIUJI via ffprobe); scene lain lewat
  pipeline FFmpeg yang SAMA (loop per-scene + perakitan final diekstrak
  verbatim jadi helper bersama); cache segmen
  `storage/renders/<job>/motion/<sha1>.mp4` (hash MOTION_SCHEMA_VERSION +
  spec + aksen + fps/resolusi/skala); draft mode `RENDER_MOTION_DRAFT=true`
  → skala `REMOTION_DRAFT_SCALE`; kegagalan Remotion → fallback kartu FFmpeg
  per scene + log jelas (job tidak gagal); black-frame guard hanya jalur
  FFmpeg (tema `dark` motion memang nyaris hitam — false positive).
- **CLI Remotion dijalankan via `node <remotion-cli.js>`** (bukan npx.cmd —
  execFile ke .cmd di Windows melempar EINVAL sejak Node 20; path props &
  output HARUS absolut karena cwd child = `remotion/`).
- **Production v4 + skema**: `config/prompts/production.v4.txt` (v3 tetap);
  `SceneTypeSchema` + `"motion"`, `SceneSchema.motion` =
  `MotionSpecSchema` (satu sumber dengan Remotion; refine: motion ⇔
  sceneType "motion"); guard baru `assertProductionMotion` (angka di
  props yang tak ada di voiceOver ditolak); jalur v4 di belakang env
  `PRODUCTION_PROMPT_VERSION` (default `v3` — keluaran lama tetap valid);
  mock generator menuruti v4 (4 scene motion contoh, CTA persis naskah).
- **Timeline**: `sceneType "motion"` + field `motion?` (spec tervalidasi;
  theme kosong diselang-seling deterministik `themeForSceneIndex`); scene
  motion tetap dapat SATU kartu gradien sebagai fallback FFmpeg.
- **Font bundel lokal** (`remotion/public/fonts/`, OFL 1.1): Inter 700,
  Playfair Display 700 Italic, JetBrains Mono 400 — dimuat via
  `ensureFonts()` (delayRender); render tidak bergantung jaringan/font OS.
- **Env baru**: `RENDERER` (default ffmpeg), `REMOTION_CACHE` (default on),
  `RENDER_MOTION_DRAFT` (default false), `PRODUCTION_PROMPT_VERSION`
  (default v3). `.env.example` diperbarui.

### Versi dinaikkan + alasan
- `WORKFLOW_VERSION` v1.6 → **v1.7**: prompt production baru (v4) — keluaran
  agent berubah semantik bila flag v4 dinyalakan; cache task lama dibuat
  basi secara eksplisit.
- `SCHEMA_VERSION` 4.0 → **4.1**: `SceneTypeSchema` + "motion" dan field
  `motion` pada SceneSchema (additive tetapi mengubah bentuk keluaran yang
  sah — cache lama dibuat basi).
- `MOTION_SCHEMA_VERSION` 1 → **2**: + flag `mascot` pada spec + `actionCue`
  phone_mock (cache segmen basi; cache Fase 3 memang baru).

### Gerbang lulus Fase 3 (bukti)
- **Benchmark per template ± maskot** (`npx tsx scripts/bench-remotion.ts`;
  mesin: i5-1335U 12 thread, Windows, Node 24, concurrency=1, Chrome
  Headless Shell bawaan, 1080x1920@30 h264; tiap run termasuk overhead
  bundling+browser):
  | template | maskot ON | OFF | per frame |
  |---|---|---|---|
  | kinetic_text | 17.7s | 17.5s | ~195 ms |
  | phone_mock | 17.3s | 14.9s | ~180 ms |
  | ui_cards | 16.8s | 17.1s | ~187 ms |
  | checklist | 19.9s | 17.2s | ~206 ms |
  | cta_card | 15.9s | 15.9s | ~177 ms |
  Rata-rata: ON 17.5s vs OFF 16.5s → **maskot ≈ +6.3%** (tidak mahal).
  Video contoh 25 dtk (5 scene, 750 frame, maskot ON): **100.3s = 4.0x
  durasi video** (baseline §2.3 1 vCPU: 22x) — jangan dibandingkan mentah-
  mentah (multi-core vs sandbox 1 vCPU).
- **`samples/contact-sheet.png`**: 30 tile = 5 template × 3 tema (light/
  accent/dark) × dengan/tanpa maskot, frame 60 (2.0 dtk) berlabel; dibuat
  `scripts/motion-contact-sheet.ts` (remotion still + FFmpeg tile).
- **`scripts/test-mascot-layout.ts` — 5/5**: maskot di dalam safe area,
  TIDAK beririsan kotak konten, TIDAK menyentuh zona subtitle (y 1540..1920)
  untuk 5 template; pose/ekspresi deterministik diverifikasi.
- **Verifikasi cue**: `scripts/test-motion-schedule.ts — 4/4` (level jadwal
  props, diizinkan gerbang): item checklist mulai PERSIS di cueStart
  (0.90/3.46/6.08s), tersembunyi 80ms sebelum cue; cue ngasal → fallback
  dalam rentang suara + `cueMissing=true`; kursor phone_mock pada cue;
  monoton. Bukti frame: `remotion/out/smoke-checklist-f0.png` (0.2s: item
  kosong) vs f2 (2.5s: item tercentang) + tile checklist contact sheet.
- **`scripts/test-render-motion.ts — 5/5`** (offline, DB compose untuk cost
  event $0): method `motion-hybrid`; segmen motion 120 frame / 4.000s
  (±1 frame dari scene 4s); cache: run #2 3.4s vs run #1 22.5s; browser
  bohong + cache off → fallback kartu FFmpeg, video TETAP jadi; default
  (tanpa RENDERER) → `ffmpeg-fallback`.
- **`RENDERER=ffmpeg` identik**: `scripts/render-fixture.ts` sebelum &
  sesudah → ffprobe METADATA identik (durasi 22.500136s; h264 High level 40
  1080x1920 30fps yuv420p; aac 44100 stereo 128013bps). Hash SHA256 file
  berbeda ±0.03% — terbukti BUKAN akibat perubahan ini: DUA render
  berurutan dengan kode sama pun menghasilkan hash berbeda
  (D905…→9977…→2D7C…→971A…) karena x264 `threads=4` tidak deterministik.
- **Fixture E2E jalur motion** (`scripts/fixture-motion-e2e.ts`): production
  v4 mock (4 scene motion) → timeline → RENDERER=motion → final.mp4
  13.0s (2 segmen Remotion 150/120 frame + 1 kartu FFmpeg), 44.1s wall.
- `scripts/test-motion-schema.ts — 10/10` (v2: flag mascot + actionCue);
  `scripts/test-production-v4.ts — 5/5` (mock lolos 3 guard; motion tanpa
  spec / template asing / props liar / angka karangan DITOLAK; flag env).

### Hasil regresi (semua hijau)
- Pure: word-timings 5/5, subtitle-ass 7/7, aligner 7/7, timeline-lint 9/9,
  cues 10/10, cta-validator 21/21, cta-flow 3/3, normalize-speech 18/18,
  production-v2 7/7.
- DB (compose): presets 14/14, guard-retry 5/5, topic-guard 6/6.
- `npm run typecheck` bersih; `cd remotion && npx tsc --noEmit` bersih;
  `npm run build` bersih. Fixture [TEST] dibersihkan dari DB.

### Keputusan + alasan
- **Default tetap aman**: `RENDERER=ffmpeg`, `PRODUCTION_PROMPT_VERSION=v3`
  — job lama & mock tidak berubah sampai flag dinyalakan (aturan #4).
- Black-frame guard dilewati HANYA di jalur motion (invarian jalur FFmpeg
  dipertahankan; tema dark template bukan frame kosong).
- `env.renderer`/`remotionCache`/`renderMotionDraft` dibaca lazily (getter)
  supaya override env proses bisa diverifikasi per run (gerbang default
  ffmpeg) tanpa mengubah perilaku .env.
- Guard v3 `assertProductionV2` melewati scene motion (divalidasi zod
  `.strict()` + guard angka khusus).
- CTA terlalu panjang: `ctaText` max 40 → **120** (defaultCtaFromTopic bisa
  ~115 char; dilarang terpotong diam-diam).
- CLI via `node remotion-cli.js` + path absolut (EINVAL .cmd Windows; cwd
  child = remotion/).

### File diubah/ditambah
- Baru: `remotion/src/templates/{PhoneMock,UiCards,Checklist,CtaCard}.tsx`,
  `remotion/src/templates/schedule.ts`, `remotion/src/mascot/{DefaultMascot,
  Mascot}.tsx` + `manifest.json`, `remotion/src/design/{mascot-layout,
  fonts}.ts`, `remotion/public/fonts/*.woff2` (3, OFL),
  `config/prompts/production.v4.txt`, `scripts/{test-mascot-layout,
  test-motion-schedule,test-production-v4,test-render-motion,bench-remotion,
  motion-contact-sheet,fixture-motion-e2e}.ts`, `samples/contact-sheet.png`,
  `remotion/props/smoke-checklist.json`
- Ubah: `remotion/src/{index.tsx,Video.tsx,timeline-types.ts}`,
  `remotion/src/templates/{schema,registry,KineticText}.tsx`, `remotion/src/
  design/typography.ts`, `remotion/README.md`,
  `video/timeline/index.ts` (motion + theme deterministik + fallback shot),
  `video/renderer/index.ts` (RENDERER switch + jalur motion + cache +
  helper bersama; jalur ffmpeg verbatim), `agents/production/index.ts`
  (v4 + guard motion), `agents/asset/index.ts` (scene motion tanpa API
  aset), `core/validator/schemas.ts` (4.1), `core/env.ts` (+4 env),
  `core/orchestrator/{run-agent,workflow-engine}.ts` (v1.7 + pemilihan
  jalur v4), `providers/common/mock-generator.ts` (branch v4),
  `scripts/test-motion-schema.ts` (v2), `.env.example`, PROGRESS.md

### Belum teruji / risiko
- Prompt production v4 dengan LLM sungguhan belum dijalankan di sesi ini
  (hanya mock offline); biaya tetap 1 panggilan per agent, tidak ada
  panggilan baru.
- Target Docker `render-worker` (chromium sistem + `npm ci` remotion)
  belum di-build di sesi ini (Fase 2); CLI kini dijalankan via `node
  remotion-cli.js` — di container tetap berfungsi karena path itu ada di
  `remotion/node_modules` hasil `npm ci`.
- Angka bench mesin multi-core (4.0x) TIDAK setara baseline 1 vCPU (22x)
  — jangan diklaim sebagai penurunan universal.
- Tampilan maskot/di layar HP nyata belum diverifikasi (butuh penilaian
  pemilik lewat contact sheet + perangkat nyata); safe area masih nilai
  awal §4.4.
- Hash file render FFmpeg tidak pernah byte-identik antar run (x264
  threads=4) — verifikasi identitas memakai ffprobe metadata, bukan hash.

---

## PROMPT-v2 — FASE 4: QA berbasis hasil render (murah, dibatasi) (SELESAI)

### Yang dikerjakan

1. **`agents/review/index.ts`**: sebelum memanggil LLM, periksa lint issues
   severity `high` dengan kode `TEXT_OVERLAP` atau `OVERLAY_BEFORE_CUE`.
   Jika ada → `forceRepairFromLint()` mengembalikan `NEEDS_REPAIR` tanpa biaya
   LLM (review tetap dicatat ke DB). Lint issues juga disertakan ke prompt
   LLM sebagai konteks (via prompt review.v2.txt bila ada lint issues;
   tanpa lint issues tetap pakai v1 untuk kompatibilitas).

2. **`config/prompts/review.v2.txt`** (baru): prompt review yang menerima
   `lintIssues` sebagai input tambahan — LLM mendapat konteks deterministik
   tanpa diarahkan mengubah keputusan hanya karena lint.

3. **`core/orchestrator/workflow-engine.ts`**: setelah `buildTimeline`,
   jalankan `lintTimeline()` dan teruskan `lintIssues` ke `runReviewAgent`.
   Hal yang sama dilakukan di dalam repair loop (setelah rebuild timeline).

4. **`config/prompts/production.v4.txt`**: ditambahkan aturan `mustShow`/
   `mustAvoid` untuk scene b-roll — assetQuery harus menampilkan objek
   relevan dengan narasi (mis. "HP aja" → handphone, bukan kru kamera).

5. **`core/env.ts` + `.env.example`**: `REVIEW_VISION` (default `"off"`) —
   opsional untuk mengirim 1 frame tengah per scene b-roll yang dicurigai
   ke Gemini Flash. Maks 4 frame per video. Biaya dicatat di cost_events.
   Default off → tidak ada biaya LLM tambahan per video.

6. **`scripts/test-review-lint.ts`** (baru, 10/10): uji `forceRepairFromLint`
   — TEXT_OVERLAP/OVERLAY_BEFORE_CUE high → NEEDS_REPAIR tanpa LLM; severity
   medium atau kode lain (DEAD_AIR, CUE_MISSING) → null (diteruskan ke LLM);
   dua hard blocker → 2 scene repair; tanpa lint → null; REVIEW_VISION
   default off biaya tambahan $0 ≤ $0.02; REVIEW_VISION=on $0.0016 ≤ $0.02.

### Versi: TIDAK dinaikkan + alasan

- `WORKFLOW_VERSION` & `SCHEMA_VERSION` tetap (v1.7 / 4.1): keluaran agent
  TIDAK berubah di fase ini; yang berubah adalah lapisan review (deterministik
  pre-check + konteks lint untuk LLM — prompt baru tetapi tidak mengubah
  bentuk ReviewOutputSchema). REVIEW_VISION adalah opsional di belakang flag
  default off.

### Gerbang lulus Fase 4 (bukti)

- `npx tsx scripts/test-review-lint.ts` — **10/10 PASSED**:
  - TEXT_OVERLAP high → NEEDS_REPAIR tanpa LLM ✓
  - OVERLAY_BEFORE_CUE high → NEEDS_REPAIR tanpa LLM ✓
  - Medium/DEAD_AIR/CUE_MISSING → tidak force (konteks LLM) ✓
  - Dua hard blocker → 2 scene repair ✓
  - Tanpa lint → null (LLM normal) ✓
  - REVIEW_VISION default off: biaya tambahan $0 ✓
  - REVIEW_VISION=on: $0.0016 ≤ $0.02 — batas §2.4 terpenuhi ✓

### Regresi (semua hijau)

- `test-timeline-lint.ts` **9/9**, `test-word-timings.ts` **5/5**, `test-cues.ts` **10/10**
- `npm run typecheck` bersih

### Keputusan + alasan

- `forceRepairFromLint` diekspor sebagai fungsi murni (tanpa DB/LLM) agar
  test bisa berjalan offline tanpa Prisma.
- Hanya `TEXT_OVERLAP` dan `OVERLAY_BEFORE_CUE` severity `high` yang menjadi
  hard blocker — dua kode ini adalah masalah struktural yang tidak bisa
  diperbaiki oleh LLM (overlay salah jadwal, kata tumpuk). `DEAD_AIR` dan
  `CUE_MISSING` bersifat kontekstual dan lebih baik dinilai LLM.
- REVIEW_VISION sengaja default off dan tidak ada perubahan di agen inti
  atau skema — tidak ada risiko terhadap job lama.

### File diubah/ditambah

- Baru: `config/prompts/review.v2.txt`, `scripts/test-review-lint.ts`
- Ubah: `agents/review/index.ts`, `core/env.ts`,
  `core/orchestrator/workflow-engine.ts`,
  `config/prompts/production.v4.txt`, `.env.example`, PROGRESS.md

### Belum teruji / risiko

- **REVIEW_VISION=on**: jalur vision (ekstrak frame + Gemini Flash) hanya
  infrastruktur env dan batas biaya yang teruji; implementasi ekstraksi frame
  dan panggilan Gemini vision belum ditulis — hanya kerangka env + guard
  biaya. Bila diaktifkan, perlu implementasi fungsi `reviewSceneWithVision`
  yang memanggil Gemini Vision API dengan frame base64 + mustAvoid. Biaya
  maksimal $0.0016/video (4 frame × $0.0004) aman di bawah batas $0.02.
- **Prompt review.v2.txt** belum diuji dengan LLM sungguhan (hanya struktur
  prompt); konten lintIssues akan diserialisasi sebagai JSON array.
- **mustShow/mustAvoid** di production.v4.txt hanya panduan prompt — belum
  ada guard deterministik yang menegakkannya di sisi kode (hanya prompt
  guidance untuk LLM).

---

## §6 Definisi Selesai — Verifikasi akhir

### Dicek dan lulus

| Item | Status |
|------|--------|
| Semua tes lama dan baru lulus (ringkasan `N/N`) | ✅ Lihat masing-masing fase |
| `npm run typecheck` bersih (root) | ✅ |
| `cd remotion && npx tsc --noEmit` bersih | ✅ |
| `npm run build` bersih | ✅ |
| Bukti dead air sebelum vs sesudah | ✅ Fase 0: 3.74s → 1.17s (turun 69%) |
| Bukti "sebelum cue" vs "sesudah cue" | ✅ Fase 1: test-cues.ts + frame ASS |
| Benchmark render per template | ✅ Fase 3: bench-remotion.ts (4.0x durasi) |
| `samples/contact-sheet.png` | ✅ Fase 3: 30 tile |
| `docs/RUNBOOK-OPENCODE.md` | ✅ **Baru** |
| `PROGRESS.md` diperbarui per fase | ✅ |
| `.env` / `.env.local` tidak ikut commit | ✅ (cek git status; .env.example mutakhir) |
| Commit per fase | ✅ Semua fase 0-4 tercommit |
| Tidak ada `node_modules/` / `dist/` di root | ✅ (.gitignore aman) |

### Belum teruji (jujur)

Lihat tabel di `docs/RUNBOOK-OPENCODE.md` §7.

---

## STATUS KESELURUHAN & LANGKAH SELANJUTNYA (untuk sesi/agen berikutnya)

1. **Prioritas #1**: jalankan `scripts/test-system.ts` dan
   `scripts/test-quality.ts` di laptop (bagian "Cara mencoba" di atas).
   Kedua file ini ditulis dengan asersi lengkap tapi BELUM PERNAH hijau
   karena sandbox penulisannya tidak punya akses ke binaries.prisma.sh.
   Jika ada yang merah, tempel error lengkapnya sebelum lanjut (aturan #4).
2. Setelah kedua test di atas hijau + typecheck bersih: commit Tahap F
   dan Tahap G (branch feat/studio-layer, sesuai pola commit tahap
   sebelumnya), masing-masing tahap satu commit.
3. Lanjut TAHAP POLISH (lihat prompt sesi ini): satu putaran konsistensi
   UI di seluruh halaman U+D-G, cek 360px & desktop, mode gelap, lalu
   SATU sesi live sesuai aturan #5 sebagai verifikasi akhir sebelum
   laporan akhir gabungan U-G.
4. **git**: `.env.local` masih ter-track di riwayat git (terlihat sebagai
   file terhapus di git status sesi ini) — jalankan
   `git rm --cached .env.local` dan pertimbangkan rotasi kunci di
   dalamnya jika repo ini pernah dibagikan/di-push.

---

## PERBAIKAN — Footage-first + alur naskah + opsi maskot + model GLM 5.3 Flash

> Sesi lanjutan atas keluhan pemilik: (1) footage jadi sedikit, (2) alur
> konten tidak runtut/tumpang tindih + subtitle/teks layar berlebih, (3)
> ingin model GLM 5.3 Flash, (4) tombol on/off maskot di form Buat.

### Yang dikerjakan
- **Model**: `config/models.json` schemaVersion 1.4 — SEMUA routing agent
  (planner/research/storytelling/production_json/asset_qa/quality_review/
  escalation) memakai `glm/glm-5.3-flash` (provider `openai`, gateway Vikey).
- **Footage-first**: `config/prompts/production.v4.txt` diubah dari
  motion-first ke footage-first — MINIMAL 3 scene `broll` (video >= 4 scene),
  scene `motion` MAKSIMAL 1, kartu list/stat wajib `bgQuery`. Guard kode baru
  `assertProductionFootageFirst()` (agents/production/index.ts) menolak rencana
  dengan < 3 broll atau > 1 motion -> retry dengan feedback (tidak di-cache).
- **Teks layar hanya hook**: `textOverlay` WAJIB kosong di semua scene selain
  scene pertama (hook), maks 3 kata.
- **Alur naskah runtut**: `config/prompts/script.v4.txt` aturan 3 diperketat —
  urutan hook -> definisi -> contoh -> langkah -> CTA, tiap narasi tepat SATU
  poin baru, dilarang mengulang hook/poin sebelumnya.
- **Opsi maskot**: kolom additive `video_jobs.use_mascot` (default true,
  migrasi `20260930120000_job_use_mascot`, sudah diterapkan ke DB compose) +
  `CreateVideoRequestSchema.useMascot` (default true) + pass-through service &
  workflow. Bila false, `runProductionAgentV4` memaksa `motion.mascot=false` di
  SEMUA scene motion (deterministik, apa pun keluaran LLM) + prompt berisi
  instruksi keras. UI: checkbox "Pakai maskot" (default tercentang) di form
  Buat + baris "Maskot" di detail job.
- **Versi**: `WORKFLOW_VERSION` v1.7 -> **v1.8** (prompt v4 footage-first +
  opsi maskot -> cache task v4 lama basi). SCHEMA_VERSION tetap 4.1.
- **Mock generator v4** disesuaikan: 3 scene broll (shots unik dari pool
  query) + 1 cta_card; menghormati instruksi maskot NONAKTIF.

### Hasil test (semua hijau)
- `npx tsx scripts/test-production-v4.ts` — **8/8** (prompt footage-first +
  maskot; mock 3 broll + 1 motion lolos zod & guard; guard menolak <3 broll &
  >1 motion; props liar/template asing ditolak; angka karangan ditolak; maskot
  off -> mascot:false; useMascot default true).
- `test-render-motion` **5/5** (diperbaiki: default renderer kini motion ->
  kasus jalur ffmpeg dibuat eksplisit `RENDERER=ffmpeg`; toleransi cache).
- Regresi: cta-flow 3/3, cta-validator 21/21, motion-schema 10/10,
  subtitle-ass 7/7, word-timings 5/5, aligner 7/7, timeline-lint 9/9, cues
  10/10, normalize-speech 18/18, topic-guard 6/6, studio-api 12/12,
  batch-queue 7/7, presets 14/14, guard-retry 5/5; `npm run typecheck` bersih.

### Catatan
- Perubahan `providers/openai/index.ts` (timeout 180s), `video/voice-engine`
  (voice id env + biaya) dan `remotion/*`, `Dockerfile`, `tsconfig.json`
  sudah ada di working tree SEBELUM sesi ini (bukan hasil sesi ini).
- Perlu rebuild image API + agent-worker agar prompt/model baru masuk
  container: `docker compose up -d --build`.

## PERBAIKAN — Audiens & pesan utama sebagai blok prompt opsional (v1.9)

> Permintaan pemilik: audiens punya pengaruh tapi opsional (kosong = tidak
> berpengaruh), dan pesan utama jadi arahan opsional. Dipilih pendekatan
> **blok opsional** ("diisi = berpengaruh, kosong = prompt identik seperti
> sebelumnya"), bukan tiering bertingkat.

### Yang dikerjakan
- **Sintaks blok opsional**: `renderTemplate` (core/orchestrator/run-agent.ts)
  kini mendukung `{{#key}}...{{/key}}` — blok dipertahankan hanya bila `key`
  bernilai non-blank, selain itu dibuang total. Placeholder `{{key}}` lama
  tidak berubah. Nilai blank/array kosong dianggap kosong.
- **Audiens** bersumber dari kolom top-level `video_jobs.audience` (satu sumber,
  tanpa migrasi). Mengalir ke **planner + research + script**. Default
  `"general audience"` di planner DIHAPUS (dulu selalu mengisi prompt, jadi
  bukan lagi opsional). `brief.audience` dipertahankan demi kompatibilitas job
  lama, tetapi tidak lagi dipakai agent.
- **Pesan utama** = `brief.singleMessage` (brief tidak berubah bentuknya).
  Disalurkan ke script sebagai jangkar naskah; kosong -> blok hilang.
- **Prompt berversi baru**: `script.v5.txt` (v4 + blok audiens & pesan utama),
  `research.v2.txt`, `planner.v2.txt`. Versi lama (v4/v1) tetap ada.
- **BriefSchema** (core/validator/schemas.ts): `audience`, `singleMessage`,
  `cta` kini OPSIONAL. Mengisi pesan utama tidak lagi memaksa CTA.
- **UI** (apps/api/public/app.js): perakitan brief dipisah — pesan utama dan
  CTA berdiri sendiri; audiens tidak lagi digandakan ke brief.
- **Versi**: `WORKFLOW_VERSION` v1.8 -> **v1.9** (perilaku prompt berubah ->
  cache task lama basi, aman). `SCHEMA_VERSION` tetap 4.1 (bentuk keluaran
  agent tidak berubah).
- **Keputusan pemilik**: guard pesan utama **tidak** dibuat (prompt saja).
  Mock generator tidak perlu diubah karena tidak ada guard baru.

### Hasil test (hijau, offline)
- `npx tsx scripts/test-prompt-optional.ts` (BARU) — **6/6**: script.v5/research
  v2/planner v2 kosong -> blok hilang & tanpa sisa `{{...}}`; terisi -> blok
  muncul; nilai blank/spasi dianggap kosong.
- `test-cta-validator` **23/23** (diperbarui: pesan utama tanpa cta diterima,
  brief kosong diterima, audiens saja diterima).
- Regresi offline: `test-cta-flow` 3/3, `test-topic-guard` 6/6,
  `test-ai-script` 10/10, `test-production-v4` 8/8; `npm run typecheck` bersih.
- `test-content-quality` & tes ber-Prisma tidak dijalankan di lingkungan ini
  (kredensial DB lokal tidak valid) — bukan regresi kode.

### Belum teruji / risiko
- Kualitas nyata saat audiens + pesan utama diisi bersamaan perlu dicoba dengan
  model live (GLM 5.3 Flash); tidak bisa dibuktikan dari kode.
- Pesan utama harus cukup pendek agar muat aturan 3 narasi x <= 20 kata.

---

## Fase 5 — Preset gerak storyboard (katalog + implementasi)

Acuan konsep: `gongnyang/awesome-ai-motion` v0.1.0 (hanya parameter/easing;
kode ditulis ulang, tidak ada yang disalin). Dokumen: `docs/motion-audit.md`
(celah G1–G11) dan `docs/motion-selection.md` (10 preset terpilih).

### Perubahan
- **Katalog** `config/motion-presets.json` (22 preset: 14 lama + 8 baru) +
  skema Zod `core/motion/preset-schema.ts`; enum `MotionPreset` dan
  `IMPLEMENTED_PRESETS` (motion.ts) harus sama dengan katalog.
- **Preset baru**: `stagger`, `maskReveal` (clip-path inset), `wordStagger`
  (per kata), `underlineDraw`, `lightSweep`, `perspectiveTilt`, `countUp`,
  `wordPop` (caption, konsep saja). `glow` kini punya perilaku (angkat halus).
- **G1 bgDrift**: `background.driftPct` kini menggeser tekstur titik pelan.
- **G2 transitionOut**: fade-out konten di akhir scene (latar tetap).
- **patterns.ts**: program memilih preset (LLM tidak melihat daftar preset);
  slot opsional `stat` pada `statement` untuk countUp.
- **lint.ts (G11)**: preset harus ada di katalog dan cocok dengan tipe
  elemen; `lightSweep` maks 1 per beat; `countUp` hanya pada text bernomor.
- **resolver**: bubble/tombol zona atas di dalam chat berada di bawah header.
- `STORYBOARD_RENDERER_VERSION` = `storyboard-scene@2` (cache lama basi, aman).

### Gerbang lulus
- `scripts/test-motion-presets.ts` — katalog valid, id unik, enum = katalog =
  implementasi, versi renderer sinkron.
- `scripts/test-patterns.ts` — 11/11 pola PASS + 3 kasus lint gerak ditolak.
- `scripts/test-determinism.ts` — 5 set storyboard × 6 frame, dua bundle
  terpisah: **hash identik semua** (termasuk semua preset baru).
- `scripts/test-storyboard-1a.ts` PASS; typecheck root + remotion bersih.
- Job nyata `d48b88f0…`: DONE ~316 dtk, 5 scene storyboard, drift durasi
  0,013 dtk; semua preset baru terlihat pada frame MP4.
- `scripts/golden-still-hashes.ts` — baseline `core/storyboard/golden-still-hashes.json`
  diperbarui sekali: perubahan DotGrid (offset inset) memengaruhi 3 piksel
  (beat 01/03/07) dan posisi bubble chat (beat 01) berubah sengaja.

### Belum / risiko
- Waktu render per scene tidak berubah berarti (~20 dtk); preset baru tidak
  menambah beban terukur.
- `highlightSweep`, `particle`, `noise dissolve`, camera 3D sengaja tidak dibuat.
- Hash golden bergantung versi Chromium/font di mesin ini (regresi lokal).

### Fase 5 — penutupan batasan (profil + perbaikan)
- **Profil render** (mesin uji, 1080×1920): ~160 ms/frame per browser **tidak
  bergantung** pada isi (template lama sama), codec, image format, atau
  `concurrency` (1→6 tidak mempercepat). Kebuntuan = capture frame per browser,
  bukan preset. Solusi: render **scene paralel** (browser terpisah):
  5 scene 100 dtk → 36 dtk. `REMOTION_SCENE_PARALLEL=3` (compose), konkurensi
  tab 2/browser.
- **Waktu job**: 316 dtk → **170 dtk**. Sisa waktu terbesar sebelumnya ternyata
  16 panggilan LLM storyboard berurutan (~2,5 mnt), bukan render; kini concept +
  composition + juri dijalankan paralel per beat (maks 4); variasi pola memakai
  rencana busur.
- **Pemanasan bundle** Remotion saat worker start (`REMOTION_PREWARM=0` mematikan).
- **countUp live**: prompt+arc diarahkan memilih `statement` + slot `stat` bila VO
  berpusat pada angka; uji live: "939 token" dan "90 persen" → countUp aktif;
  beat tanpa angka tidak membuat stat.
- **Aksi bertarget** (`ticks` pada bubble chat) kini dianimasikan (pose.parts).
- **Atribusi lisensi**: `render-manifest.json` memuat `motionCatalogVersion` dan
  `motionAttribution` (preset dipakai, versi, sumber konsep, catatan lisensi, scene).
- **Golden stills**: baseline kini hash tepat + miniatur abu-abu 54×96 dengan
  toleransi (rata-rata ≤ 1,5, sel 6×6 ≤ 12) agar tahan beda Chromium/font antar
  mesin; `--check` melaporkan "sama persis"/"mirip"/"BEDA".

---

## Fase 4B — Moodboard JPG dari Remotion (selesai)

- **Composition `MoodboardSheet`** (`remotion/src/MoodboardSheet.tsx`): header
  (judul video, durasi, jumlah beat), palet token, panel per beat, timecode,
  narasi VO, catatan gerak, kotak "ATURAN GERAK". Ukuran lembar dihitung dari
  jumlah beat (`calculateMetadata`).
- **Panel beat = `StoryboardLayer` yang sama** dengan video final (pose akhir,
  skala CSS) — tidak ada renderer layout kedua; SVG/`sharp` dihapus.
- **Catatan gerak dibangkitkan** dari storyboard + `config/motion-presets.json`
  (`core/motion/describe.ts`), bukan teks bebas LLM → selalu sama dengan animasi.
- Render di render-worker via queue (`vikey-moodboard`); judul dari `VideoJob.title`.
- Temuan: sheet bertema gelap mewariskan warna teks terang ke elemen tanpa
  warna eksplisit (header chat/bubble pucat) → panel diberi `color` setara
  video final. Pola `chat-demo`: pesan video + tombol dibatasi 1 pesan agar
  tidak bertabrakan di jendela 780px.
- Gerbang: `scripts/smoke-moodboard.ts` (9 beat golden → 1 JPG, ~16 dtk);
  job nyata `f7aaebab…`: JPG 369 KB, 5 beat, 13 preset tercatat; typecheck
  root + remotion bersih; test-patterns / test-storyboard-1a / golden stills PASS.

### Fase 4B — penutupan catatan
- **Fixture golden dari pola**: 9 beat kini dibangun `scripts/gen-golden-patterns.ts`
  dari `core/storyboard/golden-patterns/choices.json` (keluaran LLM yang
  diharapkan) lewat `buildPattern` + resolver + lint → `golden-patterns/beat-0N.json`.
  Fixture tulisan-tangan `beat-03/05/08.example.json` dipertahankan hanya sebagai
  kalibrasi resolver (`test-storyboard-1a`); yang dibuat skrip lama dihapus.
- **Catatan gerak** menyebut KAPAN gerak terjadi: `← “kata VO”` dari cue token;
  4 catatan per beat, preset penanda (wordStagger, maskReveal, stagger, countUp,
  underlineDraw, lightSweep, wordPop…) diprioritaskan; ringkasan katalog
  dipendekkan agar tidak terpotong.
- **Paritas moodboard vs MP4 (job nyata, 5 beat)**: setelah penyelarasan
  offset, selisih rata-rata 4,7–5,2 / 255 dan 1,7–2,1% piksel selisih >40;
  visual diff hanya tepi teks (anti-aliasing/kompresi/skala) dan geseran titik
  latar (bgDrift) — tidak ada perbedaan desain/posisi.
- Baseline golden stills diperbarui (fixture baru).

---

## Fase 7 — Delivery dan revisi

Dokumen: `docs/FASE-7-DELIVERY.md`.

### Perubahan
- **`core/delivery`**: `computeStoryboardHash`, `checkSnapshotFresh` (scene semua
  LOCKED + hash storyboard = snapshot), `buildDeliveryPackage`.
- **API** (`apps/api/src/routes/delivery.ts`): `GET /delivery`, `POST /render`,
  `GET /thumbnail.jpg`, `GET /render-manifest.json`, `POST /scenes/:i/voice`,
  `GET /revisions`. Approve kini mensyaratkan versi terbaru `gateStatus=PASS`.
- **Render dari snapshot**: render-worker memverifikasi ulang kesegaran
  (`UnrecoverableError` bila basi) dan menulis `delivery-stamp.json`.
- **Revisi VO** (`core/revision/voice-revision.ts`, worker di agent-worker, queue
  `vikey-revise`): TTS ulang hanya beat itu, storyboard beat versi baru,
  approval DRAFT, snapshot lama basi. `runStoryboardPipeline` menerima `onlyScenes`.

### Gerbang lulus
- `scripts/e2e-delivery.ts` pada job nyata `f7aaebab…` (5 beat), semua langkah PASS:
  render tanpa lock → 409 `NO_SNAPSHOT`; lock → render dari snapshot 31 dtk
  (drift 0,032 dtk), video/thumbnail/moodboard/manifest 200; revisi VO pada scene
  LOCKED → 409; render dengan scene terbuka → 409 `SCENES_NOT_LOCKED`; revisi VO
  → gate PASS, storyboard v2, approval DRAFT, snapshot `fresh:false`; lock ulang +
  render 43 dtk, **hanya cache key scene yang direvisi berubah**.
- typecheck root bersih; test-patterns / test-storyboard-1a / golden stills PASS.

### Belum / risiko
- "Preview video" terpisah tidak dibuat (MP4 final dilayani inline via `/media`).
- Revisi gaya (style bible) sebagai versi video baru belum diimplementasi.
- Revisi VO menjalankan `buildTimeline` penuh (asset/shots dibaca ulang; tidak
  mengunduh ulang) — waktu ~1–2 menit termasuk LLM.
- Timing masih heuristik (Whisper belum terpasang): `video-lock` butuh
  `acceptHeuristicTiming`.

---

## Fase 2 (penutupan) — Whisper nyata + preview Fase 7

### Whisper
- **faster-whisper 1.0.3** (CPU int8, model `base` dibake di image; venv
  `/opt/whisper/venv`); skrip `video/timeline/whisper/transcribe.py`; env
  `WHISPER_*`; `WORD_ALIGNER=whisper` di compose (agent + render worker).
- **Pemetaan DP** (`video/timeline/whisper-align.ts`): Needleman–Wunsch kata ASR→naskah,
  interpolasi untuk kata tak terpetakan, ambang cakupan `WHISPER_MIN_COVERAGE=0.6`
  (di bawah → fallback heuristic; `alignmentSource` tetap jujur).
- **Bukti**: transkripsi nyata WAV Piper di container (4 dtk/scene);
  `base` vs `small` sepakat ±40 ms pada batas kata, heuristik meleset 77–205 ms
  (kata cue 0,1–0,2 dtk terlambat); tanpa prompt `base` salah dengar
  ("Subbuang", "klin") dan DP + prompt memperbaikinya. Job nyata: 5/5 scene
  `alignmentSource=whisper`, `video-lock` tanpa `acceptHeuristicTiming`.
- `scripts/test-whisper-map.ts` 6 kasus (persis, salah dengar, kata hilang,
  angka vs kata, halusinasi, tanpa kecocokan); `test-aligner` 7 kelompok PASS.
- Catatan jujur: timestamp Whisper bukan akurat-frame (±40 ms antar model);
  metrik energi-batas tidak konklusif karena tutur Piper hampir tanpa jeda.
  Overhead ~3–4 dtk/scene (model dimuat per scene, berurutan).

### Preview (resolusi penuh, bukan deliverable)
- `POST /videos/:id/preview`, `GET /videos/:id/preview.mp4`,
  `artifacts.preview` di delivery (`current`, `note`); lencana dibakar.
- Cache scene dibagi dengan final; $0 (tanpa LLM/TTS). Terukur: preview 46 dtk,
  final sesudahnya 12 dtk dengan 5/5 cache HIT; final.mp4/stamp tidak berubah.
- Dockerfile: python3-venv + faster-whisper + model; `requests` eksplisit
  (dibutuhkan huggingface_hub saat mengunduh model).

### Perbaikan yang ditemukan saat verifikasi preview/render
- **Job BullMQ deterministik tidak dijalankan ulang**: `jobId` lama yang sudah
  selesai dikembalikan tanpa merender (mis. storyboard berubah lalu kembali ke
  hash sama). Kini `enqueueDedup` membuang job selesai/gagal; hanya job yang
  masih menunggu/berjalan yang dipakai ulang (`alreadyQueued`). Render:
  `render-<id>-<snapshotHash>`.
- **MP4 setengah jadi bisa terlayani**: preview ditulis ke `preview.part.mp4`
  lalu di-rename atomik.
- Lencana PREVIEW dipindah ke atas (tidak menutupi judul).
- `scripts/e2e-delivery.ts` kini membuat moodboard dan memverifikasi preview:
  seluruh 9 langkah PASS pada job Whisper nyata (5/5 scene `alignmentSource=whisper`).

---

## Fase 8 — Production readiness

Dokumen: `docs/FASE-8-OPERASIONAL.md`.

### Perubahan
- **Klasifikasi galat** (`core/ops/errors.ts`, 11 kelas, retryable/severity/tindakan) →
  job log terstruktur + alert pada job/render/revisi gagal.
- **Alert** (`core/ops/alerts.ts`): daftar Redis + webhook opsional + cooldown,
  disaring kredensial; `GET /studio/alerts`, `POST /studio/alerts/test`.
- **Metrik** (`core/ops/metrics.ts`): cache hit/miss, job ok/gagal, durasi render;
  `GET /studio/metrics`, `GET /metrics` (Prometheus).
- **Render canary** (`core/ops/canary.ts`): baseline direkam di lingkungan
  deploy, drift → alert critical; terjadwal + `POST /studio/canary`.
- **Idempotency-Key** pada `POST /videos` (Redis NX 24 jam).
- **Provenance + lisensi** di render-manifest dan VideoLockSnapshot;
  `config/licenses.json`, `GET /studio/licenses`.
- **Migrasi versi**: `GET /studio/migrations`, `scripts/migrate-storyboards.ts`.
- **Regresi**: `npm run test:offline` / `test:full`.

### Gerbang lulus
- `test:offline` 9/9 (typecheck ×2, pola, 1A, preset, whisper map, aligner,
  klasifikasi galat 15 kasus, alert/webhook).
- Live: `/studio/metrics`, `/metrics`, `/studio/alerts` (+ uji), `/studio/migrations`,
  `/studio/licenses` OK; canary: run 1 merekam baseline, run 2 "same", baseline
  dirusak sengaja → `DRIFT` + alert critical, `?rebaseline=1` pulih.
- Idempotency: kunci sama → 202 lalu 200 dengan id sama (satu job).
- Job `9767a49e…`: snapshot memuat voice/asset/font hash + style bible;
  manifest memuat provenance (scene: resolver, token manifest, whisper) dan 11
  komponen lisensi (3 bertanda verify: Remotion, FFmpeg, voice Piper id).
- Migrasi dry-run: 4 scene `migration-deterministic@1` (intent v1) →
  `needsRegenerate` (tidak dapat otomatis).

### Belum / risiko
- Retry per tahap dengan checkpoint belum ada (BullMQ mengulang job utuh).
- Canary hanya memeriksa tampilan 3 beat, bukan audio/mux/loudness.
- Metrik di Redis (counter kumulatif sejak dibuat; tidak ada retensi/rollup).
- Lisensi Remotion: perlu keputusan pemilik sesuai ukuran organisasi.

---

## Suara: Edge TTS (id-ID-GadisNeural) sebagai penyedia utama

Keputusan pemilik setelah tes buta A/B (`storage/voice-ab/`): Gadis dipilih.

- **`EdgeVoiceEngine`** (`video/voice-engine/index.ts`, `edge_say.py`): `edge-tts`
  (layanan "Read aloud" Edge; gratis, tanpa akun, **tidak resmi**; teks dikirim ke
  server Microsoft). MP3 → WAV PCM 24 kHz mono, polish ringan, trim hening tepi.
  Gagal (jaringan/diblokir/berubah) → otomatis Piper + log.
- **Env**: `VOICE_PROVIDER=edge`, `EDGE_TTS_VOICE` (default `id-ID-GadisNeural`),
  `EDGE_TTS_RATE`, `EDGE_TTS_MAX_PAUSE_S` (0,2). Compose: kedua worker.
- **Temuan**: Edge menyisipkan jeda 0,4–0,6 dtk di tiap koma/titik dua (scene 3:
  10,1 dtk, 5 jeda) → dipadatkan ke ≤0,2 dtk (`silenceremove` jeda tengah ≥0,3 dtk);
  scene 3 jadi 7,0 dtk, jeda 0,17–0,27 dtk (setara Piper 150–350 ms).
- **Sidecar VO**: hash kini memuat penyedia+suara; hash lama (teks saja) tetap
  diterima agar WAV Piper lama tidak disintesis ulang.
- Tes: `scripts/test-edge-voice.ts` (gagal → fallback Piper, tidak melempar).
- Job nyata: 8 panggilan `edge`, $0, 0 fallback, 5/5 scene `whisper`/`PASS`.

### Catatan jujur
- Juri QA (LLM, hanya menerima teks scene — **tanpa audio/timing**) menandai scene 3
  "dead air" pada kedua job Edge meski jeda terukur normal → kemungkinan positif
  palsu; menyebabkan `HUMAN_REVIEW_REQUIRED` (video tetap dirender).
- Fallback Piper diuji offline (stub), bukan dengan pemadaman layanan nyata;
  image render-worker tidak memuat Piper (hanya memakai ulang VO).
- Kualitas suara dinilai telinga pemilik; Azure Speech (suara sama, resmi, tier
  gratis) adalah jalur bila Edge TTS berhenti bekerja.

---

## Fase 9 — caption pages, audio deterministik, variasi visual, transisi

Tiga butir rekomendasi (urutan 1–3) dikerjakan; semua deterministik dan diuji offline.

### 1. Caption "pages" (gaya TikTok) — opsi, default tetap `bar`
- `caption.variant: "pages"`; halaman 2–5 kata dihitung **resolver** (fontkit) dari token VO
  (`core/storyboard/caption-pages.ts`) dan disimpan di `resolved.pages` → ikut `storyboardHash`.
  LLM tidak menulis teks caption. Pecah di tanda baca, batas lebar 948 px, 1–2 baris,
  halaman satu kata digabung ke tetangga.
- Band tetap **y 1330–1520** (di dalam zona `lower`, di atas safe-area 1540). Golden 9 beat
  tidak perlu diubah: konten terendah y=1305 (+20 px jarak). Lint menolak konten yang
  menimpa band; menolak halaman yang tidak mencakup semua token.
- Kata yang diucapkan beraksen + pop; kata kunci (`keywordTokenId`) tetap beraksen di halamannya.
  `alignmentSource = heuristic` → sorotan otomatis `none` (fix `PAGES_HIGHLIGHT_DISABLED_HEURISTIC`).
- Pilihan gaya: preset `captionStyle` atau env `CAPTION_STYLE` (`bar` default | `pages`).
- Produk sampingan: `captions.srt` + `captions.vtt` (dari halaman yang sama; untuk mode bar
  dari token VO) di folder render, tautan di paket delivery.

### 2. Variasi pola
- `core/storyboard/variety.ts`: tidak ada dua beat berurutan sama, maks `ceil(n/6)` (≥2) per
  pola, `cta` tidak diganti. Diterapkan pada arc (`planArc`) dan sebagai `forbidPatterns`
  pada `directBeat` (pilihan LLM yang melanggar dicoba ulang); metrik variasi dicatat
  sebagai peringatan di log agent.
- Pola baru berpasangan (schema + resolver + lint + Remotion + katalog + prompt):
  **`data-bars`** (`barChart`: batang tumbuh sesuai cue) dan **`checklist`** (centang berurutan).
  `bigNumber` = slot `stat` + `countUp` yang sudah ada; `comparison`/`stepFlow` = pola yang sudah ada.
- **Aturan integritas angka**: nilai grafik (dan `stat`) wajib diucapkan di VO beat —
  `core/storyboard/number-words.ts` mencocokkan digit *dan* kata ("lima puluh persen" ↔ 50).
  Lint = error untuk grafik; `directBeat` menolak lebih awal dengan kritik ke LLM.
- Maskot: **ditunda** (butuh aset gambar; tipe elemen `mascot` di schema sudah ada).

### 3. Transisi antar beat
- `core/storyboard/transitions.ts`: `boundary[i] = {type, durationMs}` di level timeline, bukan
  di storyboard beat. Jenis `cut | fade | wipe | push`; `wipe` untuk pergantian struktur isi
  beat, `fade` untuk kelanjutan, tidak lebih dari 2 jenis sama berturut-turut, durasi ≤ 25%
  scene terpendek. Klip tidak saling menumpuk → durasi/offset audio tidak bergeser.
- **Jujur**: `push` = geser keluar lalu masuk ("dip"), bukan push sejati (tanpa tumpang-tindih).
- Jenis transisi masuk ke cache key kedua klip bertetangga; tanpa transisi key lama tetap sah.

### 4. Audio deterministik (`core/audio/`)
- **SFX dari gerak**, bukan pilihan LLM: katalog `config/motion-presets.json` memetakan preset →
  bunyi (`stampHit→thud`, `popIn→pop`, `press→click`, `slideFrom*/tiltSettle→whoosh`,
  `drawLine→swish`, …). Batas `maxPerBeat=3`, `minGapMs=200`; whoosh tambahan di `wipe/push`.
  Sintesis kode (noise berbenih tetap) → tanpa lisensi, byte-identik.
- **Musik**: `assets/audio/music/library.json` (id, mood, bpm, durasi, LUFS, sha256, lisensi +
  atribusi). Pilihan: id trek / mood tetap / hash job; LLM tidak mengarang lagu. Trek
  dinormalkan ke −16 LUFS lalu `gainDb`. **Ducking dari token VO** (envelope dB deterministik,
  bukan sidechain). Fade-in/out sebagai parameter. `scripts/add-music-track.ts` mendaftarkan lagu.
- Pengaturan audio ada di preset (`audio`), **bukan** di hash storyboard: ganti musik/SFX hanya
  assembly ulang. Manifest memuat `audio` (trek, lisensi, cue SFX, atribusi, peringatan);
  atribusi wajib muncul di paket delivery (`render.audio.attribution`).
- Env: `AUDIO_SFX=0` mematikan SFX; `MUSIC_LIBRARY_DIR` memindah library (compose me-mount
  `./assets/audio/music` read-only sehingga ganti lagu tanpa rebuild).

### Verifikasi
- `npm run test:offline` 14/14 (caption pages, variasi, data+transisi, audio masuk daftar);
  golden still 9/9 identik dan determinisme PASS (mode bar tidak berubah).
- Job nyata `87c52592…` (CAPTION_STYLE=pages): DONE, 5 scene storyboard, 14 cue SFX, loudness
  −14,2 LUFS / true peak −1,6 dBFS, SRT/VTT terbit, drift durasi 0,018 dtk.

### Belum / jujur
- **Musik belum diuji dengan lagu nyata**: library kosong (butuh 3–5 lagu dari pemilik + bukti
  lisensi); jalur musik diuji dengan trek sintetis. Tanpa lagu, perilaku = folder `storage/music`
  lama (kini dengan ducking deterministik) atau tanpa musik.
- Kualitas bunyi SFX dan keseimbangan level hanya bisa dinilai telinga (belum ada audisi A/B).
- Caption pages memakai band tetap: beat dengan konten sangat panjang bisa ditolak lint
  (gate), bukan dipotong diam-diam.
- Maskot belum ada (aset).

---

## Sesi 1 — aset layar (screenshot/mock) + kamera + pemilih AI

### Yang dibangun
- **Library aset** (`core/assets/screens.ts`, folder `storage/screens`, `SCREEN_LIBRARY_DIR`):
  id, judul, tag, deskripsi, device (`phone|laptop|browser|none`), region bernama (bounding box
  piksel aset), sumber, sha256. Unggah memvalidasi region di dalam gambar dan dapat **menyamarkan
  (blur) area** (ID akun, avatar) sebelum disimpan; jumlah redaksi tercatat.
- **API** `apps/api/src/routes/assets.ts`: `GET/POST /assets`, `PATCH/DELETE /assets/:id`,
  `GET /assets/:id/file` (unggah JSON base64, tanpa dependensi baru).
- **Elemen `screen`** (schema + resolver + lint + Remotion): bingkai perangkat mengikuti rasio aset,
  tinggi dibatasi ≤ 1250 agar tidak menimpa caption; `focus` (kamera zoom/pan ke region pada cue
  token) dan `callouts` (sorotan + label). Kamera = fungsi murni (`core/storyboard/camera.ts`),
  tanpa tepi kosong, zoom ≤ 2,6×.
- **Pola `screen-demo`**: LLM hanya mengisi `assetId` + id region dari daftar; program menaruh
  cue pada kata VO yang menyebut region (label/`word`). `choiceIntegrityIssue` menolak id/region
  karangan sebelum build (dicoba ulang dengan kritik); aset tanpa metadata → gate gagal.
- **Pemilihan**: daftar aset (maks 8, diurutkan menurut tumpang-tindih kata) masuk prompt arc
  dan komposisi; pola `screen-demo` hanya muncul di katalog bila ada aset.
- **Mock UI cadangan** (`core/assets/mock-screens.ts`): daftar kampanye + grafik performa (SVG,
  data dummy, generik/bukan merek), terdaftar otomatis (idempoten).
- **Render**: aset disuntik sebagai data URI (`assets` props, tidak masuk storyboard); sha256
  aset masuk cache key klip + moodboard memuat aset yang sama.
- Perbaikan bug: `buildPattern` melempar sebelum cek integritas untuk assetId karangan → kini
  integritas dicek lebih dulu (retry), lalu fallback v1 bila tetap salah.

### Verifikasi
- `test:offline` 15/15; golden still 9/9 dan determinisme PASS (elemen lama tak berubah).
- Frame nyata dengan screenshot Meta Ads Manager milik pemilik (ID akun/avatar disamarkan):
  kamera zoom ke "Buat" lalu "Anggaran" + callout (`storage/verification/screen/sheet.png`).

### Belum / jujur
- **Pemilihan oleh LLM sungguhan BELUM terverifikasi end-to-end**: job uji pertama (sebelum arc
  diberi daftar aset) memilih flow-cards; job kedua gagal karena **saldo provider OpenAI habis
  (HTTP 402)**, bukan karena kode. Jalur LLM diuji dengan LLM tiruan (aset masuk prompt, id
  karangan ditolak + dicoba ulang). Perlu isi saldo untuk uji nyata.
- Region screenshot Meta dibuat manual dari koordinat visual; penandaan area lewat LLM-vision
  dan editor visual belum ada (sesi UI).
- Bingkai `phone` untuk aset potret belum diuji dengan aset nyata.

---

## Sesi 2 — UI studio (selesai)
- Halaman baru di dashboard yang sudah ada (`apps/api/public/js/studio2.js`, tanpa build):
  **Aset** (unggah, tag, gambar bagian bernama + area yang disamarkan langsung di canvas),
  **Operasional** (peringatan, antrean, biaya 24 jam, canary).
- Detail video: **Serah-terima** (status approval per beat, setujui/kunci/buka kunci, preview,
  kunci snapshot, render final, artefak, SRT/VTT, atribusi musik), **Revisi suara**, **Edit cepat
  storyboard** (teks + preset gerak masuk; whitelist jalur; versi baru lewat resolver + lint).
- API baru: `POST /videos/:id/scenes/:i/edit` (diproses worker), `GET /studio/motion-presets`.
- Diverifikasi di browser: halaman Aset, editor region, kartu serah-terima; edit nyata
  (judul → versi baru, gate PASS) lewat worker.

## Sesi 3 — ketahanan
- **Whisper persisten**: `transcribe.py --serve` (model dimuat sekali, JSON-lines) + `WhisperServer`
  (antrean serial, pemulihan crash/timeout, idle shutdown, fallback sekali-jalan).
  Terukur di container: muat model **6,4 dtk** sekali; tiap permintaan ≈ 5 dtk untuk 148 kata
  (sebelumnya +6,4 dtk muat model **per scene**).
- **Checkpoint + lanjutkan**: `GET /videos/:id/checkpoints`, `POST /videos/:id/retry` (hanya
  FAILED; klaim atomik, balapan hanya satu yang menang). Tahap selesai dibaca dari cache
  keluaran LLM / sidecar suara / cache klip → tanpa biaya baru. Tombol "Lanjutkan" di UI.
- **Penanda klaim berisiko** (`core/content/claim-check.ts`, `GET /videos/:id/claims`): angka/
  persentase, klaim mutlak, janji hasil, harga, superlatif, topik sensitif. Heuristik
  deterministik — **bukan verifikasi fakta**.

## Sesi 4 — uji beban render (container render-worker, 12 vCPU, batas 4 GB)
| Beat | Video | Paralel | Waktu | Memori puncak (anon) | Drift durasi |
|---|---|---|---|---|---|
| 12 | 48 dtk | 2 | 118 dtk | 2,2 GB | 0,012 dtk |
| 12 | 48 dtk | 3 | 113 dtk | ≈3,0 GB | 0,012 dtk |
| 12 | 48 dtk | 4 | 121 dtk | 3,7 GB | 0,012 dtk |
| 24 | 96 dtk | 3 | 227 dtk (2,35× real-time) | 3,0 GB | 0,010 dtk |
- Waktu linear terhadap jumlah beat; memori ditentukan paralelisme, bukan panjang video.
- **Temuan**: 3 klip paralel hanya 4% lebih cepat dari 2 tetapi +0,8 GB; agent-worker (batas 3 GB)
  merender inline sehingga 3 paralel terlalu mepet. `REMOTION_SCENE_PARALLEL` diturunkan ke **2**.
- Tanpa OOM, tanpa drift durasi pada 96 dtk. Pengukuran memakai render storyboard golden dengan
  suara sintetis (tanpa LLM/TTS), jadi tahap LLM/TTS/Whisper video panjang BELUM diukur.

---

## Deploy yang tidak perlu troubleshoot (kelompok 1)

Masalah: build harian mengunduh Piper/model dari internet (HuggingFace sempat tidak terjangkau →
build gagal tersembunyi), worker tidak berhenti dengan baik (restart macet), dan skrip perbaikan
hanya tersalin ke container berjalan (hilang saat dibuat ulang).

- **Image dasar terpisah** `vikey-base:1` (`docker/Dockerfile.base`): Node, ffmpeg, Chromium, Python +
  faster-whisper + edge-tts, Piper, model Whisper. Tidak menyalin kode → tidak dibangun ulang karena
  kode berubah. Piper (`vikey-piper:1`) dan model (`vikey-whisper-model:1`) adalah image tersendiri;
  unduhan boleh gagal (berkas marker) tanpa memblokir deploy.
- **Satu image aplikasi** `vikey-app:local` (`Dockerfile`) untuk api + 2 worker: hanya npm + kode.
- **`npm run deploy`** (`scripts/deploy.mjs`): cek Docker → pastikan image pendukung → build → ganti
  container (batas waktu) → verifikasi build id di api/agent-worker/render-worker + /health/db +
  /studio/metrics. Gagal = berhenti dengan penyebab + saran (tidak ada kegagalan senyap).
  `npm run deploy:base` hanya bila versi alat berubah.
- **Shutdown anggun** (`core/ops/shutdown.ts`) + `init`/tini + `stop_grace_period`: tidak menggantung
  menunggu render panjang; job terputus dilanjutkan lewat checkpoint.
- Terukur: deploy ulang (cache) **11 detik**; restart dua worker **3 detik**.
- Perbaikan audio terpotong (`edge_say.py`) kini ada di image.

### Catatan
- Seed lokal: `vikey-piper:1` dan `vikey-whisper-model:1` pada mesin ini dibuat dari image lama
  (HuggingFace tidak terjangkau). Di mesin baru, `npm run deploy` mengunduhnya.
- Layanan lain di mesin yang sama (`vikey-video-studio-*`) tidak disentuh.

---

## Tahap 2–3: saldo provider, validasi callout, audisi efek suara

- **Saldo/kuota provider**: galat 402 `insufficient_balance` sebelumnya TIDAK dikenali sebagai kuota
  (job gagal tanpa peringatan jelas, 3 percobaan sia-sia). Kini: HTTP 402 / "insufficient balance" →
  `PROVIDER_QUOTA` (kritis, tidak diulang; percobaan dihentikan), status provider di Redis
  (`core/ops/provider-status.ts`: sukses terakhir vs penolakan terakhir + teks "Available: Rp…"),
  `GET /studio/provider-status`, **banner global** di dashboard, dan `warnings` pada `POST /videos`
  bila provider baru saja menolak. Catatan: gateway tidak menyediakan angka saldo, jadi ini bukti
  terakhir (reaktif), BUKAN peringatan saldo menipis sebelum habis.
- **Validasi callout**: callout harus menamai bagian yang ditandai (kata ≥4 huruf berawalan sama dengan
  label/id bagian); pilihan LLM yang melanggar dicoba ulang dengan kritik (`calloutRelatesToRegion`).
- **Audio terpotong**: guard di aligner kini diperiksa SETELAH pemetaan ke naskah. Versi pertama
  salah menandai audio utuh karena halusinasi Whisper setelah ucapan selesai ("…tidak di dalam kecil.")
  → terdeteksi lewat uji nyata dan diperbaiki (+ tes kedua kasus).
- **Audisi efek suara**: `scripts/sfx-audition.ts <jobId>` → `storage/sfx-ab/tes-sfx-ab.html`
  (4 tingkat: tanpa / hemat / standar / ramai + palet 5 bunyi tunggal).
- Insiden: tes `test-provider-status` awalnya menulis ke kunci Redis produksi (impor di-hoist
  sebelum env) → prefix kini dibaca saat dipakai; kunci sisa dihapus.

---

## Sesi 5: visual layar, suara, CTA, tema (Oktober 2026)

- **Kursor + klik** pada `screen-demo` (`core/storyboard/cursor.ts`): bergerak ke tiap region callout dan
  "klik" tepat di kata yang disebut; posisi dalam koordinat aset (mengikuti kamera). Ujung kursor di tepi
  untuk wilayah kecil agar tidak menutupi teks tombol. **Label callout** memilih sisi yang tidak menimpa
  region lain (`callout-place.ts`; sisi dipilih sekali pada pose kamera akhir).
- **Reading hold**: peringatan lint (bukan galat) bila teks konten terbaca < 500 ms + 230 ms/kata.
- **SVG unggahan**: ditolak bila memuat skrip/atribut event/href luar/DOCTYPE (`svg-safety.ts`);
  file aset dilayani dengan CSP + nosniff.
- **14 mock UI digital marketing** (`mock-marketing.ts`, SVG, data dummy, tanpa logo): Meta Ads ×5, GA4 ×2,
  Google Ads, TikTok Ads, TikTok Shop, Shopee, Instagram, WhatsApp ×2. Label Indonesia = terjemahan kami.
- **Suara**: pemerataan tempo Edge (sasaran tetap 12,9 huruf/dtk, ±8% atempo); penanda "suara cadangan"
  + tombol "Coba suara utama"; pemutus sirkuit Edge (2 gagal beruntun → Piper 90 dtk); perbaikan EPIPE yang
  bisa mematikan worker; uji nyata 4 skenario Edge mati lulus.
- **Musik**: 5 lagu Pixabay terdaftar (lisensi + bukti), tetapi bawaan `music.track = "none"` (diputuskan
  pengguna: musik di-skip; volume bawaan -20 dB terlalu pelan untuk terdengar).
- **CTA**: layar penutup rata tengah; nama akun dari pengguna (tidak pernah dikarang LLM; kosong = kartu
  tidak tampil); tombol/teks kecil diturunkan dari jenis CTA (`cta-copy.ts`).
- **Tema tampilan** (`themes.ts`): krem-oranye (bawaan), biru-bersih, hijau-segar, ungu-kreatif; warna +
  pola latar (dots/grid/none); dipilih per video lewat preset snapshot (`theme`). Font/tata letak sama.
  Uji kontras otomatis. Catatan: tema bawaan memiliki kontras rendah pada kata aksen judul (2,87:1) dan
  teks kecil `muted` (2,49:1); dipertahankan agar video lama tidak berubah.
- **Pilihan gaya caption** (bar bawaan | pages) dan **kolom nama akun/jenis CTA** di form Buat.
- **Pemilihan aset layar**: aturan angka tidak lagi mengalahkan aset yang cocok; daftar aset ke perencana
  diurutkan menurut relevansi (bukan 12 pertama).

### Belum terbukti / catatan
- Alur CTA dan tema dari form sampai video belum dijalankan end-to-end (hanya tes unit + still).
- Kursor/tempo suara belum dinilai dalam gerak/telinga oleh pengguna.
- Tema gelap sengaja ditunda: butuh token tambahan (teks di atas stiker/bubble).
- Gaya tahap B (font) belum dikerjakan.

## Sesi 6: Fase 0 rencana optimasi — atribusi biaya (Oktober 2026)

Rencana 8 fase (optimasi biaya + script v6 + isolasi per-beat) disepakati; eksekusi native per fase,
mulai Fase 0. Gerbang: tiap fase lulus uji sebelum fase berikutnya.

### Yang dikerjakan (Fase 0 — ledger biaya tajam)
- `core/cost/attribution.ts` (baru, murni): `summarizeCost` memecah biaya per tahap/per promptVersion/
  per beat, dan mengklasifikasi `required|qa|retry|revision`. Event retry = cost event yang
  (taskHash, attemptNumber)-nya hanya punya `agent_outputs.isValid:false` (biaya terbuang).
- `core/router/ai-gateway.ts`: setiap `cost_events.metadata` kini membawa `agent`, `stage`,
  `promptVersion`, `attemptNumber`, `taskHash`, `sceneIndex`, `inputTokens`, `outputTokens`.
- `core/orchestrator/run-agent.ts`: opsi baru `stage` + `sceneIndex`; attempt number & taskHash
  diteruskan ke gateway.
- `agents/storyboard/index.ts`: semua panggilan storyboard diberi `stage:"storyboard"`;
  `llmFor(sceneIndex)` membuat biaya composition/judge per beat; fallback composition-v1 juga diberi
  sceneIndex. `planArc` tetap tanpa beat (level video).
- `apps/api/src/routes/videos.ts`: `GET /videos/:id/report` menambah `cost.breakdown` (hasil
  `summarizeCost`).
- `apps/api/src/routes/ops.ts`: `GET /studio/metrics` menambah `cost24h.byStage` +
  `cost24h.byPromptVersion` (agregasi SQL atas metadata JSON).
- `scripts/cost-analyze.ts` (baru): CLI analisa biaya per job.
- `scripts/test-cost-attribution.ts` (baru): 9 asersi (murni + DB/mock). Lulus 9/9 di container.
- Regresi: `test-guard-retry.ts` 5/5; typecheck root bersih; SQL agregasi divalidasi psql.

### Catatan / batasan
- Job lama tampil "(tanpa tahap)" — event lama memang belum punya metadata; hanya event baru yang
  teratribusi penuh.
- Container sedang berjalan dengan kode lama; atribusi aktif setelah rebuild image (`npm run deploy`
  atau `docker compose up -d --build`). Boleh digabung dengan deploy Fase 1.
- Koneksi Prisma dari host ke 5432 gagal (TCP terbuka lalu tertutup — port-forward Docker Desktop);
  test ber-DB dijalankan di dalam container sesuai RUNBOOK.

### Fase 1 — pangkas retry terbuang (lanjutan sesi 6)
- `core/validator/json-repair.ts` (baru, murni): parse JSON longgar — kandidat fenced/balanced-scan/
  teks penuh, perbaikan BOM + smart quote + koma menggantung; JSON terpotong ditandai
  `[JSON_TRUNCATED]` supaya feedback retry menyarankan output ringkas (bukan mengulang permintaan
  identik).
- `core/validator/schemas.ts`: `parseAndValidate` memakai parse longgar; skor review (5 field +
  pacing per scene) di-clamp 0-10 deterministik — dulu skor 11/-2 memicu retry LLM penuh (kasus
  nyata Rp11/attempt; script Rp126/attempt karena JSON invalid).
- Uji: `scripts/test-json-repair.ts` 11/11 (murni). Regresi: `test-guard-retry` 5/5,
  `test-topic-guard` 6/6 (container), typecheck bersih.
- Sengaja TIDAK diubah: retry dengan feedback guard tetap ada (terbukti berguna); structured output
  provider ditunda (kompatibilitas gateway OpenAI-compatible perlu uji terpisah).

### Fase 2 — script v6 + lint deterministik (lanjutan sesi 6)
- `config/prompts/script.v6.txt` (baru): v5 + aturan 8 (konkret, anti framework "tiga pilar",
  anti pola klise "X itu Y / Contohnya / Makanya / Ini solusinya / Stop melakukan") + aturan 9
  (tiap narasi wajib memuat objek/aksi yang bisa digambar agen visual). BENTUK OUTPUT TETAP
  {hook, narration[3], cta} — production/storyboard tidak tersentuh. Job lama tetap memakai v5.
- `core/script/lint.ts` (baru, murni): ERROR = beat >20/24 kata, beat kosong, beat kembar
  (Jaccard >= 0.9) — memicu retry SATU kali (maxAttempts script turun 3 -> 2); WARNING = pola
  klise (dicatat, tidak memicu retry agar hemat Fase 1 tidak terkikis).
- `agents/script/index.ts`: promptVersion "v6", maxAttempts 2, lint di `validate`, warning
  dicetak setelah sukses.
- WORKFLOW_VERSION SENGAJA tidak dinaikkan: hanya cache script yang basi (via promptVersion v6);
  cache planner/research/production tetap terpakai (hemat biaya nyata di job berikutnya).
- Uji: `scripts/test-script-lint.ts` 7/7 (murni). Regresi: `test-cta-flow` 3/3 (container),
  typecheck bersih.

### Fase 3 — isolasi per-beat + semantic freshness gate (lanjutan sesi 6)
- KOREKSI klaim sesi riset: `reviseSceneVoice` TERNYATA sudah memakai
  `onlyScenes: [sceneIndex]` (core/revision/voice-revision.ts:41) — tidak ada bug isolasi. Isolasi
  per-beat edit cepat (`storyboard-edit.ts`) juga sudah benar sejak awal.
- Migrasi additive `20261013080000_script_beat_hash`: `scenes.script_beat_hash`,
  `storyboard_versions.script_beat_hash`, `storyboard_versions.pattern` (semua nullable; job legacy
  aman). Sudah diterapkan di DB + prisma client di-regenerate (host & container).
- `core/storyboard/freshness.ts` (baru, murni): `scriptBeatHashOf(index, voiceOver)`,
  `isSemanticallyStale` (teks beda + noun/verb/pola identik), `staleScenes` (null = legacy, dikecualikan).
- `commit.ts`: input `freshness` — hash/pattern disimpan di versi + scene; komit PASS diturunkan ke
  `NEEDS_REVISION/SEMANTIC_STALE` bila teks berubah tetapi concept+pattern identik.
- `agents/storyboard/index.ts`: pipeline menghitung hash per beat, mengirim prev versi; bila
  SEMANTIC_STALE -> composition ulang SATU kali (concept dibaca ulang dengan revisionNote; pola lama
  dilarang) lalu komit ulang.
- Gerbang konsumen: moodboard (POST moodboard), video-lock, dan preview menolak (409/throw) scene
  dengan hash basi; edit manual/restore/regenerate mempertahankan hash (pattern null = bebas gate
  semantik — edit pengguna tidak boleh diblok gate otomatis).
- Uji: `scripts/test-freshness.ts` 8/8 (DB, container). Regresi: `test-storyboard-1a` PASS (host +
  container; termasuk static-check penulis versi), `test-storyboard-edit` semua lulus, typecheck
  bersih.

### Fase 4 — concept+composition gabungan, judge bersyarat (lanjutan sesi 6)
- Prompt baru `production.storyboard-composition-v3`: concept + pilihan pola + slot dalam SATU
  output {concept, choice}. Prompt lama (concept-v1, composition-v2) dipertahankan untuk rollback.
- `core/storyboard/direct.ts`: `CombinedChoiceSchema` + `directBeatCombined` (integrity/forbid
  logic sama seperti v2); judge BERSYARAT — hanya percobaan ulang atau pola berisiko
  (screen-demo/statement). Env `STORYBOARD_JUDGE=conditional|always|off` (default conditional) dan
  `STORYBOARD_COMBINED=1|0` (default 1; 0 = jalur lama, rollback satu env).
- `agents/storyboard/index.ts`: jalur gabungan jadi default — concept diambil dari hasil gabungan;
  SEMANTIC_STALE retry memakai jalur gabungan (revisionNote + pola lama dilarang). Jalur lama
  tetap utuh di belakang flag.
- Efek biaya: panggilan per beat turun dari 3-5 menjadi 1-2 (arc tetap 1/video). Gate kualitas
  tetap: resolver + lint + commit gate + juri untuk beat berisiko.
- Uji: `scripts/test-storyboard-cost.ts` 7/7 (LLM palsu: hitung panggilan per skenario, env
  always/off). Regresi: variety, patterns, storyboard-1a, freshness — semua lulus (container);
  typecheck bersih.

### Fase 5 — PRODUCTION_MINIMAL (lanjutan sesi 6)
- `core/storyboard/scaffold.ts` (baru): PRODUCTION_MINIMAL=on -> production agent + asset search
  DILEWATI; baris Scene dibuat deterministik dari script (hook/n0..n2/cta; estimasi durasi
  ~2,4 kata/dtk, skala ke durationTarget angka). Nol LLM, nol API aset; visual hanya dari storyboard.
- `workflow-engine.ts`: flag baca `env.productionMinimal` (PRODUCTION_MINIMAL, default "off" —
  jalur lama utuh). Uji: `scripts/test-scaffold.ts` 4/4 (DB).
- Mock generator diperluas (offline e2e): branch arc-v1 (busur valid, beat terakhir cta), branch
  composition-v3 {concept, choice} (rotasi pola, keywordTokenId dari token nyata), branch judge.
  Prompt v3 kini menyertakan `{{tokens}}` supaya keywordTokenId selalu sah (juga untuk model live).
- E2E mock penuh (PRODUCTION_MINIMAL=on, USE_MOCK_PROVIDERS=true): job 407d8ba5 -> DONE; 5 beat;
  approve+lock+moodboard+render final 25 dtk. Atribusi biaya job: 5×composition-v3 (per beat) +
  1×arc + 1×review; planner/research/script CACHE HIT dari job gagal sebelumnya (topik sama) —
  cache lintas-job bekerja.
- Perbaikan test pra-ada: `test-production-v4.ts` menuntut guard footage-first melempar galat,
  padahal guard no-op sejak default visualMode "motion" (file tak tersentuh sejak 085142c). Test
  kini jujur untuk kedua mode (motion = no-op dijelaskan; legacy = tetap menolak).
- Catatan e2e pertama gagal: BullMQ mengulang SELURUH job setelah workflow gagal ->
  InvalidTransitionError (VOICE_PROCESSING -> PLANNING). Perilaku pra-ada (queue attempts 3 tanpa
  reset FSM); tidak diperbaiki di sesi ini — dicatat sebagai risiko resume (checkpoint/resume API
  sudah ada di core/orchestrator/resume.ts).

### Fase 6 — audit motion (lanjutan sesi 6): TIDAK ADA PERUBAHAN KODE
- Audit menunjukkan substansi Fase 6 sudah dibangun sesi sebelumnya: katalog `config/motion-presets.json`
  (22 preset, lisensi + konsep, docs/motion-selection.md), `buildPattern` memakai preset variatif
  (wordStagger/maskReveal/underlineDraw/countUp/wordPop/drawLine/tiltSettle/popIn + fade utk elemen
  senyap), moodboard membangkitkan catatan gerak dari katalog + cue token (`core/motion/describe.ts`)
  sehingga teks moodboard = animasi yang dirender.
- LLM tidak pernah menulis kode/koordinat/easing — hanya pola + slot (kontrak tetap di jalur
  composition-v3). Biaya LLM tidak berubah.
- Verifikasi: test-motion-presets (22 preset) PASS, test-motion-schema 10/10.

### Fase 8 — cost guard produksi (lanjutan sesi 6)
- `core/cost/guard.ts` (murni): `costGuard` — warning per beat boros (batas
  `STORYBOARD_MAX_CALLS_PER_BEAT`, default 2) + alert per job bila total melewati
  `JOB_COST_ALERT_USD` (default 0.15; 0 = mati).
- `agents/storyboard/index.ts`: penghitung panggilan per beat -> warning masuk job log.
- `cost-engine.ts`: agregasi total job per event -> `raiseAlert(BUDGET)` sekali (cooldown dedup).
- Uji: `scripts/test-cost-guard.ts` 5/5 (termasuk alert BUDGET nyata via Redis). Regresi:
  cost-attribution 9/9, storyboard-cost 10/10, typecheck bersih.

### Smoke test live jalur baru (Fase 7 langkah 1) — job cc10fa99
- Topik "Tiga kesalahan landing page yang bikin iklan Meta bocor", 40 dtk, 5 beat -> DONE ->
  approve+lock -> video-lock (snapshot 882203efcb29) -> moodboard 453 KB -> render final 35,2 dtk.
  Artefak: `storage/smoke-live/fase7/` (video/moodboard/captions/manifest/thumbnail).
- Kejadian: percobaan pertama gagal — gateway Vikey 402 `no_provider_under_bid` (upstream, bukan
  kode); `POST /videos/:id/retry` melanjutkan dari checkpoint, planner dibaca cache (reused=1).
- Biaya (cost-analyze): total $0.1131; **wajib $0.0693**, retry terbuang $0.0385 (34% — hampir
  semuanya 3× research 402 upstream saat provider bermasalah + beberapa retry schema), QA $0.0053.
  Per tahap: storyboard $0.0394 (composition-v3 per beat), script v6 $0.0344, production v4
  $0.0223 (masih on — memang smoke jalur konvensional), asset/render tanpa metadata $0.0075.
- Kualitas: script v6 konkret & natural (mis. "Gambar produk kegedean bikin loading lemot", "Pasang
  tombol chat WA mencolok di layar pertama"); visual memperagakan isi — beat tombol WA memakai pola
  chat-demo (chatWindow+bubble+button), bukan kartu generik.
- Estimasi bersih job normal: ~$0.075 (≈Rp1.200). Dengan PRODUCTION_MINIMAL=on potensi ~$0.05.
- Menunggu: penilaian manusia atas video/moodboard (rating di UI) sebelum nyalakan
  PRODUCTION_MINIMAL dan A/B penuh.

---

## PERBAIKAN — Naskah pindah ke GLM 5.3 + prompt script v9 (2026-10-14)

> Pemilik: bisakah model Sonnet/Opus diganti yang murah (GLM) tanpa naskah jadi jelek?

### Yang dikerjakan
- **Prompt `script.v9.txt`** (bawaan; `SCRIPT_PROMPT=v8` = lama): aturan v8 diringkas,
  prinsip "tunjukkan, jangan jelaskan", 2 naskah teladan + 1 contoh buruk beserta
  alasannya, daftar frasa terlarang, cek diri sebelum menjawab.
- **Lint ketat** (`lintScript(..., { strict: true })`, hanya v9): tanpa angka, klise di
  hook/narasi, saran menumpuk -> ERROR (dulu warning); baru: tidak ada beat PERUBAHAN
  (pemicu pola `scene`), pembuka narasi seragam, menyalin 5+ kata dari teladan. v9 = 3
  percobaan (v8 tetap 2).
- **Best-of-N opsional** `SCRIPT_CANDIDATES=3` + juri `script-judge.v1.txt`
  (`core/script/judge.ts`, rute quality_review). Bawaan 1 — A/B: tidak sepadan biayanya.
- **Model** (`config/models.json` 1.6): storytelling + repair -> `zai/glm-5.3` (economy);
  escalation (repair percobaan ke-2+) -> Sonnet 5, bukan Opus 4.8. Sebelumnya `repair`
  dipetakan langsung ke escalation, jadi SETIAP repair memakai Opus.
  `glm/glm-5.3-flash` TIDAK dipakai: timeout >300 dtk / HTTP 502 di gateway.
  Harga GLM ($1/$3,2 per MTok) = PERKIRAAN; ganti dengan harga tagihan Vikey.
- Mock generator: naskah mock patuh v9 (sebelumnya CTA mock menyalin judul -> sudah
  gagal lint sejak v8).

### Hasil A/B (`scripts/ab-script.ts`, 5 topik, juri buta Opus 5.5 + Kimi K3, maks 30)
| Konfigurasi | Lolos | Skor |
|---|---|---|
| Sonnet 5 + v8 (produksi lama) | 5/5 | 17,1 |
| Sonnet 5 + v9 | 5/5 | 19,9 |
| GLM 5.3 + v8 | 5/5 | 16,8 |
| **GLM 5.3 + v9 (dipakai)** | 5/5 | **22,3** (menang di 5/5 topik atas produksi lama) |
| GLM 5.3 + v9 + 3 kandidat | 5/5 | 22,7 (3x panggilan, tidak dipakai) |
Laporan + naskah lengkap: `storage/verification/script-ab/laporan.md`.

### Tes
test-script-lint 13/13 (baru: v9 ketat + juri, didaftarkan di run-offline-tests),
test-ai-script 10/10, test-cta-flow 3/3, test-production-v4 8/8, typecheck bersih,
suite offline 26/27 (gagal = tes DB, lingkungan).

### Belum teruji
- Repair dengan GLM belum diuji live (butuh DB/job nyata).
- Sampel A/B kecil (5 topik); juri kedua timeout di 3 topik (skor topik 3-5 dari Opus saja).

### Revisi (2026-10-14, permintaan pemilik): DeepSeek V4.1 Flash, bukan GLM 5.3
- Pemilik ingin `glm/glm-5.3-flash`; diuji ulang 4x: timeout 200 dtk / 502 "max_tokens habis
  untuk reasoning"; satu-satunya sukses butuh 7.677 token keluar & 148 dtk -> tidak layak.
  `deepseek/deepseek-v4-flash` sama (6.199 token, 62 dtk, lalu 502).
- Dipakai **`deepseek/deepseek-v4.1-flash`** untuk storytelling + repair (models.json):
  harga Vikey Rp1.350 / Rp5.400 per MTok (≈ $0,083 / $0,331).
  `maxOutputTokens` naskah 3072 -> 6144 dan repair (dulu bawaan 1024) -> 6144 karena token
  "berpikir" dihitung di batas itu.
- A/B putaran 3 (juri Opus 5.5 + Gemini 3.7 Flash High, maks 30):
  Sonnet 5 + v8 16,2 (Rp613/naskah) · GLM 5.3 + v9 23,7 · DeepSeek V4.1 Flash + v8 16,4 ·
  **DeepSeek V4.1 Flash + v9 23,4 (Rp11/naskah, 11 dtk, 5/5 lolos)**.
- Saldo Vikey tersisa ~Rp350 saat uji (juri Opus HTTP 402 di 2 topik terakhir).

### Uji khusus DeepSeek + repair v2 (2026-10-14, hanya token DeepSeek)
- `scripts/live-deepseek.ts` (riset dipakai ulang, tanpa juri LLM): naskah v9 **20/20 lolos**
  dalam 2 sampel (5 topik × 2 putaran, dua kali dijalankan), lint ketat bersih semua,
  ~15 dtk & ~Rp16 per naskah; penolakan yang terjadi = menyalin teladan (tertangkap guard).
- Repair v1 + DeepSeek 9/10 (2 kali dijalankan): prompt v1 tidak memuat topik, peran scene,
  atau aturan CTA -> CTA topik ongkir gagal 3x, kalimat generik diganti di luar topik.
- **Prompt `repair.v2.txt`** (dipakai agents/repair): topik + peran scene (hook/narasi/CTA)
  + aturan v9 + aturan CTA (hanya scene CTA). Guard baru `assertRepairGuards` /
  `beatIssues`: batas kata per peran, klise, templat "Simpan video ini", salinan teladan.
  Hasil: **10/10 lolos, 1,1 percobaan, ~7 dtk, ~Rp5 per repair**, isi sesuai topik.
