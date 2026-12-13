import { execFile } from "node:child_process";
import { access } from "node:fs/promises";
import { promisify } from "node:util";
import { env } from "../../core/env.js";
import { childLogger } from "../../core/logger/index.js";
import { WhisperServer } from "./whisper-server.js";

const execFileAsync = promisify(execFile);
const log = childLogger("whisper-align");

export interface AsrWord {
  word: string;
  startMs: number;
  endMs: number;
  prob: number;
}

/**
 * Jalankan faster-whisper (python venv di image) pada satu WAV.
 * null = tidak tersedia / gagal (pemanggil jatuh ke heuristic). Tidak melempar.
 * `prompt` = naskah scene: membantu nama/istilah (mis. "Bongkar Video Bot");
 * hasil tetap DIPETAKAN ke naskah asli, bukan dipakai sebagai teks.
 */
let server: WhisperServer | null = null;
/** Server persisten (model dimuat sekali). Untuk tes: set ke instance berbeda / null. */
export function setWhisperServer(s: WhisperServer | null): void { server = s; }
function getServer(): WhisperServer | null {
  if (!env.whisperPersistent) return null;
  if (!server) {
    server = new WhisperServer({
      command: env.whisperPython,
      args: [env.whisperScript, "--model", env.whisperModel, "--lang", "id", "--model-dir", env.whisperModelDir],
      idleMs: env.whisperIdleS * 1000,
    });
    process.once("exit", () => server?.shutdown());
  }
  return server;
}

type RawWords = { words?: Array<{ word: string; start: number; end: number; prob?: number }> };
function toWords(parsed: RawWords): AsrWord[] | null {
  const words = (parsed.words ?? [])
    .filter((w) => w.word && Number.isFinite(w.start) && Number.isFinite(w.end))
    .map((w) => ({ word: w.word, startMs: Math.round(w.start * 1000), endMs: Math.max(Math.round(w.start * 1000) + 1, Math.round(w.end * 1000)), prob: w.prob ?? 1 }));
  return words.length ? words : null;
}

export async function transcribeWords(wavPath: string, prompt: string): Promise<AsrWord[] | null> {
  try {
    await access(env.whisperScript);
  } catch {
    log.info({ script: env.whisperScript }, "skrip whisper tidak ada (image tanpa whisper?)");
    return null;
  }
  // 1) server persisten (tanpa memuat model per scene); 2) gagal → sekali-jalan; 3) gagal → null
  const srv = getServer();
  if (srv) {
    try {
      return toWords((await srv.request({ wav: wavPath, prompt, lang: "id" }, env.whisperTimeoutS * 1000)) as RawWords);
    } catch (err) {
      log.warn({ err: String(err).slice(0, 200) }, "whisper server gagal; mencoba mode sekali-jalan");
    }
  }
  try {
    const { stdout } = await execFileAsync(
      env.whisperPython,
      [env.whisperScript, wavPath, "--model", env.whisperModel, "--lang", "id", "--model-dir", env.whisperModelDir, "--prompt", prompt],
      { timeout: env.whisperTimeoutS * 1000, maxBuffer: 8 * 1024 * 1024 },
    );
    const parsed = JSON.parse(stdout) as { words?: Array<{ word: string; start: number; end: number; prob?: number }> };
    const words = (parsed.words ?? [])
      .filter((w) => w.word && Number.isFinite(w.start) && Number.isFinite(w.end))
      .map((w) => ({ word: w.word, startMs: Math.round(w.start * 1000), endMs: Math.max(Math.round(w.start * 1000) + 1, Math.round(w.end * 1000)), prob: w.prob ?? 1 }));
    return words.length ? words : null;
  } catch (err) {
    log.warn({ err: String(err).slice(0, 300) }, "faster-whisper gagal; fallback heuristic");
    return null;
  }
}

/* ───────────── pemetaan ASR → naskah (DP, tahan salah-dengar) ───────────── */

const normWord = (t: string): string => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Kemiripan 0..1 berbasis Levenshtein ternormalisasi. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return 1 - prev[n] / Math.max(m, n);
}

export interface MappedWord {
  word: string;
  startMs: number;
  endMs: number;
  /** true = waktu dari ASR; false = interpolasi di antara tetangga */
  matched: boolean;
}

export interface MapResult {
  words: MappedWord[];
  /** fraksi kata naskah yang terpetakan langsung ke kata ASR */
  coverage: number;
}

const MATCH_MIN_SIM = 0.6;

/**
 * Needleman–Wunsch antara kata naskah dan kata ASR. Kata naskah tak terpetakan
 * (angka, singkatan, salah dengar) diinterpolasi di antara tetangga bertanda.
 */
export function mapAsrToScript(scriptWords: string[], asr: Array<{ word: string; startMs: number; endMs: number }>): MapResult {
  const S = scriptWords.map(normWord);
  const A = asr.map((w) => normWord(w.word));
  const n = S.length, m = A.length;
  const GAP = 1;
  // skor: lebih kecil lebih baik
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  const back: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = 1; i <= n; i++) { dp[i][0] = i * GAP; back[i][0] = 1; }
  for (let j = 1; j <= m; j++) { dp[0][j] = j * GAP; back[0][j] = 2; }
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const sim = S[i - 1] && A[j - 1] ? similarity(S[i - 1], A[j - 1]) : 0;
      const sub = dp[i - 1][j - 1] + (sim >= MATCH_MIN_SIM ? 1 - sim : 1.6);
      const del = dp[i - 1][j] + GAP; // kata naskah tanpa pasangan ASR
      const ins = dp[i][j - 1] + GAP; // kata ASR berlebih
      if (sub <= del && sub <= ins) { dp[i][j] = sub; back[i][j] = 0; }
      else if (del <= ins) { dp[i][j] = del; back[i][j] = 1; }
      else { dp[i][j] = ins; back[i][j] = 2; }
    }
  }
  const pair: Array<number | null> = new Array(n).fill(null);
  let i = n, j = m;
  while (i > 0 || j > 0) {
    const b = i === 0 ? 2 : j === 0 ? 1 : back[i][j];
    if (b === 0) {
      const sim = S[i - 1] && A[j - 1] ? similarity(S[i - 1], A[j - 1]) : 0;
      if (sim >= MATCH_MIN_SIM) pair[i - 1] = j - 1;
      i--; j--;
    } else if (b === 1) { i--; } else { j--; }
  }

  const out: MappedWord[] = scriptWords.map((w, idx) => {
    const k = pair[idx];
    return k == null ? { word: w, startMs: -1, endMs: -1, matched: false } : { word: w, startMs: asr[k].startMs, endMs: asr[k].endMs, matched: true };
  });
  // interpolasi untuk yang tak terpetakan
  const firstMatched = out.findIndex((w) => w.matched);
  if (firstMatched === -1) return { words: out.map((w) => ({ ...w, startMs: 0, endMs: 1 })), coverage: 0 };
  let idx = 0;
  while (idx < out.length) {
    if (out[idx].matched) { idx++; continue; }
    let end = idx;
    while (end < out.length && !out[end].matched) end++;
    const prev = idx > 0 ? out[idx - 1].endMs : Math.max(0, out[end]?.startMs - 250 * (end - idx));
    const next = end < out.length ? out[end].startMs : prev + 250 * (end - idx);
    const span = Math.max(end - idx, 1);
    const step = Math.max(1, Math.floor((next - prev) / span));
    for (let t = idx; t < end; t++) {
      const s = prev + (t - idx) * step;
      out[t] = { ...out[t], startMs: s, endMs: Math.max(s + 1, Math.min(next, s + step)) };
    }
    idx = end;
  }
  const matched = out.filter((w) => w.matched).length;
  return { words: out, coverage: out.length ? matched / out.length : 0 };
}
