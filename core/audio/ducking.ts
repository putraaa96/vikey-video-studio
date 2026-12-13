import type { AudioConfig } from "./config.js";

/**
 * Ducking dari token VO (envelope gain deterministik) — bukan sidechain yang
 * dinilai live. Interval suara = [start,end] tiap kata; celah < mergeGapMs
 * digabung agar musik tidak "memompa" di antara kata.
 */
export type Interval = { startMs: number; endMs: number };

export function voiceIntervals(words: Interval[], mergeGapMs: number): Interval[] {
  const sorted = [...words].filter((w) => w.endMs > w.startMs).sort((a, b) => a.startMs - b.startMs);
  const out: Interval[] = [];
  for (const w of sorted) {
    const last = out[out.length - 1];
    if (last && w.startMs - last.endMs <= mergeGapMs) last.endMs = Math.max(last.endMs, w.endMs);
    else out.push({ startMs: w.startMs, endMs: w.endMs });
  }
  return out;
}

/** Gain linear per milidetik (panjang = totalMs). Naik/turun dihaluskan di domain dB. */
export function duckEnvelope(totalMs: number, intervals: Interval[], duck: AudioConfig["music"]["duck"]): Float32Array {
  const len = Math.max(1, Math.ceil(totalMs));
  const target = new Float32Array(len); // dB target: 0 atau dbWhileVO
  for (const iv of intervals) {
    const a = Math.max(0, Math.floor(iv.startMs)), b = Math.min(len, Math.ceil(iv.endMs));
    for (let i = a; i < b; i++) target[i] = duck.dbWhileVO;
  }
  const down = duck.dbWhileVO === 0 ? 1 : Math.abs(duck.dbWhileVO) / Math.max(1, duck.attackMs); // dB per ms
  const up = duck.dbWhileVO === 0 ? 1 : Math.abs(duck.dbWhileVO) / Math.max(1, duck.releaseMs);
  // Musik sudah turun penuh tepat saat kata pertama mulai: target dimajukan sebesar attack.
  const lead = new Float32Array(len);
  for (let i = 0; i < len; i++) lead[i] = target[Math.min(len - 1, i + duck.attackMs)];
  const out = new Float32Array(len);
  let db = 0;
  for (let i = 0; i < len; i++) {
    const want = lead[i];
    if (want < db) db = Math.max(want, db - down);
    else if (want > db) db = Math.min(want, db + up);
    out[i] = Math.pow(10, db / 20);
  }
  return out;
}
