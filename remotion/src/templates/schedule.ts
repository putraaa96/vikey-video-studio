import { cueStart } from "../../../video/timeline/cues";
import type { WordTiming } from "../timeline-types";

// ---------------------------------------------------------------------------
// PROMPT-v2 Fase 3 — penjadwalan berbasis CUE (audio = master clock, §4.1):
// item kartu/checklist/point TIDAK terlihat sebelum frasa pemicunya
// diucapkan, terlihat tepat sesudahnya. Murni (tanpa React/remotion) supaya
// bisa diverifikasi dari backend test. Pemantik memakai `cueStart` yang SAMA
// dengan jalur ASS (satu sumber algoritma). Cue tidak ketemu -> fallback
// proporsional pada RENTANG SUARA + penanda `cueMissing` (tidak diam-diam).
// ---------------------------------------------------------------------------

export interface VoiceSpan {
  startMs: number;
  endMs: number;
}

/** Rentang suara scene-relatif; tanpa timings -> seluruh durasi scene. */
export function voiceSpan(wordTimings: WordTiming[] | undefined, totalMs: number): VoiceSpan {
  const w = wordTimings ?? [];
  if (w.length === 0) return { startMs: 0, endMs: Math.max(1, totalMs) };
  return { startMs: w[0].startMs, endMs: w[w.length - 1].endMs };
}

export interface RevealTime {
  startMs: number;
  cueMissing: boolean;
}

/**
 * Waktu reveal per item:
 *  - item ber-cue  -> cueStart (ms scene-relatif), clamped agar monotonik;
 *  - item tanpa cue -> pecahan proporsional (i+1)/(n+1) pada rentang suara.
 */
export function revealTimes(
  cues: Array<string | undefined>,
  wordTimings: WordTiming[] | undefined,
  totalMs: number,
): RevealTime[] {
  const span = voiceSpan(wordTimings, totalMs);
  const voiceDur = Math.max(1, span.endMs - span.startMs);
  const n = Math.max(1, cues.length);

  const out: RevealTime[] = [];
  let prev = span.startMs;
  cues.forEach((cue, i) => {
    let startMs: number;
    let cueMissing = false;
    if (cue && cue.trim()) {
      const found = cueStart(wordTimings ?? [], cue);
      if (found !== null) {
        startMs = Math.max(prev, Math.min(found, span.endMs));
      } else {
        cueMissing = true;
        startMs = Math.round(span.startMs + (voiceDur * (i + 1)) / (n + 1));
      }
    } else {
      startMs = Math.round(span.startMs + (voiceDur * (i + 1)) / (n + 1));
    }
    startMs = Math.max(prev, startMs);
    out.push({ startMs, cueMissing });
    prev = startMs;
  });
  return out;
}

/** ms -> frame (untuk pemakaian di template). */
export function msToFrame(ms: number, fps: number): number {
  return Math.round((ms * fps) / 1000);
}
