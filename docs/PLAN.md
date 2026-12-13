# PLAN — Lapisan Studio (Dashboard + Antrean Batch)

Tanggal: 2026-09-28 · Branch: `feat/studio-layer`
Status pipeline inti: TIDAK diubah (agents, guard, routing model, budget, state machine, prompt).

---

## 1. Hasil Audit

### Endpoint API yang sudah ada (`apps/api/src/routes/`)
| Endpoint | Fungsi |
|---|---|
| `POST /videos` | Buat job: validasi `CreateVideoRequestSchema` (title, audience?, duration?, topic?) → `video_jobs` (state `CREATED`) → BullMQ `vikey-agent-pipeline` → balas 202. |
| `GET /videos/:id` | Record penuh + scenes + reviews + executionPlans. |
| `GET /videos/:id/status` | Polling ringan: `{id, state, errorMessage, updatedAt, finalVideoPath}`. |
| `GET /videos/:id/report` | Skor review, jumlah repair per scene, biaya total + per tipe dari `cost_events`. |
| `GET /health`, `/health/db` | Liveness / konektivitas DB. |

Tidak ada: endpoint daftar job, hapus job, unduh/putar video, baca budget, auth, penyajian file statis. API listen `0.0.0.0:8080` (`apps/api/src/server.ts:23`).

### Skema DB penting (`prisma/schema.prisma`)
- `video_jobs`: `state` (14 state FSM), `title/topic/audience/durationTarget`, `finalVideoPath` (relatif, mis. `storage/renders/<id>/final.mp4`), `errorMessage`.
- `scenes`: `voiceOver`, `textOverlay`, `sceneType`, `shotsJson`, `status` → sumber naskah & scene di halaman detail.
- `cost_events`: `type`, `costUsd`, `budgetPool` → biaya per kategori.
- `budget_usage_daily`: `date` (UTC), `budgetPool`, `limitUsd`, `spentUsd`, `status` → sumber penanda budget; limit dari `DAILY_BUDGET_ECONOMY_USD`/`DAILY_BUDGET_PREMIUM_USD`.
- `agent_tasks`/`agent_outputs`: cache per taskHash; `reviews`: skor kualitas.

### Alur & batasan yang dipertahankan
- Hanya `agent-worker` memanggil LLM (via `core/router/ai-gateway.ts`); API murni HTTP.
- Job dibuat lewat satu jalur: `prisma.videoJob.create` + `agentQueue.add` (`apps/api/src/routes/videos.ts:30-40`). Antrean batch WAJIB memakai jalur yang sama.
- `WAITING_BUDGET` tidak menggagalkan job; workflow berhenti di state terakhir (workflow-engine.ts:114-123). Job ter-tahan budget tidak punya retry otomatis → scheduler batch menangani dengan menandai item dan menyediakan "coba ulang" (job baru, stage yang sudah selesai diambil dari cache taskHash sehingga murah).
- Retensi sudah ada: intermediates dihapus saat DONE, `final.mp4` disimpan (`video/retention.ts`).
- Belum ada auth. Semua fitur baru default hanya untuk `127.0.0.1`.

---

## 2. Endpoint yang ditambah

### Tahap B — Dashboard
| Endpoint | Fungsi |
|---|---|
| `GET /` dan file statis | UI (HTML/JS/CSS) dari `apps/api/public/`, dilayani container API. |
| `GET /studio/jobs` | Daftar job (id, title, topic, state, createdAt, updatedAt, finalVideoPath, total biaya) + total budget hari ini. |
| `GET /studio/budget` | Pemakaian harian per pool: limit, terpakai, sisa, status. |
| `DELETE /videos/:id` | Hapus job + baris cascade (scenes, cost_events, dsb. via FK onDelete). Video final di storage ikut dihapus. UI wajib konfirmasi. |
| `GET /videos/:id/media` | Stream `final.mp4`: inline untuk `<video>`, `?dl=1` → unduhan (Content-Disposition). |

Detail job memakai endpoint yang sudah ada (`/videos/:id`, `/videos/:id/report`, `/videos/:id/status`).

### Tahap C — Antrean batch
| Endpoint | Fungsi |
|---|---|
| `POST /studio/batches` | Buat batch: 1–20 topik (satu per baris). |
| `GET /studio/batches`, `GET /studio/batches/:id` | Daftar/detail batch + item + status. |
| `POST /studio/batches/:id/pause` / `resume` / `cancel` | Kendali antrean. |
| `POST /studio/batches/:id/items/:itemId/retry` | Coba ulang item gagal (buat job baru lewat jalur existing). |

---

## 3. Pilihan teknologi UI (paling ringan)

**Dipilih:** halaman statis HTML + vanilla JS + CSS kecil, tanpa build step, disajikan container API lewat *static handler* ringan buatan sendiri (~60 baris, `fs.readFile` + proteksi path traversal). File di `apps/api/public/`. Update status via polling `fetch` tiap 4 detik (ringan, query DB kecil).

**Alasan:** nol dependensi baru, nol build step, RAM/CPU nyaris nol (relevan: sisa RAM ~3,5 GB saat Docker aktif), otomatis ikut image API yang sudah ada (`COPY . .` di Dockerfile).

**Alternatif yang ditolak:**
- React/Vite/Next.js: build step + ratusan MB devDependencies — tidak sepadan untuk 3 halaman.
- `@fastify/static`: kecil, tapi tetap dependensi baru + `npm install` ulang di host & container; handler manual sudah cukup.
- Remotion Player: butuh Chromium — terlarang (berat, di luar cakupan).
- Redis/BullMQ UI board: layanan/berat tambahan — ditolak.

**Antrean batch:** scheduler in-process di API (satu `setTimeout` loop, polling DB ~2,5 s, dapat dikonfigurasi). State batch disimpan di DB → bertahan hidup antar restart API, dan memenuhi aturan "migrasi additive". Scheduler hanya membuat job lewat fungsi yang sama dengan `POST /videos` (di-refactor jadi `createVideoJob()` bersama); tidak pernah memanggil LLM. Eksekusi tetap satu per satu (mengikuti render concurrency 1).

**Migrasi DB (additive saja):** 2 tabel baru — `batch_queues` (status: RUNNING/PAUSED/STOPPED_BUDGET/DONE/CANCELLED) dan `batch_items` (status: PENDING/RUNNING/DONE/FAILED/CANCELLED, relasi ke `video_jobs`). Tidak mengubah/menghapus kolom existing.

**Binding aman:** default listen host menjadi `127.0.0.1` (env baru `API_HOST`); `docker-compose.yml` diubah ke `127.0.0.1:8080:8080` + `API_HOST=0.0.0.0` di dalam container (tetap wajib 0.0.0.0 agar port-mapping Docker bekerja; yang di-host tetap hanya 127.0.0.1).

---

## 4. Pengujian (semua offline/kek)
- **Prinsip aman biaya:** `buildApp()` menerima dependensi yang bisa di-spy (`enqueueJob`). Test memakai inject Fastify + enqueue palsu, jadi tidak pernah memasukkan job ke Redis produksi → worker kontainer tidak mungkin menjalankan pipeline berbayar selama test.
- Tahap B: `scripts/test-studio-api.ts` — fixture job di DB (mock), uji list/detail/delete/media/budget/static, fixture dihapus di akhir.
- Tahap C: `scripts/test-batch-queue.ts` — (a) 3 topik berurutan, (b) 1 gagal tidak menghentikan lainnya, (c) berhenti saat budget habis; progres job disimulasikan lewat update DB, enqueue di-spy.
- Live (sekali saja, akhir Tahap C): batch ≤3 topik pendek via stack Docker owner, ≈$0.10.

## 5. Risiko
| Risiko | Mitigasi |
|---|---|
| RAM sempit (±3,5 GB sisa) | Nol layanan baru; scheduler = loop timer ringan; polling UI 4 s. |
| Kebetulan test live | Test memakai inject + spy enqueue; tidak pernah menyentuh Redis produksi. |
| Disk (27 GB) | Tidak ada cache/baru besar; hapus job juga menghapus file `final.mp4`-nya. |
| Rebuild Docker untuk live | Build per-worker bertahap; tidak menyentuh volume data. |
| Cache basi jika API berubah | Kode ini tidak menyentuh prompt/skema agent → `WORKFLOW_VERSION`/`SCHEMA_VERSION` tidak naik. |
| Hapus data | Selalu lewat dialog konfirmasi eksplisit di UI. |
