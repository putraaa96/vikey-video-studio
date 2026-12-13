import "dotenv/config";

// Single place that reads process.env so the rest of the codebase never
// touches process.env directly. Missing optional keys default sensibly;
// provider API keys are optional at boot (providers fall back to a local
// mock generator when a key is absent) so the project is runnable out of
// the box without live API credentials.
function readEnv(key: string, fallback?: string): string | undefined {
  const v = process.env[key];
  if (v === undefined || v === "") return fallback;
  return v;
}

export const env = {
  nodeEnv: readEnv("NODE_ENV", "development")!,
  port: parseInt(readEnv("PORT", "8080")!, 10),
  // API/UI bind host. Default loopback-only (security policy); Docker
  // Compose overrides this to 0.0.0.0 inside the container.
  apiHost: readEnv("API_HOST", "127.0.0.1")!,

  databaseUrl: readEnv("DATABASE_URL", "postgresql://vikey:vikey@localhost:5432/vikey")!,
  redisUrl: readEnv("REDIS_URL", "redis://localhost:6379")!,

  openaiApiKey: readEnv("OPENAI_API_KEY"),
  // Vikey is the primary OpenAI-compatible gateway for this application.
  // The variable name stays OPENAI_BASE_URL because the transport follows
  // the OpenAI chat-completions protocol, not because api.openai.com is used.
  openaiBaseUrl: readEnv("OPENAI_BASE_URL", "https://api.vikey.ai/v1")!,
  anthropicApiKey: readEnv("ANTHROPIC_API_KEY"),
  geminiApiKey: readEnv("GEMINI_API_KEY"),
  deepseekApiKey: readEnv("DEEPSEEK_API_KEY"),

  pexelsApiKey: readEnv("PEXELS_API_KEY"),
  pixabayApiKey: readEnv("PIXABAY_API_KEY"),

  voiceProvider: readEnv("VOICE_PROVIDER", "mock")!, // mock | elevenlabs | google | piper | edge | local
  // Edge TTS (gratis, tanpa akun, TIDAK resmi); gagal -> otomatis Piper.
  edgeTtsVoice: readEnv("EDGE_TTS_VOICE", "id-ID-GadisNeural")!,
  edgeTtsRate: readEnv("EDGE_TTS_RATE", "+0%")!,
  /** jeda tengah kalimat dari Edge (0,4–0,6 dtk di tiap koma/titik dua) dipadatkan ke nilai ini; 0 = tidak dipadatkan */
  /* Gaya caption storyboard bawaan: bar | pages (preset job menimpa). */
  captionStyle: (readEnv("CAPTION_STYLE", "bar") === "pages" ? "pages" : "bar") as "bar" | "pages",
  edgeTtsMaxPauseS: Math.max(0, parseFloat(readEnv("EDGE_TTS_MAX_PAUSE_S", "0")!)),
  /** laju bicara sasaran (huruf ucapan per detik suara aktif); 0 = tidak diratakan. Diukur dari 27 beat Edge nyata: rata-rata 12,9. */
  edgeTtsTempoTarget: Math.max(0, parseFloat(readEnv("EDGE_TTS_TEMPO_TARGET", "12.9")!)),
  /** simpangan atempo maksimum (0,08 = ±8%) */
  edgeTtsTempoMax: Math.min(0.15, Math.max(0, parseFloat(readEnv("EDGE_TTS_TEMPO_MAX", "0.08")!))),
  edgeTtsPython: readEnv("EDGE_TTS_PYTHON", "/opt/whisper/venv/bin/python")!,
  edgeTtsScript: readEnv("EDGE_TTS_SCRIPT", "/opt/edge/edge_say.py")!,
  elevenLabsApiKey: readEnv("ELEVENLABS_API_KEY"),
  elevenLabsVoiceId: readEnv("ELEVENLABS_VOICE_ID", "EXAVITQu4vr4xnSDxMaL")!,
  localTtsVoice: readEnv("LOCAL_TTS_VOICE", "id")!, // eSpeak NG voice/language for VOICE_PROVIDER=local
  // Google Cloud TTS (natural Indonesian: id-ID-Wavenet/Neural2 voices)
  googleTtsApiKey: readEnv("GOOGLE_TTS_API_KEY"),
  googleTtsVoice: readEnv("GOOGLE_TTS_VOICE", "id-ID-Wavenet-A")!,
  // When true, a failing paid voice engine falls back to local eSpeak
  // (with a logged reason) instead of failing the job. Default: false.
  voiceFallbackLocal: readEnv("VOICE_FALLBACK_LOCAL", "false") === "true",
  // Local Piper TTS (free, offline, natural Indonesian id_ID-news_tts-medium)
  piperBinary: readEnv("PIPER_BINARY", "/opt/piper/piper")!,
  piperModel: readEnv("PIPER_MODEL", "/opt/piper/id_ID-news_tts-medium.onnx")!,
  // Piper prosody (verified against piper 1.2.0 --help): length_scale
  // stretches phonemes (<1 = faster), noise_scale/noise_w add vocal variety,
  // sentence_silence adds trailing silence per sentence (we do per-phrase
  // pacing ourselves, so the default is 0).
  piperLengthScale: parseFloat(readEnv("PIPER_LENGTH_SCALE", "0.95")!),
  piperNoiseScale: parseFloat(readEnv("PIPER_NOISE_SCALE", "0.8")!),
  piperNoiseW: parseFloat(readEnv("PIPER_NOISE_W", "0.9")!),
  piperSentenceSilence: parseFloat(readEnv("PIPER_SENTENCE_SILENCE", "0")!),
  // Audio polish chain on narration before the final loudnorm (0 = off).
  audioPolish: readEnv("AUDIO_POLISH", "1") !== "0",

  storageRoot: readEnv("STORAGE_ROOT", "./storage")!,

  dailyBudgetEconomyUsd: parseFloat(readEnv("DAILY_BUDGET_ECONOMY_USD", "5.0")!),
  dailyBudgetPremiumUsd: parseFloat(readEnv("DAILY_BUDGET_PREMIUM_USD", "20.0")!),

  sceneRepairLimit: parseInt(readEnv("SCENE_REPAIR_LIMIT", "3")!, 10),

  // Scene timing follows the real narration WAV duration (P1 step 4):
  // scene duration = WAV duration + short tail gap, clamped to a minimum.
  // Fase 0: gap default 0.5 -> 0.15 (dead air; WAV lead/tail silence is now
  // trimmed in the voice engine, so the tail only needs a small breath).
  sceneTailGapS: parseFloat(readEnv("SCENE_TAIL_GAP_S", "0.15")!),
  sceneMinDurationS: parseFloat(readEnv("SCENE_MIN_DURATION_S", "1.5")!),

  // Fase 0: penjadwal kata. "heuristic-trimmed" (default, tanpa dependensi
  // baru) membagi kata proporsional pada durasi WAV ter-trim. "whisper"
  // (opsional) memakai whisper-timestamped bila terpasang; bila binary/model
  // tidak ada -> fallback otomatis ke heuristic-trimmed + log.
  wordAligner: readEnv("WORD_ALIGNER", "heuristic-trimmed")!,
  // faster-whisper (image worker: venv + model dibake saat build; lihat Dockerfile)
  whisperPython: readEnv("WHISPER_PYTHON", "/opt/whisper/venv/bin/python")!,
  whisperScript: readEnv("WHISPER_SCRIPT", "/opt/whisper/transcribe.py")!,
  whisperModel: readEnv("WHISPER_MODEL", "base")!,
  whisperModelDir: readEnv("WHISPER_MODEL_DIR", "/opt/whisper/models")!,
  whisperPersistent: readEnv("WHISPER_PERSISTENT", "1") !== "0",
  whisperIdleS: Math.max(0, parseInt(readEnv("WHISPER_IDLE_S", "600")!, 10)),
  whisperTimeoutS: Math.max(10, parseInt(readEnv("WHISPER_TIMEOUT_S", "120")!, 10)),
  /** fraksi kata naskah yang harus terpetakan langsung ke kata ASR agar dianggap "whisper" */
  whisperMinCoverage: Math.min(1, Math.max(0, parseFloat(readEnv("WHISPER_MIN_COVERAGE", "0.6")!))),

  // ---- PROMPT-v2 Fase 2 (fondasi Remotion) ----
  // Path browser headless untuk render Remotion. Kosong = biarkan Remotion
  // memakai Chrome Headless Shell yang diunduhnya sendiri (`npx remotion
  // browser ensure`). Diisi bila unduhan diblokir (mis. sandbox) atau di
  // Docker pakai chromium sistem (/usr/bin/chromium).
  remotionBrowserExecutable: readEnv("REMOTION_BROWSER_EXECUTABLE"),
  // Concurrency render Remotion. Default rendah (1) sesuai baseline §2.3
  // (mesin 1 vCPU); naikkan bila mesin punya core lebih.
  remotionConcurrency: Math.max(1, parseInt(readEnv("REMOTION_CONCURRENCY", "1")!, 10)),
  /** Jumlah scene storyboard yang dirender paralel (satu browser per scene). Lihat profil Fase 5: capture frame ~160 ms/frame per browser. */
  remotionSceneParallel: Math.max(1, parseInt(readEnv("REMOTION_SCENE_PARALLEL", "3")!, 10)),
  // Timeout render Remotion per invocation (detik). Default 300 = 5 menit.
  remotionTimeoutS: Math.max(30, parseInt(readEnv("REMOTION_TIMEOUT_S", "300")!, 10)),
  // Skala render draft (0.5 -> 540x960) untuk pratinjau/QA/repair cepat;
  // render final tetap 1.0. Dipakai jalur render motion (Fase 3).
  remotionDraftScale: Math.min(1, Math.max(0.25, parseFloat(readEnv("REMOTION_DRAFT_SCALE", "0.5")!))),

  // ---- PROMPT-v2 Fase 3 (template motion-first + integrasi render) ----
  // Pemilihan jalur render: "motion" (default — scene motion lewat Remotion,
  // scene lain lewat FFmpeg), "ffmpeg" (perilaku lama tanpa Remotion),
  // "hybrid" (sama dengan motion). Nilai lain -> motion.
  // Getter (dibaca per render) supaya env proses bisa meng-override .env.
  get renderer(): string {
    return readEnv("RENDERER", "motion")!;
  },
  // Cache render motion per scene: hash(props + versi skema + template +
  // fps/resolusi/skala). "0"/"false" menonaktifkan (untuk debug).
  get remotionCache(): boolean {
    return readEnv("REMOTION_CACHE", "1") !== "0";
  },
  // Mode draft jalur motion (RENDERER=hybrid|motion): segmen dirender pada
  // REMOTION_DRAFT_SCALE (default 0.5 -> 540x960) untuk pratinjau/repair.
  get renderMotionDraft(): boolean {
    return readEnv("RENDER_MOTION_DRAFT", "false") === "true";
  },
  // Versi prompt produksi: "v4" (default motion-first: LLM memilih template +
  // props tervalidasi zod) | "v3" (keluaran lama b-roll/kartu). Bisa
  // di-override ke "v3" untuk kompatibilitas job lama.
  productionPromptVersion: readEnv("PRODUCTION_PROMPT_VERSION", "v4")!,
  // Fase 5 (optimasi): "on" = lewati production agent + asset search; baris
  // Scene dibuat deterministik dari script (core/storyboard/scaffold.ts) dan
  // visual ditentukan storyboard pipeline saja. Default "off" = jalur lama.
  get productionMinimal(): string {
    return readEnv("PRODUCTION_MINIMAL", "off")!;
  },
  // Visual production mode: motion-first makes storyboard/Remotion the
  // primary visual path; legacy hybrid keeps footage-first compatibility.
  productionVisualMode: readEnv("PRODUCTION_VISUAL_MODE", "motion")!,
  // Output token budget untuk production agent (JSON panjang: scene + shots +
  // props). max_tokens adalah batas atas, bukan biaya — token tak terpakai
  // tidak ditagih. Naikkan ini bila production JSON masih terpotong.
  productionMaxOutputTokens: Math.max(
    1024,
    parseInt(readEnv("PRODUCTION_MAX_OUTPUT_TOKENS", "4096")!, 10),
  ),

  useMockProviders: readEnv("USE_MOCK_PROVIDERS", "true") === "true",

  // Batch queue scheduler (Tahap C): poll interval for the in-API loop.
  batchPollMs: parseInt(readEnv("BATCH_POLL_MS", "2500")!, 10),

  // ---- Studio Tahap F (keandalan & perawatan) ----
  // Peringatan ruang disk kosong (GB) di halaman Sistem.
  studioDiskAlertFreeGb: parseFloat(readEnv("STUDIO_DISK_ALERT_FREE_GB", "5")!),
  // Backup DB terjadwal: jam lokal eksekusi + jumlah backup yang disimpan.
  studioBackupHour: parseInt(readEnv("STUDIO_BACKUP_HOUR", "3")!, 10),
  studioBackupKeep: parseInt(readEnv("STUDIO_BACKUP_KEEP", "7")!, 10),
  // Folder backup (opsional). Default: <storageRoot>/backups. Lewat
  // docker-compose, STUDIO_BACKUP_HOST_DIR memetakan folder HOST ke path ini
  // agar backup tidak ikut hilang bersama volume storage.
  studioBackupDir: readEnv("STUDIO_BACKUP_DIR"),
  // Retensi: usia maksimum file final.mp4 (hari) + batas ukuran storage renders (GB).
  studioRetentionDays: parseInt(readEnv("STUDIO_RETENTION_DAYS", "30")!, 10),
  studioMaxStorageGb: parseFloat(readEnv("STUDIO_MAX_STORAGE_GB", "10")!),

  // ---- PROMPT-v2 Fase 4 (QA berbasis hasil render) ----
  // REVIEW_VISION=on: kirim 1 frame tengah per scene b-roll yang dicurigai
  // ke Gemini Flash untuk mencocokkan mustAvoid. Maks 4 frame per video.
  // Default "off" — tidak ada biaya LLM tambahan.
  reviewVision: readEnv("REVIEW_VISION", "off")!,
};
