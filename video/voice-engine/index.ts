import { mkdir, writeFile, stat, rename, rm } from "node:fs/promises";
import path from "node:path";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { env } from "../../core/env.js";
import { childLogger } from "../../core/logger/index.js";
import { recordCostEvent } from "../../core/cost/cost-engine.js";
import { logJobEvent } from "../../core/studio/job-logs.js";
import { normalizeForSpeech } from "./normalize.js";
import { speechRate, spokenUnits, tempoFactor } from "./tempo.js";
export { normalizeForSpeech, numberToSpeech } from "./normalize.js";

const log = childLogger("voice-engine");
const execFileAsync = promisify(execFile);

/**
 * Konversi MP3 TTS (ElevenLabs/Google) ke WAV PCM 16-bit SEBELUM probing.
 * Alasan: ffprobe `format=duration` pada MP3 VBR tanpa Xing header hanya
 * MENGESTIMASI durasi dari bitrate dan sering under-report; scene lalu
 * dihitung terlalu pendek dan mux `-t` MEMOTONG kalimat di tengah (audio
 * narration "terkepotong" padahal file suaranya utuh). WAV PCM punya durasi
 * eksak sehingga probe dan pemotongan scene selalu konsisten.
 */
async function convertToAccurateWav(mp3Path: string): Promise<string> {
  const wavPath = mp3Path.replace(/\.mp3$/i, ".wav");
  await execFileAsync(
    "ffmpeg",
    ["-y", "-v", "error", "-i", mp3Path, "-map", "0:a:0", "-c:a", "pcm_s16le", wavPath],
    { timeout: 30_000 },
  );
  return wavPath;
}

export interface VoiceProfile {
  voiceId?: string;
  language?: string;
  speed?: number; // 0.5 - 2.0
  /* Tahap E (preset gaya): override parsial prosodi Piper. Tidak diisi =
     default env (perilaku lama tidak berubah). */
  piper?: Partial<PiperParams>;
}

export interface VoiceGenerationResult {
  filePath: string;
  durationMs: number;
  provider: string;
}

export interface VoiceEngine {
  generateVoice(text: string, profile: VoiceProfile, videoJobId?: string): Promise<VoiceGenerationResult>;
}

// ---- ElevenLabs implementation -------------------------------------------
class ElevenLabsVoiceEngine implements VoiceEngine {
  async generateVoice(text: string, profile: VoiceProfile): Promise<VoiceGenerationResult> {
    if (!env.elevenLabsApiKey) {
      throw new Error("ELEVENLABS_API_KEY not configured");
    }
const voiceId = profile.voiceId ?? env.elevenLabsVoiceId;
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "xi-api-key": env.elevenLabsApiKey,
      },
      body: JSON.stringify({ text, model_id: "eleven_multilingual_v2" }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`ElevenLabs HTTP ${res.status}: ${body.slice(0, 300)}`);
    }

    const buffer = Buffer.from(await res.arrayBuffer());
    const outDir = path.join(env.storageRoot, "voice");
    await mkdir(outDir, { recursive: true });
    const filePath = path.join(outDir, `${hashText(text)}.mp3`);
    await writeFile(filePath, buffer);

    // Konversi ke WAV agar durasi ter-probe eksak (MP3 VBR under-report).
    const accuratePath = await convertToAccurateWav(filePath);

    // Real duration from the written WAV; word-rate estimate only as a
    // fallback when ffprobe cannot read it (timeline probes again anyway).
    const probed = await probeAudioDurationMs(accuratePath);
    const words = text.split(/\s+/).length;
    const durationMs = probed ?? Math.max(800, (words / 150) * 60_000);

    return { filePath: accuratePath, durationMs, provider: "elevenlabs" };
  }
}

// ---- Local mock TTS (silent-but-valid placeholder audio) -----------------
class MockVoiceEngine implements VoiceEngine {
  async generateVoice(text: string, _profile: VoiceProfile): Promise<VoiceGenerationResult> {
    const outDir = path.join(env.storageRoot, "voice");
    await mkdir(outDir, { recursive: true });
    const filePath = path.join(outDir, `${hashText(text)}.txt`); // placeholder marker file (see README)
    await writeFile(filePath, `MOCK VOICE-OVER AUDIO PLACEHOLDER\n\n${text}\n`);

    const words = text.split(/\s+/).length;
    const durationMs = Math.max(800, (words / 150) * 60_000);

    return { filePath, durationMs, provider: "mock" };
  }
}

// Local spoken audio for offline development. The Dockerfile installs espeak-ng.
class LocalVoiceEngine implements VoiceEngine {
  async generateVoice(text: string, profile: VoiceProfile): Promise<VoiceGenerationResult> {
    const outDir = path.join(env.storageRoot, "voice");
    await mkdir(outDir, { recursive: true });
    const filePath = path.join(outDir, `${hashText(text)}.wav`);
    const language = profile.language || env.localTtsVoice;
    await execFileAsync("espeak-ng", ["-v", language, "-s", "165", "-w", filePath, text], {
      timeout: 30_000,
    });
    const words = text.trim().split(/\s+/).length;
    return { filePath, durationMs: Math.max(800, (words / 165) * 60_000), provider: "local-espeak" };
  }
}

function hashText(text: string): string {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (Math.imul(31, h) + text.charCodeAt(i)) | 0;
  return Math.abs(h).toString(16);
}

/**
 * Probes the REAL duration of a generated audio file via ffprobe.
 * Returns null (never throws) when the file is missing, unreadable, or has
 * no decodable duration — callers must handle null explicitly instead of
 * assuming a default scene length.
 */
export async function probeAudioDurationMs(filePath: string): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v", "error",
        "-show_entries", "format=duration",
        "-of", "csv=p=0",
        filePath,
      ],
      { timeout: 15_000 },
    );
    const parsed = parseFloat(stdout.trim());
    if (!Number.isFinite(parsed) || parsed <= 0.2) {
      // Narration is never shorter than 0.2s — a smaller "duration" means
      // ffprobe decoded garbage (e.g. a text file misdetected as audio).
      log.warn({ filePath, parsed }, "ffprobe returned an implausible duration (corrupt file?)");
      return null;
    }
    return Math.round(parsed * 1000);
  } catch (err) {
    log.warn({ filePath, err: String(err) }, "could not probe audio duration (file missing or corrupt?)");
    return null;
  }
}

// ---- Google Cloud TTS (natural Indonesian, configurable option) ----------
// Neural/Wavenet id-ID voices. Simple REST call with an API key; returns a
// base64 MP3 that we write to storage. Cost on the paid tier is ~$16 per
// 1M chars (Neural2/Wavenet); the free tier covers 1M chars/month, which is
// thousands of 45-second videos — so a single job costs fractions of a cent.
class GoogleCloudVoiceEngine implements VoiceEngine {
  async generateVoice(text: string, profile: VoiceProfile): Promise<VoiceGenerationResult> {
    if (!env.googleTtsApiKey) {
      throw new Error("GOOGLE_TTS_API_KEY not configured");
    }
    const languageCode = (profile.language ?? env.localTtsVoice ?? "id").slice(0, 2) === "id" ? "id-ID" : (profile.language ?? env.localTtsVoice ?? "id-ID");
    const voiceName = env.googleTtsVoice || `${languageCode}-Wavenet-A`;
    const res = await fetch(`https://texttospeech.googleapis.com/v1/text:synthesize?key=${env.googleTtsApiKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        input: { text },
        voice: { languageCode, name: voiceName },
        audioConfig: { audioEncoding: "MP3", speakingRate: profile.speed ?? 1.0 },
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`Google TTS HTTP ${res.status}: ${body.slice(0, 300)}`);
    }
    const data: any = await res.json();
    if (!data.audioContent) throw new Error("Google TTS returned no audioContent");
    const buffer = Buffer.from(data.audioContent, "base64");
    if (!buffer.length) throw new Error("Google TTS audio is empty");

    const outDir = path.join(env.storageRoot, "voice");
    await mkdir(outDir, { recursive: true });
    const filePath = path.join(outDir, `g-${hashText(text + voiceName)}.mp3`);
    await writeFile(filePath, buffer);

    // Konversi ke WAV agar durasi ter-probe eksak (MP3 VBR under-report).
    const accuratePath = await convertToAccurateWav(filePath);

    // Real duration from the file we just wrote; fall back to a word-rate
    // estimate only if ffprobe cannot read it (logged by the probe).
    const probed = await probeAudioDurationMs(accuratePath);
    const words = text.trim().split(/\s+/).length;
    const durationMs = probed ?? Math.max(800, (words / 150) * 60_000);
    return { filePath: accuratePath, durationMs, provider: "google-cloud" };
  }
}

// ---- Local Piper TTS (free, offline, natural Indonesian) ------------------
// id_ID-news_tts-medium, baked into the agent-worker image (/opt/piper).
// License note: repo is labeled MIT, but this voice's MODEL_CARD dataset
// license is unresolved ("See URL" -> mismatched Kaggle entry) — commercial
// use is NOT confirmed. Piper output can peak near 0 dBFS, so the WAV is
// attenuated by a fixed gain (-2.5 dB) afterwards: pure sample scaling,
// zero duration change, guaranteed headroom against clipping.
//
// Naturalness (T5): the script text is normalized for speech (numbers ->
// words, abbreviations spelled out), split into short phrases at commas and
// connectors, synthesized per phrase with small DETERMINISTIC prosody jitter
// (hash of job id + phrase index, +-5%), and the phrase WAVs are joined with
// varied pauses (longer after sentence ends, shorter after commas). Scene
// duration comes from probing the FINAL wav, so timeline + karaoke stay in
// sync. AUDIO_POLISH=1 (default) adds a light broadcast chain before mux.
const CONNECTORS = ["dan", "tapi", "karena", "jadi", "lalu", "tetapi", "atau"];

export interface PiperParams {
  lengthScale: number;
  noiseScale: number;
  noiseW: number;
  sentenceSilence: number;
}

export function defaultPiperParams(): PiperParams {
  return { lengthScale: env.piperLengthScale, noiseScale: env.piperNoiseScale, noiseW: env.piperNoiseW, sentenceSilence: env.piperSentenceSilence };
}

/** Tahap E: base env + override preset gaya (murni; diuji langsung). */
export function resolvePiperParams(profile: VoiceProfile = {}): PiperParams {
  return { ...defaultPiperParams(), ...(profile.piper ?? {}) };
}

/** Deterministic 32-bit hash (same scheme as mock-generator's hashSeed). */
function hashSeed(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) h = (Math.imul(31, h) + input.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/**
 * Splits narration into short spoken phrases: at sentence enders and commas,
 * and before connectors (dan/tapi/karena/jadi/...). Phrases shorter than 3
 * words are merged with their neighbour. Returns phrases + the pause that
 * should FOLLOW each phrase (150-350ms; longer after sentence/question end).
 */
export function buildSpeechPhrases(text: string): Array<{ phrase: string; pauseMs: number }> {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return [];

  // First split at sentence enders / commas, keeping the punctuation.
  const chunks = clean.split(/(?<=[.!?])\s+|(?<=,)\s+/).filter(Boolean);
  // Then split BEFORE connectors. The capture group keeps the connector as
  // its own element; we re-attach it to the FOLLOWING phrase below.
  const pieces: string[] = [];
  for (const chunk of chunks) {
    const parts = chunk.split(new RegExp(`\\b(${CONNECTORS.join("|")})\\b\\s+`, "gi")).filter(Boolean);
    for (const part of parts) pieces.push(part.trim());
  }
  const reattached: string[] = [];
  let pendingConnector: string | null = null;
  for (const piece of pieces) {
    const isBareConnector = new RegExp(`^(${CONNECTORS.join("|")})$`, "i").test(piece);
    if (isBareConnector) {
      pendingConnector = piece; // connector leads the NEXT phrase
      continue;
    }
    reattached.push(pendingConnector ? `${pendingConnector} ${piece}` : piece);
    pendingConnector = null;
  }
  if (pendingConnector) reattached.push(pendingConnector);

  // Merge tiny fragments (<3 words) into the previous piece.
  const merged: string[] = [];
  for (const piece of reattached) {
    const words = piece.split(/\s+/).length;
    const prevWords = merged.length > 0 ? merged[merged.length - 1].split(/\s+/).length : Infinity;
    if (words < 3 && prevWords < 6 && merged.length > 0) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${piece}`;
    } else {
      merged.push(piece);
    }
  }

  return merged.map((phrase, i) => {
    const endsSentence = /[.!?]["']?$/.test(phrase);
    const endsComma = /,["']?$/.test(phrase);
    // Base pause 180-320ms + deterministic jitter from job-agnostic content.
    const jitter = (hashSeed(`${i}:${phrase}`) % 60) - 30; // +-30ms
    const pauseMs = Math.max(150, Math.min(350, (endsSentence ? 300 : endsComma ? 180 : 220) + jitter));
    return { phrase, pauseMs };
  });
}

/** Prosody jitter +-5%, deterministic from job id + phrase index. */
function jitterParams(base: PiperParams, seedKey: string, index: number): PiperParams {
  const seed = hashSeed(`${seedKey}#${index}`);
  const factor = ((seed % 100) / 100) * 0.1 - 0.05; // -0.05..+0.05
  const jitter = (v: number) => Math.max(0.05, Number((v * (1 + factor)).toFixed(3)));
  return {
    ...base,
    lengthScale: jitter(base.lengthScale),
    noiseScale: jitter(base.noiseScale),
  };
}

async function runPiper(text: string, params: PiperParams, outPath: string): Promise<void> {
  const args = [
    "--model", env.piperModel,
    "--length_scale", String(params.lengthScale),
    "--noise_scale", String(params.noiseScale),
    "--noise_w", String(params.noiseW),
    "--sentence_silence", String(params.sentenceSilence),
    "--output_file", outPath,
  ];
  await new Promise<void>((resolve, reject) => {
    const child = spawn(env.piperBinary, args, { stdio: ["pipe", "ignore", "pipe"] });
    let stderr = "";
    child.stderr?.on("data", (d: Buffer) => (stderr += d.toString()));
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("piper timed out after 60s"));
    }, 60_000);
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`piper exit ${code}: ${stderr.slice(-400)}`));
    });
    // proses anak yang keluar sebelum membaca stdin (mis. impor gagal) -> EPIPE; tanpa handler ini proses induk MATI
    child.stdin!.on("error", () => undefined);
    child.stdin!.end(text);
  });
}

const AUDIO_POLISH_CHAIN = [
  "highpass=f=80",
  "acompressor=threshold=-18dB:ratio=2.5:attack=15:release=150",
  "equalizer=f=200:t=q:w=0.8:g=1.2", // slight warmth
  "aecho=0.6:0.25:60:0.12", // very thin room
  "volume=-2.5dB", // anti-clipping headroom
].join(",");

// Fase 0 (timing dari audio nyata): Piper menulis hening pendek di awal dan
// akhir WAV. Keduanya dipangkas dengan silenceremove (awal + akhir via
// areverse) SEBELUM durasi scene dan timing kata dihitung, sehingga
// subtitle tidak bergeser dan dead air turun. Jeda antar frasa (di TENGAH
// file) TIDAK tersentuh karena hanya tepi awal/akhir yang dipangkas.
// Ambang diverifikasi pada WAV nyata di voice-compare/ (scripts/
// measure-dead-air.ts): lead ≤0.11s, tail ≤0.28s, huruf akhir tidak
// terpangkas (hening sisa 0.05-0.10s tetap ada pada file yang suaranya
// mereda perlahan).
const TRIM_LEAD_SILENCE_S = 0.05;
const TRIM_TAIL_SILENCE_S = 0.12;
const TRIM_THRESHOLD_DB = -45;

/**
 * Trims leading/trailing silence of a WAV in place (via a temp file), keeping
 * mid-file phrase pauses untouched. Falls back silently to the original file
 * when ffmpeg fails — trimming is an optimization, not a hard requirement.
 * Returns the trimmed duration in ms when it could be probed, else null.
 */
export async function trimSilenceInPlace(wavPath: string): Promise<number | null> {
  const tmp = `${wavPath}.trim.wav`;
  try {
    await execFileAsync(
      "ffmpeg",
      [
        "-y", "-hide_banner", "-loglevel", "error",
        "-i", wavPath,
        "-af",
        // Only the two EDGES are trimmed: lead on the first pass, then the
        // file is reversed and the (now) leading = original trailing silence
        // is trimmed, then reversed back. Mid-file pauses are not edges.
        `silenceremove=start_periods=1:start_silence=${TRIM_LEAD_SILENCE_S}:start_threshold=${TRIM_THRESHOLD_DB}dB,areverse,silenceremove=start_periods=1:start_silence=${TRIM_TAIL_SILENCE_S}:start_threshold=${TRIM_THRESHOLD_DB}dB,areverse`,
        "-c:a", "pcm_s16le",
        tmp,
      ],
      { timeout: 60_000 },
    );
    const ms = await probeAudioDurationMs(tmp);
    if (ms === null) {
      // Trim menghasilkan audio tak masuk akal (mis. semua hening) -> buang
      // hasilnya, pertahankan WAV asli agar scene tidak tiba-tiba lenyap.
      await rm(tmp, { force: true });
      log.warn({ wavPath }, "trim result implausible (all silence?); keeping untrimmed WAV");
      return null;
    }
    await rename(tmp, wavPath);
    return ms;
  } catch (err) {
    log.warn({ wavPath, err: String(err) }, "silence trim failed; keeping untrimmed WAV");
    await rm(tmp, { force: true });
    return null;
  }
}

// ---- Edge TTS (gratis, tanpa akun, tidak resmi) --------------------------
// Suara saraf id-ID-GadisNeural/ArdiNeural lewat layanan "Read aloud" Edge.
// Teks DIKIRIM ke server Microsoft. Tidak ada jaminan layanan: bila gagal
// (jaringan/diblokir/berubah), otomatis jatuh ke Piper (lokal) dan dicatat.
// Hasil: MP3 -> WAV PCM (durasi eksak) + polish ringan + trim hening tepi,
// sehingga timeline/alignment membaca audio akhir yang sama seperti Piper.
/**
 * Pemutus sirkuit: layanan Edge yang macet memakan 45 dtk per beat (10 beat = 7,5 menit tertahan).
 * Setelah EDGE_BREAKER_FAILS kegagalan beruntun, beat berikutnya langsung ke Piper selama EDGE_BREAKER_COOLDOWN_MS,
 * lalu Edge dicoba lagi. Beat yang jatuh ke cadangan ditandai di UI dan bisa dicoba ulang.
 */
const EDGE_BREAKER_FAILS = 2;
const EDGE_BREAKER_COOLDOWN_MS = 90_000;
let edgeFails = 0;
let edgeSkipUntil = 0;
export function resetEdgeBreaker(): void { edgeFails = 0; edgeSkipUntil = 0; }

/**
 * Jatuh ke Piper terlihat "berhasil" (video tetap jadi), jadi tanpa tanda ini regresi Edge (mis. edge-tts usang
 * ditolak 403 oleh Microsoft) bisa lolos berhari-hari. Tulis SATU peringatan per job ke log job (terlihat di UI).
 */
const edgeFallbackNoted = new Set<string>();
function noteEdgeFallback(videoJobId: string | undefined, reason: string): void {
  if (!videoJobId || edgeFallbackNoted.has(videoJobId)) return;
  if (edgeFallbackNoted.size >= 500) edgeFallbackNoted.clear();
  edgeFallbackNoted.add(videoJobId);
  void logJobEvent({ videoJobId, source: "system", level: "warn", message: `Suara utama (Edge TTS) gagal; beat memakai suara cadangan Piper. Penyebab: ${reason.slice(0, 300)}` });
}

class EdgeVoiceEngine implements VoiceEngine {
  async generateVoice(text: string, profile: VoiceProfile, videoJobId?: string): Promise<VoiceGenerationResult> {
    const outDir = path.join(env.storageRoot, "voice");
    await mkdir(outDir, { recursive: true });
    const spoken = normalizeForSpeech(text);
    const rate = profile.speed && profile.speed !== 1 ? `${profile.speed > 1 ? "+" : ""}${Math.round((profile.speed - 1) * 100)}%` : env.edgeTtsRate;
    const tempoTag = env.edgeTtsTempoTarget > 0 ? `|t${env.edgeTtsTempoTarget}/${env.edgeTtsTempoMax}` : "";
    const key = hashText(`${env.edgeTtsVoice}|${rate}|p${env.edgeTtsMaxPauseS}${tempoTag}|${spoken}`);
    // Edge menyisipkan jeda 0,4–0,6 dtk di tiap koma/titik dua → terasa dead air. Padatkan jeda tengah ≥0,3 dtk.
    const compactPauses = env.edgeTtsMaxPauseS > 0 ? `silenceremove=stop_periods=-1:stop_duration=0.30:stop_threshold=-38dB:stop_silence=${env.edgeTtsMaxPauseS},` : "";
    const mp3 = path.join(outDir, `edge-${key}.mp3`);
    const finalPath = path.join(outDir, `edge-${key}.wav`);
    const cached = await stat(finalPath).then((s) => s.isFile()).catch(() => false);
    if (!cached && Date.now() < edgeSkipUntil) {
      log.warn({ skipForMs: edgeSkipUntil - Date.now() }, "Edge TTS dilewati (pemutus sirkuit terbuka); memakai Piper");
      noteEdgeFallback(videoJobId, "pemutus sirkuit terbuka setelah kegagalan beruntun");
      return engines.piper.generateVoice(text, profile, videoJobId);
    }
    try {
      if (!cached) {
        await new Promise<void>((resolve, reject) => {
          const child = spawn(env.edgeTtsPython, [env.edgeTtsScript, "--voice", env.edgeTtsVoice, "--rate", rate, "--out", mp3], { stdio: ["pipe", "ignore", "pipe"] });
          let stderr = "";
          child.stderr?.on("data", (d: Buffer) => (stderr += d.toString()));
          const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("edge-tts timed out after 45s")); }, 45_000);
          child.on("error", (err) => { clearTimeout(timer); reject(err); });
          child.on("close", (code) => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error(`edge-tts exit ${code}: ${stderr.slice(-300)}`)); });
          child.stdin!.on("error", () => undefined); // lihat catatan EPIPE di runPiper
          child.stdin!.end(spoken);
        });
        await execFileAsync(
          "ffmpeg",
          ["-y", "-hide_banner", "-loglevel", "error", "-i", mp3, "-af", `${compactPauses}highpass=f=70,acompressor=threshold=-20dB:ratio=2:attack=10:release=120,volume=-2.5dB`, "-ar", "24000", "-ac", "1", "-c:a", "pcm_s16le", finalPath],
          { timeout: 60_000 },
        );
        await rm(mp3, { force: true });
        await trimSilenceInPlace(finalPath);
        await equalizeTempoInPlace(finalPath, spoken);
        edgeFails = 0;
      }
      const probed = await probeAudioDurationMs(finalPath);
      if (probed === null) throw new Error("WAV edge-tts tidak dapat diproba");
      return { filePath: finalPath, durationMs: probed, provider: "edge" };
    } catch (err) {
      if (++edgeFails >= EDGE_BREAKER_FAILS) edgeSkipUntil = Date.now() + EDGE_BREAKER_COOLDOWN_MS;
      log.warn({ err: String(err).slice(0, 300), beruntun: edgeFails }, "edge-tts gagal; fallback ke Piper");
      noteEdgeFallback(videoJobId, String(err));
      await rm(mp3, { force: true }).catch(() => undefined);
      return engines.piper.generateVoice(text, profile, videoJobId);
    }
  }
}

/**
 * Ratakan laju bicara antar beat: Edge memilih tempo berbeda per kalimat (sebaran ±10% pada data nyata),
 * terdengar sebagai "tiba-tiba lebih cepat/lambat" di antara beat. Laju diukur per berkas (huruf ucapan per
 * detik suara aktif) lalu disesuaikan ke sasaran tetap dengan atempo (nada tetap), dijepit ±EDGE_TTS_TEMPO_MAX.
 * Sasaran TETAP (bukan median video) agar revisi satu beat tidak mengubah beat lain. Gagal -> berkas apa adanya.
 */
export async function equalizeTempoInPlace(wavPath: string, spoken: string): Promise<number> {
  if (env.edgeTtsTempoTarget <= 0 || env.edgeTtsTempoMax <= 0) return 1;
  try {
    const r = await speechRate(wavPath, spokenUnits(spoken));
    if (!r) return 1;
    const f = tempoFactor(r.unitsPerSecond, env.edgeTtsTempoTarget, env.edgeTtsTempoMax);
    if (f === 1) return 1;
    const tmp = `${wavPath}.tempo.wav`;
    await execFileAsync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-i", wavPath, "-af", `atempo=${f}`, "-c:a", "pcm_s16le", tmp], { timeout: 60_000 });
    if ((await probeAudioDurationMs(tmp)) === null) { await rm(tmp, { force: true }); return 1; }
    await rename(tmp, wavPath);
    log.info({ rate: Number(r.unitsPerSecond.toFixed(2)), factor: f }, "tempo suara diratakan");
    return f;
  } catch (err) {
    log.warn({ err: String(err).slice(0, 200) }, "pemerataan tempo gagal; suara dipakai apa adanya");
    return 1;
  }
}

class PiperVoiceEngine implements VoiceEngine {
  async generateVoice(text: string, profile: VoiceProfile, videoJobId?: string): Promise<VoiceGenerationResult> {
    const outDir = path.join(env.storageRoot, "voice");
    await mkdir(outDir, { recursive: true });

    // TTS input only — subtitles/timeline keep the ORIGINAL text.
    const spoken = normalizeForSpeech(text);
    const phrases = buildSpeechPhrases(spoken);
    const seedKey = `${videoJobId ?? "nojob"}:${hashSeed(spoken)}`;
    const base = resolvePiperParams(profile);
    /* Kunci cache menyertakan override preset agar dua preset berbeda tidak
       saling memakai WAV prosodi yang berbeda (tanpa override = nama lama). */
    const finalPath = path.join(outDir, `piper-${hashText(text)}-${hashText(JSON.stringify(profile.piper ?? ""))}.wav`);
    const phraseFiles: Array<{ file: string; pauseMs: number }> = [];

    for (const [i, { phrase, pauseMs }] of phrases.entries()) {
      const params = jitterParams(base, seedKey, i);
      const file = path.join(outDir, `piper-phrase-${hashText(`${seedKey}#${i}:${phrase}`)}.wav`);
      if (!(await stat(file).then((s) => s.isFile()).catch(() => false))) {
        await runPiper(phrase, params, file);
      }
      phraseFiles.push({ file, pauseMs });
    }

    // Join phrase WAVs with varied pauses (concat demuxer needs silence files).
    let concatWav = phraseFiles[0]?.file ?? finalPath;
    if (phraseFiles.length > 1) {
      const listPath = `${finalPath}.parts.txt`;
      const lines: string[] = [];
      for (const [i, p] of phraseFiles.entries()) {
        // concat demuxer resolves relative entries against the LIST's folder —
        // always write absolute paths.
        lines.push(`file '${path.resolve(p.file).replace(/\\/g, "/")}'`);
        if (i < phraseFiles.length - 1 && p.pauseMs > 0) {
          const sil = path.join(outDir, `piper-sil-${p.pauseMs}.wav`);
          if (!(await stat(sil).then((s) => s.isFile()).catch(() => false))) {
            await execFileAsync(
              "ffmpeg",
              ["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", `anullsrc=r=22050:cl=mono`, "-t", String(p.pauseMs / 1000), "-c:a", "pcm_s16le", sil],
              { timeout: 30_000 },
            );
          }
          lines.push(`file '${path.resolve(sil).replace(/\\/g, "/")}'`);
        }
      }
      await writeFile(listPath, lines.join("\n"));
      concatWav = `${finalPath}.joined.wav`;
      await execFileAsync(
        "ffmpeg",
        ["-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", listPath, "-c:a", "pcm_s16le", concatWav],
        { timeout: 60_000 },
      );
      await (await import("node:fs/promises")).rm(listPath, { force: true });
    }

    // Final pass: optional polish chain (always the -2.5dB headroom pass).
    const chain = env.audioPolish ? `${AUDIO_POLISH_CHAIN}` : "volume=-2.5dB";
    await execFileAsync(
      "ffmpeg",
      ["-y", "-hide_banner", "-loglevel", "error", "-i", concatWav, "-af", chain, "-c:a", "pcm_s16le", finalPath],
      { timeout: 60_000 },
    );
    if (concatWav !== finalPath && concatWav !== phraseFiles[0]?.file) {
      await (await import("node:fs/promises")).rm(concatWav, { force: true });
    }

    // Fase 0: trim leading/trailing Piper silence IN PLACE so every
    // downstream step (scene duration, word alignment) reads the trimmed
    // audio. probeAudioDurationMs(null-check inside trim) rejects files
    // shorter than 0.2s, so a failed trim falls back to the untrimmed file.
    await trimSilenceInPlace(finalPath);

    const probed = await probeAudioDurationMs(finalPath);
    const words = spoken.trim().split(/\s+/).length;
    const durationMs = probed ?? Math.max(800, (words / 150) * 60_000);
    return { filePath: finalPath, durationMs, provider: "piper" };
  }
}

// Exposed for scripts/voice-compare.ts: same synthesis path, explicit params.
export async function synthesizePiperVariants(
  text: string,
  variants: Array<{ name: string; params: PiperParams; polish: boolean; jobId: string }>,
  outDir: string,
): Promise<Array<{ name: string; file: string }>> {
  await mkdir(outDir, { recursive: true });
  const spoken = normalizeForSpeech(text);
  const phrases = buildSpeechPhrases(spoken);
  const results: Array<{ name: string; file: string }> = [];
  for (const v of variants) {
    const parts: string[] = [];
    for (const [i, { phrase, pauseMs }] of phrases.entries()) {
      const params = jitterParams(v.params, `${v.jobId}:${v.name}`, i);
      const file = path.join(outDir, `tmp-${v.name}-${i}.wav`);
      await runPiper(phrase, params, file);
      parts.push(file);
      if (i < phrases.length - 1) {
        const sil = path.join(outDir, `tmp-${v.name}-sil.wav`);
        await execFileAsync(
          "ffmpeg",
          ["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "anullsrc=r=22050:cl=mono", "-t", String(pauseMs / 1000), "-c:a", "pcm_s16le", sil],
          { timeout: 30_000 },
        );
        parts.push(sil);
      }
    }
    const listPath = path.join(outDir, `tmp-${v.name}.txt`);
    await writeFile(listPath, parts.map((f) => `file '${path.resolve(f).replace(/\\/g, "/")}'`).join("\n"));
    const joined = path.join(outDir, `tmp-${v.name}-joined.wav`);
    await execFileAsync(
      "ffmpeg",
      ["-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", listPath, "-c:a", "pcm_s16le", joined],
      { timeout: 60_000 },
    );
    const chain = v.polish ? AUDIO_POLISH_CHAIN : "volume=-2.5dB";
    const out = path.join(outDir, `${v.name}.wav`);
    await execFileAsync(
      "ffmpeg",
      ["-y", "-hide_banner", "-loglevel", "error", "-i", joined, "-af", chain, "-c:a", "pcm_s16le", out],
      { timeout: 60_000 },
    );
    results.push({ name: v.name, file: out });
    await (await import("node:fs/promises")).rm(listPath, { force: true });
    for (const p of parts) await (await import("node:fs/promises")).rm(p, { force: true });
    await (await import("node:fs/promises")).rm(joined, { force: true });
  }
  return results;
}

const engines: Record<string, VoiceEngine> = {
  elevenlabs: new ElevenLabsVoiceEngine(),
  google: new GoogleCloudVoiceEngine(),
  piper: new PiperVoiceEngine(),
  edge: new EdgeVoiceEngine(),
  mock: new MockVoiceEngine(),
  local: new LocalVoiceEngine(),
};

// Exported strictly for tests: lets fixtures stub engine implementations
// without touching process.env or network services.
export const voiceEngineRegistry = engines;

// USD per character, per provider (keyed by VoiceGenerationResult.provider).
// Providers not listed (mock, local-espeak, piper) are free -> 0.
// elevenlabs: placeholder estimate, to be corrected against the real plan.
const VOICE_COST_PER_CHAR: Record<string, number> = {
  "google-cloud": 0.00003,
  elevenlabs: 0.00022,
  edge: 0,
};

/**
 * Entry point used by the pipeline. Voice provider is chosen by
 * VOICE_PROVIDER env var, never hardcoded into agent/pipeline code —
 * swapping TTS vendors means changing one env var and adding a class here.
 *
 * Optional safety net: VOICE_FALLBACK_LOCAL=true makes a failing paid
 * engine fall back to the local eSpeak engine (with a logged reason)
 * instead of failing the whole job. Default is false, preserving the
 * "explicit provider must fail loudly" guarantee.
 */
export async function generateVoice(
  text: string,
  voiceProfile: VoiceProfile = {},
  videoJobId?: string,
): Promise<VoiceGenerationResult> {
  const providerName = env.voiceProvider in engines ? env.voiceProvider : "mock";
  const engine = engines[providerName];

  try {
    const result = await engine.generateVoice(text, voiceProfile, videoJobId);
    try {
      await recordCostEvent({
        videoJobId,
        type: "VOICE_GENERATION",
        provider: result.provider,
        budgetPool: "economy",
        unitsUsed: text.length,
        costUsd: (VOICE_COST_PER_CHAR[result.provider] ?? 0) * text.length,
        metadata: { chars: text.length },
      });
    } catch (costErr) {
      // Cost-ledger hiccups must never kill an otherwise successful render.
      log.warn({ err: String(costErr) }, "could not record voice cost event");
    }
    return result;
  } catch (err) {
    if (env.voiceFallbackLocal && providerName !== "local" && providerName !== "mock") {
      const reason = String(err);
      log.warn({ providerName, reason }, "paid voice engine failed; falling back to local eSpeak (VOICE_FALLBACK_LOCAL=true)");
      return engines.local.generateVoice(text, voiceProfile);
    }
    // An explicitly selected voice provider must never silently produce a mute video.
    log.error({ err: String(err), providerName }, "voice provider failed");
    throw err;
  }
}
