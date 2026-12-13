import { computeWordTimings, WordTiming } from "./word-timings.js";
import { env } from "../../core/env.js";
import { childLogger } from "../../core/logger/index.js";
import { mapAsrToScript, transcribeWords } from "./whisper-align.js";
import { normalizeForSpeech } from "../voice-engine/normalize.js";

const log = childLogger("aligner");

/**
 * Fase 0 — penjadwal kata dari AUDIO NYATA (audio = master clock).
 *
 * Dua aligner:
 *  - "heuristic-trimmed" (default, tanpa dependensi baru): computeWordTimings
 *    dijalankan pada durasi WAV ter-trim (BUKAN durasi scene + tail gap lama),
 *    jeda tanda baca tetap ditangani computeWordTimings.
 *  - "whisper" (env WORD_ALIGNER=whisper): faster-whisper (word_timestamps,
 *    language=id, naskah scene sebagai initial prompt) per scene; kata ASR
 *    dipetakan ke kata naskah dengan DP (tahan salah-dengar). Cakupan di bawah
 *    WHISPER_MIN_COVERAGE, atau runtime/model tidak ada -> fallback otomatis ke
 *    heuristic-trimmed + log; alignmentSource hanya "whisper" bila benar-benar lolos.
 *
 * Kontrak yang dijamin: kata pertama tidak mulai sebelum voiceStartMs dan
 * kata terakhir tidak melewati voiceEndMs (dua-duanya scene-relatif).
 */

export type WordAlignerName = "heuristic-trimmed" | "whisper";

export interface AlignInput {
  /** Naskah asli scene (subtitle memakai teks asli, bukan teks ASR). */
  text: string;
  /** Durasi WAV ter-trim (ms) dari ffprobe; null = WAV tidak terproba. */
  voiceDurMs: number | null;
  /** Durasi scene (ms) = durasi suara + tail gap; clamp atas. */
  sceneDurMs: number;
  /** Path WAV (hanya dipakai aligner whisper). */
  voicePath?: string;
}

export interface AlignResult {
  wordTimings: WordTiming[];
  /** Scene-relatif: suara mulai di sini (WAV ter-trim -> ~0). */
  voiceStartMs: number;
  /** Scene-relatif: suara berakhir di sini (sebelum tail gap). */
  voiceEndMs: number;
  /** Aligner yang benar-benar dipakai (setelah fallback). */
  aligner: WordAlignerName;
  /** True bila whisper diminta tapi jatuh ke heuristic (untuk QA/log). */
  fellBack: boolean;
  alignmentSource: "whisper" | "heuristic";
}

/** Heuristic pada rentang SUARA: [0, min(voiceDur, sceneDur)]. */
export function heuristicTrimmedAlign(input: AlignInput): AlignResult {
  const spanMs = Math.max(
    0,
    Math.min(input.voiceDurMs ?? input.sceneDurMs, input.sceneDurMs),
  );
  return {
    wordTimings: computeWordTimings(input.text, spanMs),
    voiceStartMs: 0,
    voiceEndMs: spanMs,
    aligner: "heuristic-trimmed",
    fellBack: false,
    alignmentSource: "heuristic",
  };
}

/**
 * Cocokkan kata naskah ke kata ASR terhadap bentuk UCAPAN (angka → kata, "AI" → "ei ai", "Ads" → "ed"),
 * bukan teks tulisan: ASR mendengar apa yang diucapkan. Satu kata naskah bisa menjadi beberapa token
 * ucapan; waktunya digabung kembali (awal token pertama .. akhir token terakhir) agar caption tetap
 * per kata naskah.
 */
export function mapScriptToSpokenAsr(scriptWords: string[], asr: Array<{ word: string; startMs: number; endMs: number }>): { words: Array<{ word: string; startMs: number; endMs: number; matched: boolean }>; coverage: number } {
  // "Rp50 ribu" diucapkan "lima puluh ribu rupiah": dua kata naskah diperluas BERSAMA (bila
  // diperluas sendiri-sendiri urutan "rupiah" meleset dan highlight karaoke bergeser).
  const CURRENCY = /^rp\.?\s?\d/i;
  const CURRENCY_UNIT = /^(ribu|rb|juta|jt|miliar|milyar|triliun)[.,!?;:]*$/i;
  const spokenByWord = new Map<number, string[]>();
  for (let i = 0; i < scriptWords.length; i++) {
    const next = scriptWords[i + 1];
    if (CURRENCY.test(scriptWords[i]) && next && CURRENCY_UNIT.test(next)) {
      const tokens = normalizeForSpeech(`${scriptWords[i]} ${next}`).split(/\s+/).filter(Boolean);
      if (tokens.length >= 3) {
        spokenByWord.set(i, tokens.slice(0, -2));
        spokenByWord.set(i + 1, tokens.slice(-2));
        i++;
      }
    }
  }
  const expanded = scriptWords.flatMap((w, idx) => {
    const spoken = spokenByWord.get(idx) ?? normalizeForSpeech(w).split(/\s+/).filter(Boolean);
    return (spoken.length ? spoken : [w]).map((t) => ({ t, idx }));
  });
  // Whisper sering menulis ISTILAH sebagaimana tertulis di prompt ("AI", "Ads") walau yang diucapkan "ei ai"/"ed":
  // bentuk-ucapan-kan juga kata ASR (waktu dibagi rata) supaya kedua tulisan cocok.
  const asrSpoken = asr.flatMap((w, i) => {
    const parts = normalizeForSpeech(w.word).split(/\s+/).filter(Boolean);
    if (parts.length <= 1) return [{ ...w, word: parts[0] ?? w.word }];
    // Whisper sudah menuliskan bentuk ucapan ("ei" "ai") sebagai kata terpisah: jangan diperluas lagi.
    const prev = i > 0 ? normalizeForSpeech(asr[i - 1].word).split(/\s+/).filter(Boolean) : [];
    const already = parts.length >= 2 && prev.length >= parts.length - 1 && parts.slice(0, -1).every((t, k) => prev[prev.length - (parts.length - 1) + k]?.toLowerCase() === t.toLowerCase()) && parts[parts.length - 1].toLowerCase() === w.word.toLowerCase();
    if (already) return [{ ...w, word: parts[parts.length - 1] }];
    const step = (w.endMs - w.startMs) / parts.length;
    return parts.map((t, i) => ({ word: t, startMs: Math.round(w.startMs + i * step), endMs: Math.round(w.startMs + (i + 1) * step) }));
  });
  const mappedTokens = mapAsrToScript(expanded.map((e) => e.t), asrSpoken);
  const words = scriptWords.map((w, idx) => {
    const parts = mappedTokens.words.filter((_, k) => expanded[k].idx === idx);
    return { word: w, startMs: parts[0].startMs, endMs: Math.max(parts[0].startMs + 1, parts[parts.length - 1].endMs), matched: parts.some((p) => p.matched) };
  });
  return { words, coverage: mappedTokens.coverage };
}

/** >=3 kata (naskah, hasil pemetaan) terakhir berdurasi <=5 ms dan bertumpuk di satu titik = tanda audio terpotong. */
export function tailCollapsed(asr: Array<{ startMs: number; endMs: number }>): boolean {
  if (asr.length < 4) return false;
  const tail = asr.slice(-3);
  return tail.every((w) => w.endMs - w.startMs <= 5) && tail[0].startMs === tail[2].startMs;
}

/** Aligner whisper; null = tidak tersedia (pemanggil melakukan fallback). */
export async function whisperAlign(input: AlignInput): Promise<AlignResult | null> {
  if (!input.voicePath) return null;
  const scriptWords = (input.text ?? "").trim().split(/\s+/).filter(Boolean);
  if (scriptWords.length === 0) return null;
  const asr = await transcribeWords(input.voicePath, input.text);
  if (!asr) return null;
  const { words, coverage } = mapScriptToSpokenAsr(scriptWords, asr);
  // Audio TERPOTONG: kata NASKAH terakhir menumpuk di ujung berkas (durasi ~0 ms) karena ucapan
  // berhenti di tengah kalimat. Diperiksa SETELAH pemetaan: kata halusinasi ASR di luar naskah
  // (mis. "...tidak di dalam" setelah ucapan selesai) menumpuk juga tetapi bukan tanda audio terpotong.
  if (tailCollapsed(words)) {
    log.warn({ voicePath: input.voicePath, asrWords: asr.length, scriptWords: scriptWords.length }, "kata naskah terakhir menumpuk di ujung audio (audio tampak terpotong); fallback heuristic");
    return null;
  }
  // Whisper hanya diakui bila cukup banyak kata naskah terpetakan langsung;
  // di bawah ambang -> null (fallback heuristic, alignmentSource="heuristic").
  if (coverage < env.whisperMinCoverage) {
    log.warn({ coverage: Number(coverage.toFixed(2)), min: env.whisperMinCoverage, asrWords: asr.length, scriptWords: scriptWords.length }, "cakupan whisper terlalu rendah; fallback heuristic");
    return null;
  }
  const sceneDurMs = input.sceneDurMs;
  const mapped = words
    .filter((w) => w.startMs < sceneDurMs)
    .map((w) => ({ word: w.word, startMs: w.startMs, endMs: Math.min(w.endMs, sceneDurMs) }));
  if (mapped.length === 0) return null;
  return {
    wordTimings: mapped,
    voiceStartMs: Math.max(0, mapped[0].startMs),
    voiceEndMs: Math.min(sceneDurMs, mapped[mapped.length - 1].endMs),
    aligner: "whisper",
    fellBack: false,
    alignmentSource: "whisper",
  };
}

/**
 * Entry point timeline: pilih aligner dari env, fallback otomatis + log bila
 * whisper diminta tapi tidak tersedia. Selalu mengembalikan hasil yang valid.
 */
export async function alignSceneWords(input: AlignInput): Promise<AlignResult> {
  const wanted = env.wordAligner === "whisper" ? "whisper" : "heuristic-trimmed";
  if (wanted === "whisper") {
    const res = await whisperAlign(input);
    if (res) return res;
    log.warn({ voicePath: input.voicePath }, "WORD_ALIGNER=whisper tidak tersedia; fallback ke heuristic-trimmed");
    const fb = heuristicTrimmedAlign(input);
    return { ...fb, fellBack: true };
  }
  return heuristicTrimmedAlign(input);
}
