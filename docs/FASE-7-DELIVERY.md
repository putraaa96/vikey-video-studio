# Fase 7 — Delivery dan revisi

Alur resmi dari storyboard sampai video siap serah:

```
storyboard (per beat)  ->  approve  ->  lock  ->  video-lock (snapshot)
                                                      |
                                    POST /videos/:id/render  (snapshot harus SEGAR)
                                                      |
                                  render-worker: verifikasi ulang snapshot,
                                  render dari storyboard LOCKED, tulis
                                  final.mp4 + thumbnail.jpg + render-manifest.json
                                  + delivery-stamp.json (asal snapshot)
                                                      |
                                      GET /videos/:id/delivery
```

## Aturan

1. **Render hanya dari snapshot LOCKED yang segar.** Segar = semua scene
   `LOCKED` dan hash storyboard saat ini sama dengan `storyboardHash` snapshot.
   Revisi apa pun membuat snapshot lama basi → lock ulang.
2. **Approve hanya untuk versi yang lulus gate** (resolver + lint = `PASS`).
3. **Revisi VO per beat** butuh scene tidak `LOCKED`; hasilnya versi
   storyboard baru dan approval kembali `DRAFT`.
4. **Idempoten:** render dari snapshot yang sama memakai `jobId` deterministik;
   revisi VO memakai `requestId`.

## Endpoint

| Method | Path | Fungsi |
|---|---|---|
| GET | `/videos/:id/delivery` | paket serah-terima (approval, snapshot, artefak, manifest) |
| POST | `/videos/:id/render` `{snapshotId?}` | antre render dari snapshot segar; `409` bila basi/belum lock |
| GET | `/videos/:id/media[?dl=1]` | MP4 final (inline/unduh) |
| GET | `/videos/:id/thumbnail.jpg` | thumbnail |
| GET | `/videos/:id/storyboard/moodboard.jpg` | moodboard |
| GET | `/videos/:id/render-manifest.json` | manifest render |
| POST | `/videos/:id/scenes/:i/voice` `{voiceOver, requestId?}` | revisi VO satu beat (`202`, asinkron) |
| GET | `/videos/:id/revisions` | riwayat/status revisi VO (`QUEUED` → `PASS`/`NEEDS_REVISION`/`FAILED`) |

Kode galat render: `NO_SNAPSHOT`, `SNAPSHOT_NOT_FOUND`, `SNAPSHOT_STALE`,
`SCENES_NOT_LOCKED`.

## Paket `delivery`

- `approval.scenes[]`: status approval, versi storyboard, gate, sumber alignment.
- `approval.lockSnapshot`: id, hash, `fresh`, `staleReason`.
- `artifacts`: `video`, `thumbnail`, `moodboard`, `manifest` (ada/tidak, ukuran, URL).
- `render`: versi renderer, versi katalog gerak, durasi + drift, cache key dan hash
  storyboard per scene, atribusi preset gerak.
- `renderedFromSnapshot` / `renderedFromCurrentSnapshot` / `needsRender`.

## Revisi VO — yang terjadi

1. `Scene.voiceOver` diganti, `voiceAssetPath` dikosongkan, approval → `DRAFT`.
2. `buildTimeline`: VO beat ini disintesis ulang; beat lain memakai sidecar
   hash (tidak ada TTS/biaya ulang). Token dan timing beat berubah.
3. Storyboard beat dibangun ulang (concept → pola → resolver → lint) sebagai
   **versi baru**; scene lain tidak disentuh.
4. Snapshot lama basi; setelah approve + lock + video-lock ulang, render
   memakai cache untuk beat yang tidak berubah.

## Verifikasi

`npx tsx scripts/e2e-delivery.ts <videoJobId>` — 8 langkah terhadap stack yang
berjalan (render tanpa lock ditolak, lock → render → artefak terunduh, revisi VO
terkunci ditolak, snapshot basi ditolak, revisi VO, lock ulang → render, hanya
scene yang direvisi berubah, snapshot lama ditolak).

## Preview (bukan deliverable)

`POST /videos/:id/preview` merender **storyboard saat ini** (belum tentu
disetujui) pada resolusi penuh, dengan lencana "PREVIEW · belum LOCKED" yang
dibakar ke video.

- Tanpa LLM/TTS: VO dipakai ulang; hanya CPU lokal ($0).
- Cache scene dibagi dengan final (resolusi sama) → final berikutnya hanya
  merender beat yang berubah.
- Tidak menyentuh `final.mp4`, `thumbnail.jpg`, `render-manifest.json`,
  `finalVideoPath`, atau `delivery-stamp.json`.
- `GET /videos/:id/preview.mp4`; di paket delivery:
  `artifacts.preview { exists, url, current, createdAt, note }` — `current` =
  dirender dari storyboard yang sama dengan sekarang.

## Whisper (alignment kata dari audio)

Alignment kata memakai **faster-whisper** (CPU int8) di image worker
(`WORD_ALIGNER=whisper` di compose). Naskah scene dipakai sebagai prompt awal,
kata ASR dipetakan ke naskah dengan DP (tahan salah-dengar/angka). Bila model
atau runtime tak ada, atau cakupan < `WHISPER_MIN_COVERAGE` (0,6), otomatis
fallback ke heuristik dan `alignmentSource` tetap jujur ("heuristic").
Dengan Whisper, `video-lock` tidak lagi butuh `acceptHeuristicTiming`.
