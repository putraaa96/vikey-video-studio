/**
 * SFX komedi untuk Skit Studio — sintesis murni & deterministik seperti
 * sfx-synth.ts (tanpa aset, tanpa lisensi). Menambah bunyi yang khas skit:
 * notifikasi chat, kaching uang, trombon sedih, dengkur. Bunyi gerak umum
 * (whoosh, click, thud) dipakai ulang dari sfx-synth.
 */
import { SAMPLE_RATE, synthSfx } from "./sfx-synth.js";

export const SKIT_SFX = ["ding", "kaching", "trombone", "snore", "whoosh", "click", "thud"] as const;
export type SkitSfx = (typeof SKIT_SFX)[number];

const n = (s: number) => Math.round(s * SAMPLE_RATE);

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalize(buf: Float32Array, peak = 0.9): Float32Array {
  let m = 0;
  for (const v of buf) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < buf.length; i++) buf[i] = (buf[i] / m) * peak;
  return buf;
}

function lowpass(input: Float32Array, fc: (i: number) => number): Float32Array {
  const out = new Float32Array(input.length);
  let y = 0;
  for (let i = 0; i < input.length; i++) {
    y += (1 - Math.exp((-2 * Math.PI * fc(i)) / SAMPLE_RATE)) * (input[i] - y);
    out[i] = y;
  }
  return out;
}

/** Notifikasi chat: dua nada naik (generik, bukan bunyi merek mana pun). */
function synthDing(): Float32Array {
  const out = new Float32Array(n(0.55));
  const notes = [
    { f: 1318.5, at: 0, dur: 0.22 },
    { f: 1760, at: 0.12, dur: 0.43 },
  ];
  for (const { f, at, dur } of notes) {
    const s = n(at);
    for (let i = 0; i < n(dur) && s + i < out.length; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.min(1, t * 400) * Math.exp(-t * 9);
      out[s + i] += (Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(2 * Math.PI * 2 * f * t)) * env;
    }
  }
  return normalize(out, 0.8);
}

/** Kaching: klik laci + nada logam inharmonis yang berdenting. */
function synthKaching(): Float32Array {
  const out = new Float32Array(n(0.7));
  const click = synthSfx("click");
  for (let i = 0; i < click.length; i++) out[i] += click[i] * 0.6;
  const partials = [2349, 3136, 4186, 5274];
  const start = n(0.06);
  for (let i = 0; start + i < out.length; i++) {
    const t = i / SAMPLE_RATE;
    const env = Math.min(1, t * 800) * Math.exp(-t * 6);
    let v = 0;
    partials.forEach((f, k) => (v += Math.sin(2 * Math.PI * f * t + k) / (k + 1)));
    out[start + i] += v * env * 0.8;
  }
  return normalize(out, 0.75);
}

/** Trombon sedih "wah wah wah waaah": empat nada turun, nada akhir bergetar. */
function synthTrombone(): Float32Array {
  const notes = [
    { f: 233.1, dur: 0.34 },
    { f: 220.0, dur: 0.34 },
    { f: 207.7, dur: 0.34 },
    { f: 196.0, dur: 1.0, vibrato: true },
  ];
  const out = new Float32Array(n(notes.reduce((s, x) => s + x.dur, 0)));
  let s = 0;
  for (const note of notes) {
    const len = n(note.dur);
    let phase = 0;
    for (let i = 0; i < len; i++) {
      const t = i / SAMPLE_RATE;
      const vib = note.vibrato ? 1 + 0.03 * Math.sin(2 * Math.PI * 5.5 * t) * Math.min(1, t * 3) : 1;
      // "wah": nada sedikit turun di ujung tiap not
      const bend = 1 - 0.04 * Math.pow(t / note.dur, 2);
      phase += (2 * Math.PI * note.f * vib * bend) / SAMPLE_RATE;
      let v = 0;
      for (let k = 1; k <= 7; k++) v += Math.sin(k * phase) / k;
      const env = Math.min(1, t * 30) * Math.min(1, (note.dur - t) * 14);
      out[s + i] = v * env;
    }
    s += len;
  }
  return normalize(lowpass(out, () => 1400), 0.7);
}

/** Dengkur: tarikan napas bergetar (noise rendah termodulasi) + hembusan siul halus. */
function synthSnore(): Float32Array {
  const out = new Float32Array(n(2.3));
  const r = rng(2024);
  const inhale = n(1.1);
  const noise = new Float32Array(inhale).map(() => r() * 2 - 1);
  const rumble = lowpass(noise, () => 520);
  for (let i = 0; i < inhale; i++) {
    const t = i / SAMPLE_RATE;
    const env = Math.sin(Math.PI * (i / inhale));
    const rattle = 0.55 + 0.45 * Math.sin(2 * Math.PI * 28 * t);
    out[i] = rumble[i] * env * rattle * 3;
  }
  const s = n(1.35);
  const exhale = n(0.85);
  for (let i = 0; i < exhale && s + i < out.length; i++) {
    const t = i / SAMPLE_RATE;
    const env = Math.sin(Math.PI * (i / exhale)) * 0.35;
    out[s + i] += Math.sin(2 * Math.PI * (880 - 220 * (i / exhale)) * t) * env;
  }
  return normalize(out, 0.7);
}

export function synthSkitSfx(sound: SkitSfx): Float32Array {
  switch (sound) {
    case "ding":
      return synthDing();
    case "kaching":
      return synthKaching();
    case "trombone":
      return synthTrombone();
    case "snore":
      return synthSnore();
    default:
      return synthSfx(sound);
  }
}
