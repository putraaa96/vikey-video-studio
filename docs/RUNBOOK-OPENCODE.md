# RUNBOOK — Vikey Video Studio (OpenCode Agent)

> Panduan lengkap untuk menjalankan sendiri repo ini lewat OpenCode.
> Format: perintah → apa yang diharapkan → catatan.

---

## 1. Setup lingkungan

```bash
# 1. Salin env
cp .env.example .env
# isi minimal: GEMINI_API_KEY (untuk economy LLM)
# JANGAN commit .env atau .env.local

# 2. Install dependensi root
npm ci

# 3. Install dependensi Remotion
cd remotion && npm ci && cd ..

# 4. Setup database (Postgres harus jalan, lihat docker-compose.yml)
npx prisma migrate deploy

# 5. Unduh Chromium untuk Remotion
cd remotion && npx remotion browser ensure && cd ..
```

### Yang diharapkan
- `npm run typecheck` → bersih (0 error)
- `npm run build` → bersih
- `cd remotion && npx tsc --noEmit` → bersih

### Belum teruji di lingkungan agent
- `prisma migrate deploy` butuh Postgres; di sandbox tanpa Docker, jalankan `docker compose up -d postgres` dulu.
- `remotion browser ensure` butuh jaringan; bila diblokir, pakai `--browser-executable` (isi path Edge/Chrome sistem).

---

## 2. Menjalankan API + worker

```bash
# Docker (produksi/staging)
docker compose up -d --build

# Host (development cepat)
npm run dev:api     # API di http://127.0.0.1:8080
npm run dev:worker  # agent-worker (BullMQ)
```

### Yang diharapkan
- `http://127.0.0.1:8080/` → dashboard UI SPA
- Menu: Beranda, Buat, Antrean, Video, Ide, Gaya, Sistem, Kualitas

---

## 3. Menyalakan fitur PROMPT-v2 (flag/env)

| Fitur | Env | Default | Cara menyalakan |
|-------|-----|---------|-----------------|
| Timing audio (trim hening) | — | **ON** (otomatis) | Tidak perlu flag; `SCENE_TAIL_GAP_S=0.15` |
| Whisper aligner | `WORD_ALIGNER=whisper` | `heuristic-trimmed` | Set env + instal `pip install whisper-timestamped` |
| CTA berbasis data | — | **ON** (bila brief dikirim) | Kirim `brief` di `POST /videos` |
| Production v4 (footage-first hybrid) | `PRODUCTION_PROMPT_VERSION=v4` | `v3` | Set env |
| Opsi maskot per job | `useMascot` di `POST /videos` | `true` | Checkbox "Pakai maskot" di form Buat |
| Render motion | `RENDERER=motion` | `ffmpeg` | Set env |
| Storyboard gabungan (concept+composition 1 panggilan) | `STORYBOARD_COMBINED` | `1` (on) | `0` = jalur lama (rollback) |
| Juri storyboard bersyarat | `STORYBOARD_JUDGE` | `conditional` | `always` = perilaku lama; `off` = tanpa juri |
| Produksi minimal (skip production+asset, scaffold dari script) | `PRODUCTION_MINIMAL` | `off` | `on` = visual hanya dari storyboard (hemat ~1 panggilan LLM + asset API) |
| Batas panggilan LLM per beat (cost guard) | `STORYBOARD_MAX_CALLS_PER_BEAT` | `2` | Lebih dari ini -> warning di log job |
| Ambang biaya per job -> alert | `JOB_COST_ALERT_USD` | `0.15` | `0` = mati; alert BUDGET di /studio/alerts |
| Analisa biaya satu job | — | — | `npx tsx scripts/cost-analyze.ts <jobId>` (per tahap/prompt/beat + retry terbuang) |
| Render hybrid | `RENDERER=hybrid` | `ffmpeg` | Set env |
| Draft mode motion | `RENDER_MOTION_DRAFT=true` | `false` | Set env (skala 0.5) |
| Cache motion | `REMOTION_CACHE=0` (matikan) | `1` (nyala) | Default sudah optimal |
| Maskot bawaan | — | **ON** (otomatis) | Matikan lewat checkbox "Pakai maskot" (useMascot=false) |
| Maskot aset PNG | — | Prioritas utama | Taruh PNG di `remotion/public/mascot/` + `manifest.json` |
| REVIEW_VISION | `REVIEW_VISION=on` | `off` | Set env + butuh implementasi Gemini Vision |
| Budget harian | `DAILY_BUDGET_ECONOMY_USD` / `DAILY_BUDGET_PREMIUM_USD` | $5 / $20 | Ubah di `.env` |
| Preset gaya | — | 3 bawaan | Menu Gaya di UI |

---

## 4. Test suites

Semua skrip test ada di `scripts/test-*.ts`. Jalankan dengan:

```bash
# Semua test OFFLINE (USE_MOCK_PROVIDERS=true otomatis)
npx tsx scripts/test-<nama>.ts
```

### Daftar test per fase

| Test | Fase | Ketergantungan |
|------|------|----------------|
| `test-word-timings.ts` (5/5) | Fase 0 | Murni |
| `test-aligner.ts` (7/7) | Fase 0 | Murni |
| `test-timeline-lint.ts` (9/9) | Fase 0 | Murni |
| `test-subtitle-ass.ts` (7/7) | Fase 0 | Murni |
| `test-cues.ts` (10/10) | Fase 1 | Murni |
| `test-cta-validator.ts` (21/21) | Fase 1 | Murni |
| `test-json-repair.ts` (11 fixture — Fase 1 optimasi: parse JSON longgar + clamp skor) | Fase 1 | Murni |
| `test-script-lint.ts` (7 kelompok — Fase 2 optimasi: lint script deterministik) | Fase 2 | Murni |
| `test-freshness.ts` (8 kelompok — Fase 3 optimasi: hash beat + SEMANTIC_STALE) | Fase 3 | DB compose |
| `test-cta-flow.ts` (3/3) | Fase 1 | Mock + DB |
| `test-motion-schema.ts` (10/10) | Fase 2 | Murni (impor remotion) |
| `test-mascot-layout.ts` (5/5) | Fase 3 | Murni |
| `test-motion-schedule.ts` (4/4) | Fase 3 | Murni |
| `test-production-v4.ts` (5/5) | Fase 3 | Mock |
| `test-render-motion.ts` (5/5) | Fase 3 | Mock + DB compose |
| `test-review-lint.ts` (10/10) | Fase 4 | Murni |
| `test-quality-stats.ts` (6/6) | Tahap G | Murni |

### Test butuh DB compose

```bash
docker compose up -d postgres redis
docker compose exec api npx tsx scripts/test-<nama>.ts
```

- `test-studio-api.ts` (12/12)
- `test-batch-queue.ts` (7/7)
- `test-ideas.ts` (14/14)
- `test-presets.ts` (14/14)
- `test-system.ts` (butuh Redis)
- `test-quality.ts` (butuh DB nyata)
- `test-guard-retry.ts` (5/5)
- `test-cost-attribution.ts` (9 asersi — Fase 0: metadata atribusi biaya + pemisahan retry)
- `test-topic-guard.ts` (6/6)
- `test-normalize-speech.ts` (18/18)
- `test-render-motion.ts` (5/5)

### Yang diharapkan
Setiap test mencetak `=== HASIL: N/N PASSED ===` dan `exit 0`.
Test OFFLINE tidak menyentuh LLM berbayar.

### Belum teruji di lingkungan agent
- `test-system.ts` dan `test-quality.ts` ditulis lengkap dengan asersi tapi
  BELUM PERNAH dieksekusi karena `prisma` binary tidak bisa diunduh di sandbox.

---

## 5. Benchmark & visual

```bash
# Benchmark render per template (perlu Chromium + Remotion)
npx tsx scripts/bench-remotion.ts

# Hasil: tabel durasi per template + maskot ON/OFF

# Contact sheet (frame tiap template x tema x maskot)
npx tsx scripts/motion-contact-sheet.ts
# → samples/contact-sheet.png (30 tile)

# Ukur dead air sebelum vs sesudah
npx tsx scripts/measure-dead-air.ts
```

### Yang diharapkan
- Benchmark: maskot ≈ +6.3% biaya render (tidak mahal)
- Dead air: turun ≈ 69% (dari 3.74s → 1.17s)

---

## 6. Sesi live (produksi sungguhan)

```bash
# 1. Pastikan .env berisi GEMINI_API_KEY valid
# 2. USE_MOCK_PROVIDERS=false (atau hapus dari .env)
# 3. Nyalaikan fitur yang diinginkan (RENDERER, PRODUCTION_PROMPT_VERSION, dll)

# Via UI:
#   Menu Buat → isi topik + brief opsional → Buat video
#   Menu Antrean → batch 1-20 topik

# Via API:
curl -X POST http://127.0.0.1:8080/videos \
  -H "Content-Type: application/json" \
  -d '{"title":"test","topic":"Manfaat tidur cukup"}'
```

### Yang diharapkan
- Job: CREATED → PLANNING → GENERATING → VALIDATING_JSON → ASSET_PROCESSING → VOICE_PROCESSING → RENDERING → QUALITY_REVIEW → [SCENE_REPAIR] → READY_TO_RENDER → DONE
- Video final.mp4 bisa diputar di browser (halaman Detail)
- Biaya tercatat di cost_events (~$0.03-0.04/video)

---

## 7. Tabel "belum teruji di lingkungan agent"

| Item | Lingkungan agent | Solusi |
|------|------------------|--------|
| Piper TTS (binary) | Tidak terpasang | Test pakai mock/voice-fixture; Docker target `agent-worker` punya Piper |
| Whisper aligner | Python + model tidak ada | Fallback otomatis ke heuristic; instalasi manual di README §6.1 |
| Chromium unduhan | Bisa diblokir | `remotion browser ensure` atau `--browser-executable` |
| Docker build | Tidak bisa Docker | `npm run dev:*` di host |
| Prisma migrate | Binary diblokir | `docker compose up -d postgres` dulu |
| Gemini Vision (REVIEW_VISION) | Belum diimplementasi | Hanya env + guard biaya; butuh fungsi `reviewSceneWithVision` |
| Font bundling (WOFF2) | File sudah di repo | Font lokal Inter/Playfair/JetBrains Mono di `remotion/public/fonts/` |
| `test-system.ts` | Belum pernah dijalankan | Butuh Redis + inject Fastify |
| `test-quality.ts` | Belum pernah dijalankan | Butuh DB nyata + mock provider |

---

## 8. Cara melihat log tiap fase

| Fase | Sumber log | Prefix |
|------|-----------|--------|
| Pipeline workflow | `core/orchestrator/workflow-engine.ts` | `workflow-engine` |
| Agent (LLM) | `core/orchestrator/run-agent.ts` | `run-agent` |
| Timeline | `video/timeline/index.ts` | `timeline` |
| Render | `video/renderer/index.ts` | `renderer` |
| Voice | `video/voice-engine/index.ts` | `voice-engine` |
| Review | `agents/review/index.ts` | `run-agent` (via runAgent) |
| Repair | `agents/repair/index.ts` | `agent:repair` |
| Cost events | `core/cost/cost-engine.ts` | `cost-engine` |
| Batch queue | `apps/api/src/batch/queue-manager.ts` | `queue-manager` |
| Studio API | `apps/api/src/routes/*.ts` | masing-masing route |

Semua log terformat JSON via `childLogger`; di Docker: `docker compose logs -f api`.

---

## 9. Commit convention

```
<area>: <deskripsi singkat>

Area: PROMPT-v2 Fase N | Tahap <huruf> | POLISH | fix
```

Contoh:
```
PROMPT-v2 Fase 4: QA berbasis hasil render (lint pre-check + review.v2 + REVIEW_VISION)
```