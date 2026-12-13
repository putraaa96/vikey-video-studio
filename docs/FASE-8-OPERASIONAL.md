# Fase 8 — Production readiness

Ringkasan kemampuan operasional dan cara memakainya.

## Observability

| Endpoint | Isi |
|---|---|
| `GET /studio/metrics` | versi (resolver, style bible, komposisi), kedalaman 5 antrian, job per status, biaya 24 jam per tipe, rasio cache hit render, durasi render (rata-rata/p95/terakhir), counter, canary, alert terakhir |
| `GET /metrics` | format teks Prometheus untuk scrape |
| `GET /studio/alerts` | peringatan terbaru (maks 100) |
| `POST /studio/alerts/test` | uji jalur peringatan (daftar + webhook) |
| `GET /system/health` | komponen: API, DB, Redis, worker (heartbeat), gateway, disk |

Counter yang dicatat: `render_cache_hit/miss`, `render_jobs_ok/failed`,
`preview_jobs_ok`, `revision_jobs_ok/failed`, `canary_ok/failed`.

## Klasifikasi galat dan peringatan

`core/ops/errors.ts` memetakan galat ke kelas: `PROVIDER_QUOTA` (tidak dapat
diulang), `PROVIDER_AUTH`, `PROVIDER_TRANSIENT`, `RATE_LIMIT`, `BUDGET`,
`VALIDATION`, `SNAPSHOT_STALE`, `RENDER`, `STORAGE`, `CONFIG`, `UNKNOWN` —
masing-masing dengan ringkasan, tindakan, `retryable`, dan tingkat keparahan.

Saat job/render/revisi gagal: job log terstruktur (`[KIND] ringkasan — tindakan`)
dan alert. Alert: daftar Redis + log + webhook opsional.

| Env | Fungsi |
|---|---|
| `ALERT_WEBHOOK_URL` | POST JSON `{text, alert}`; gagal diabaikan (tidak melempar) |
| `ALERT_COOLDOWN_S` | dedup per (jenis, job) — default 300 |
| `CANARY_INTERVAL_MIN` | jadwal canary di render-worker (default 360; 0 = mati) |

Pesan disaring dari pola kredensial sebelum disimpan/dikirim.

## Render canary

Merender 3 beat golden lewat jalur produksi (bundle bersama + komposisi) dan
membandingkan dengan baseline **yang direkam di lingkungan ini**
(`storage/ops/canary-baseline.json`; Chromium/font container berbeda dari mesin
dev). Run pertama merekam baseline; berikutnya mendeteksi drift setelah
deploy/update. Drift → `CANARY_FAILED` (critical).

- `GET /studio/canary` — hasil terakhir.
- `POST /studio/canary` — jalankan sekarang; `?rebaseline=1` bila perubahan disengaja.

## Idempotency

`POST /videos` dengan header `Idempotency-Key`: permintaan ulang (24 jam)
mengembalikan job pertama (`200 {id, idempotent:true}`), bukan job baru —
mencegah biaya LLM/TTS ganda saat klien mengulang. Render dan preview
memakai `jobId` deterministik per snapshot/hash (hanya job aktif yang dipakai
ulang).

## Jejak asal-usul (provenance) dan lisensi

`render-manifest.json` memuat: versi komposisi, style bible, font (hash +
file), `fontManifestHash`, `voiceAssetHash` (+ kelengkapan), `assetManifestHash`,
dan per scene: versi storyboard, resolver, token manifest hash, sumber
alignment, hash storyboard, hash berkas suara; ditambah `licenses` dari
`config/licenses.json` (komponen bertanda `verify: true` perlu diperiksa pemilik —
terutama **Remotion**, FFmpeg build, dan lisensi model suara Piper id_ID).
`VideoLockSnapshot` kini mengisi `voiceAssetHash`, `assetManifestHash`,
`fontManifestHash`, `styleBibleId`. `GET /studio/licenses` melayani manifest.

## Migrasi versi

`GET /studio/migrations` — jumlah scene (versi terbaru) per versi resolver.
`npx tsx scripts/migrate-storyboards.ts [--job <id>] [--apply]`: dry-run
default; `--apply` menyelesaikan ulang intent tersimpan sebagai **versi baru**
(riwayat utuh, event `MIGRATE_RESOLVER`). Scene `LOCKED` dilewati (snapshot lama
tetap sah); intent v1/koordinat dilaporkan `needsRegenerate`.

## Regresi

`npm run test:offline` — typecheck root + remotion, pola/lint gerak, storyboard
1A, katalog preset, pemetaan whisper, aligner, klasifikasi galat, alert.
`npm run test:full` — ditambah golden stills perseptual dan determinisme render
(butuh Chromium/Remotion). E2E terhadap stack: `scripts/e2e-delivery.ts`.

## Yang sengaja belum
- Retry per tahap dengan checkpoint (tiap tahap workflow dapat dilanjutkan) —
  BullMQ me-retry job utuh; klasifikasi hanya memberi tahu.
- Remotion Lambda/Cloud Run (menunggu volume).
- Penyimpanan objek/CDN untuk deliverable.
