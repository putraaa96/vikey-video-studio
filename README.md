> **English summary:** Vikey is an AI content factory. Given a topic, it plans, researches, scripts, storyboards, sources assets, records voice-over, renders, self-reviews and repairs a short-form video. Nine specialised agents run through a BullMQ queue, every LLM call goes through one AI gateway with budget pools, and the job follows a 14-state workflow. It runs fully offline with mock providers (see section 2). The detailed documentation below is in English and Indonesian.

# Vikey Video Studio v1.0

**Vikey** is an AI Content Factory / AI Producer. You give it a topic; it plans,
researches, scripts, storyboards, sources assets, generates voice-over,
renders, reviews its own quality, repairs broken scenes, and exports a
final short-form MP4 — with every LLM call, dollar, and retry logged.

```
User → Vikey Producer → Decision Engine + Budget Manager → Workflow Engine
  → Research / Creative / Production agents → Schema Validation
  → Video Pipeline → Quality Intelligence → Final MP4
```

---

## 1. Architecture at a glance

```
apps/api/            Fastify HTTP API (POST/GET /videos)
core/
  orchestrator/       Workflow engine + shared agent runner
  router/              AI Gateway — the ONLY way agents call LLMs
  cost/                 Cost engine — every external op → cost_events
  budget/               Budget manager — economy/premium pools, daily reset
  cache/                 Task-fingerprint cache (input+versions, not just topic)
  validator/            Zod schemas for every agent's I/O contract
  state-machine/        VideoJob FSM (14 states, allow-listed transitions)
agents/               planner, research, script, production, asset, review, repair
providers/            gemini, claude, openai, deepseek (+ shared mock fallback)
video/
  asset-engine/         Pexels + Pixabay integration
  voice-engine/         Abstract TTS interface (ElevenLabs / mock)
  renderer/              Remotion (primary) + FFmpeg-only fallback renderer
  timeline/               Scene → render-ready timeline builder
workers/               agent-worker.ts (BullMQ), render-worker.ts (BullMQ)
prisma/                schema.prisma (18 tables) + seed.ts
config/                models.json (routing), workflows.json, prompts/*.txt
remotion/               Standalone Remotion rendering sub-project
```

### Why an "AI Gateway"?
Agents never call `fetch()` against OpenAI/Anthropic/Gemini/DeepSeek directly.
They call `aiGenerate({ task, prompt, schema })`. The Gateway resolves
`task → { provider, model, tier }` from `config/models.json`, enforces the
budget pool for that tier, calls the provider, and records a `cost_events`
row — all in one place. Swapping a model (e.g. escalating repair from
Gemini Flash to Claude Opus) means editing a JSON file, not agent code.

### State machine
```
CREATED → PLANNING → GENERATING → VALIDATING_JSON → ASSET_PROCESSING
 → VOICE_PROCESSING → RENDERING → QUALITY_REVIEW
 → [SCENE_REPAIR → CONTINUITY_CHECK → RENDERING → QUALITY_REVIEW]*
 → READY_TO_RENDER → DONE
 (any stage) → FAILED
 (repair limit exhausted) → HUMAN_REVIEW_REQUIRED
```
Transitions are allow-listed in `core/state-machine/video-job-fsm.ts` —
an illegal transition throws rather than silently corrupting job state.

### Cache: task fingerprint, not topic hash
`computeTaskHash()` hashes `{ input, workflowVersion, promptVersion,
modelVersion, schemaVersion }`. Changing a prompt template, upgrading a
model, or evolving a schema all naturally invalidate old cache entries.
`agent_outputs` enforces `UNIQUE(task_hash, attempt_number)`, so retry
history is preserved rather than overwritten.

### Repair, not regeneration
The Review Agent returns a per-scene `scene_reviews[]` array with
`action: "keep" | "repair"`. The Repair Agent regenerates **only** flagged
scenes (up to `SCENE_REPAIR_LIMIT`, default 3, shared with continuity
failures). Once a scene exhausts its attempts, the job moves to
`HUMAN_REVIEW_REQUIRED` instead of looping forever.

### Budget: no silent downgrade
`economy` and `premium` pools track daily USD spend in
`budget_usage_daily`, resetting at 00:00 UTC. If a `premium`-tier call is
requested and the pool is exhausted, the Gateway throws `WAITING_BUDGET` —
it never silently substitutes a cheaper model.

---

## 2. Running it — offline, zero-config (recommended first run)

By default `USE_MOCK_PROVIDERS=true`, so the **entire pipeline runs without
any API keys**: every agent gets a deterministic, schema-valid mock
response, asset search falls back to placeholder images, voice generation
writes a placeholder marker file, and rendering uses the FFmpeg fallback
path (burned-in text over a solid background, muxed with the voice track).
This is by design — you can install, run, and watch a job go from
`CREATED` to `DONE` before wiring up a single external credential.

```bash
cp .env.example .env
docker compose up -d postgres redis
npm install
npm run prisma:migrate:dev   # creates the schema, requires internet access
                              # to fetch Prisma's engine binaries the first time
npm run prisma:seed
npm run dev:api               # terminal 1
npm run dev:worker:agent      # terminal 2

curl -X POST http://localhost:8080/videos \
  -H 'Content-Type: application/json' \
  -d '{"title":"Why high ROAS doesn'"'"'t always mean profit","audience":"marketers","duration":"auto"}'

# -> {"id":"<uuid>","state":"CREATED",...}
curl http://localhost:8080/videos/<uuid>/status
curl http://localhost:8080/videos/<uuid>/report
```

## 3. Running with Docker Compose (full stack)

```bash
cp .env.example .env
docker compose up --build
```
This starts Postgres, Redis, the API, the agent worker, and the render
worker. The API container runs `prisma migrate deploy` on boot.

## 4. Going live: real providers

The simplest live configuration uses a **single OpenAI-compatible gateway**
(the same one OpenCode uses) with one API key — all 7 routes are served
through the `openai` adapter. Set in `.env` (bare `npm run dev:*`) or
`.env.local` (Docker Compose — containers get **only** what `env_file`
lists; host environment variables do **not** propagate into containers):

```
USE_MOCK_PROVIDERS=false
OPENAI_BASE_URL=https://api.vikey.ai/v1
OPENAI_API_KEY=<your gateway key>          # e.g. the VIKEY_API_KEY value
# optional direct-provider routes / assets / voice:
PEXELS_API_KEY=...
PIXABAY_API_KEY=...
VOICE_PROVIDER=elevenlabs
ELEVENLABS_API_KEY=...
```

Model routing (`config/models.json`) uses IDs verified live on the gateway
via `GET /v1/models`: `gemini/gemini-3.8-flash` (all economy tasks),
`anthropic/claude-sonnet-5` (script/premium), `anthropic/claude-opus-4.8`
(escalation). Token prices in that file are **estimates** (public
class-equivalents); the gateway does not expose per-token pricing.

Revised cost estimate for those models: a typical job (~37k economy input +
~8.5k economy output tokens on gemini-3.8-flash, ~5k premium input + ~2k
premium output on claude-sonnet-5) costs **≈ $0.09–0.10 per video**, rising
to ≈ $0.35 only if several `claude-opus-4.8` repair escalations fire
(~$0.10 each). Well inside the default $5 economy / $20 premium daily
budgets.

Every provider adapter (`providers/*/index.ts`) fails loudly in live mode —
a bad key or a gateway error surfaces after the agent's 3 validation
attempts instead of silently returning mock content.

To use direct provider APIs instead (OpenAI / Anthropic / Google / DeepSeek
each with their own key), just change `provider`/`model` per route in
`config/models.json` — e.g. the previously routed `claude-3-5-sonnet-20241022`
and `gemini-2.0-flash` are **retired on the direct APIs**; use current IDs
(claude-sonnet-4-5+, gemini-2.5-flash family) and add matching `models[]`
pricing entries, otherwise cost events record $0.

## 5. Database migrations

```bash
npm run prisma:migrate:dev    # local development, interactive
npm run prisma:migrate        # `migrate deploy`, for CI/production
npm run prisma:generate       # regenerate the client after schema changes
npm run prisma:seed           # populate ai_models, pricing, prompt/workflow versions
```

## 6. Rendering: FFmpeg fallback vs. Remotion

### 6.1 Word timing (Fase 0): audio = master clock

Since PROMPT-v2 Fase 0, narration drives the timeline: the voice engine trims
leading/trailing silence from each Piper WAV (`silenceremove`, -45 dB, keeps
0.05 s lead / 0.12 s tail; mid-phrase pauses are untouched), scene duration is
`trimmed WAV + SCENE_TAIL_GAP_S` (default 0.15 s), and word timings are
distributed over the **trimmed speech span**, not the whole scene. Every
`TimelineScene` carries optional `voiceStartMs` / `voiceEndMs`.

Two aligners (env `WORD_ALIGNER`):

- `heuristic-trimmed` (default): proportional split over the speech span,
  punctuation pauses preserved. No extra dependencies.
- `whisper` (optional): word-level timestamps via
  [whisper-timestamped](https://github.com/linto-ai/whisper-timestamped),
  language `id`, mapped fuzzily onto the script words. If python / the module /
  a model is missing, the pipeline **automatically falls back** to
  `heuristic-trimmed` and logs the fallback. To install (host or an optional
  docker stage):

```bash
pip install whisper-timestamped   # pulls faster-whisper/openai-whisper deps
WORD_ALIGNER=whisper
```

`scripts/measure-dead-air.ts` prints the dead-air before/after numbers for the
fixtures in `voice-compare/`; `scripts/test-aligner.ts` and
`scripts/test-timeline-lint.ts` guard the contract (`video/qa/timeline-lint.ts`
flags `DEAD_AIR`, `OVERLAY_BEFORE_CUE`, `TEXT_OVERLAP`, `CUE_MISSING`,
`SCENE_TOO_SHORT`).

### 6.2 FFmpeg fallback vs. Remotion

`video/renderer/index.ts` tries Remotion first (frame-accurate React-driven
composition in `remotion/src/Video.tsx` — per-scene fade-in text overlays,
precise timing) and falls back automatically to a pure-FFmpeg pipeline
(`color` source + `drawtext` + audio mux, concatenated per scene) if
Remotion/Chromium isn't available in the runtime. To enable Remotion:

```bash
cd remotion
npm install     # pulls in Chromium via @remotion/cli — separate from the
                 # root workspace so the API/workers don't need it by default
```
No code changes needed — the root `renderVideo()` call will pick Remotion
up automatically on the next render once `remotion/node_modules` exists on
the same machine (or bake it into the Dockerfile if you want Remotion in
containers; the default `Dockerfile` only installs `ffmpeg`).

## 7. API reference

| Endpoint | Description |
|---|---|
| `POST /videos` | Create a job. Body: `{ "title": string, "audience"?: string, "duration"?: "auto" \| number, "topic"?: string }`. `topic` defaults to `title`. Enqueues the pipeline and returns `202` immediately. |
| `GET /videos/:id` | Full job record including scenes, reviews, execution plan. |
| `GET /videos/:id/status` | Lightweight polling: `{ id, state, errorMessage, updatedAt, finalVideoPath }`. |
| `GET /videos/:id/report` | Quality scores, per-scene repair counts, full cost breakdown by `CostEventType`, human-review flag. |
| `GET /health`, `GET /health/db` | Liveness / DB connectivity. |

Example:
```bash
curl -X POST http://localhost:8080/videos \
  -H 'Content-Type: application/json' \
  -d '{"title":"3 TikTok Ads mistakes","audience":"marketers","duration":"auto"}'
```

## 8. Retry & repair semantics

- Each agent step retries up to 3 times on schema-validation failure
  (`core/orchestrator/run-agent.ts`), preserving every attempt in
  `agent_outputs` (`UNIQUE(task_hash, attempt_number)`).
- Scene repair is capped at `SCENE_REPAIR_LIMIT` (default 3) **per scene**;
  a continuity-check failure after a repair round consumes the same
  counter rather than resetting it.
- On the second-plus repair attempt for a given scene, the Repair Agent
  automatically escalates to the `escalation` route
  (`claude-opus-4.8` by default) instead of retrying the same economy model.
- Budget exhaustion (`WAITING_BUDGET`) pauses a job in its current state
  rather than failing it, so it can resume after the next daily reset.

## 9. Known limitations

- **Model identifiers & pricing**: the default routing targets the
  OpenAI-compatible gateway (see §4); token prices in `config/models.json`
  are class-equivalent estimates since the gateway does not expose pricing.
- **Remotion** requires headless Chromium, installed separately
  (`cd remotion && npm install`) and not included in the default
  `Dockerfile`, which only installs `ffmpeg`. The system is fully
  functional without it via the FFmpeg fallback renderer.
- **Voice engine mock mode** writes a text placeholder instead of audio
  when `VOICE_PROVIDER=mock` (default) or no TTS key is configured; the
  FFmpeg renderer correctly detects this and mixes in silence instead of
  crashing, but you won't hear real narration until you configure
  `VOICE_PROVIDER=elevenlabs` + `ELEVENLABS_API_KEY`.
- **Asset providers**: without `PEXELS_API_KEY`/`PIXABAY_API_KEY`, asset
  search falls back to placeholder images (`picsum.photos`) so the
  pipeline still completes end-to-end.
- **Human review UI**: `human_reviews` / `human_review_sampling` are fully
  modeled and written to by the pipeline, but this build ships no reviewer
  dashboard — approve/reject by writing to the table directly or build a
  thin admin UI against `GET /videos/:id`.
