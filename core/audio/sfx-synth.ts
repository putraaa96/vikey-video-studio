/**
 * SFX sintesis (tanpa aset, tanpa lisensi): whoosh, pop, click, thud, swish.
 * Murni & deterministik — noise memakai PRNG berbenih tetap, jadi byte-per-byte
 * sama di setiap mesin. Mono float32 pada SAMPLE_RATE.
 */
export const SAMPLE_RATE = 44100;
export const SFX_SOUNDS = ["whoosh", "pop", "click", "thud", "swish"] as const;
export type SfxSound = (typeof SFX_SOUNDS)[number];

/** ms sebelum cue gerak bunyi dimulai (whoosh/swish "menuju" gerak; sisanya tepat di momen). */
export const SFX_LEAD_MS: Record<SfxSound, number> = { whoosh: 90, swish: 70, pop: 0, click: 0, thud: 0 };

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

const n = (ms: number) => Math.round((ms / 1000) * SAMPLE_RATE);

function normalize(buf: Float32Array, peak = 0.9): Float32Array {
  let m = 0;
  for (const v of buf) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < buf.length; i++) buf[i] = (buf[i] / m) * peak;
  return buf;
}

/** Lowpass satu-kutub dengan cutoff berubah (Hz) per sampel. */
function sweptLowpass(input: Float32Array, cutoff: (i: number) => number): Float32Array {
  const out = new Float32Array(input.length);
  let y = 0;
  for (let i = 0; i < input.length; i++) {
    const a = 1 - Math.exp((-2 * Math.PI * cutoff(i)) / SAMPLE_RATE);
    y += a * (input[i] - y);
    out[i] = y;
  }
  return out;
}

function highpass(input: Float32Array, fc: number): Float32Array {
  const lp = sweptLowpass(input, () => fc);
  return input.map((v, i) => v - lp[i]);
}

function synthWhoosh(): Float32Array {
  const len = n(340), r = rng(1337);
  const noise = new Float32Array(len).map(() => r() * 2 - 1);
  const swept = sweptLowpass(noise, (i) => 260 * Math.pow(9, i / len)); // 260 → 2300 Hz
  return normalize(swept.map((v, i) => { const t = i / len; return v * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.9)), 1.6) * (1 - t * 0.35); }));
}

function synthSwish(): Float32Array {
  const len = n(230), r = rng(4242);
  const noise = new Float32Array(len).map(() => r() * 2 - 1);
  const hp = highpass(sweptLowpass(noise, (i) => 1800 + 4200 * (i / len)), 900);
  return normalize(hp.map((v, i) => { const t = i / len; return v * Math.pow(Math.sin(Math.PI * t), 1.2); }), 0.8);
}

function synthPop(): Float32Array {
  const len = n(120);
  const out = new Float32Array(len);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const f = 260 + 520 * Math.exp(-t * 55); // turun cepat 780 → 260 Hz
    phase += (2 * Math.PI * f) / SAMPLE_RATE;
    out[i] = Math.sin(phase) * Math.exp(-t * 38) * Math.min(1, t * 900);
  }
  return normalize(out);
}

function synthClick(): Float32Array {
  const len = n(60), r = rng(99);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const tick = Math.sin(2 * Math.PI * 1900 * t) * Math.exp(-t * 140);
    const burst = (r() * 2 - 1) * Math.exp(-t * 900) * 0.7;
    out[i] = tick + burst;
  }
  return normalize(highpass(out, 400), 0.85);
}

function synthThud(): Float32Array {
  const len = n(260), r = rng(7);
  const out = new Float32Array(len);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const f = 48 + 90 * Math.exp(-t * 28);
    phase += (2 * Math.PI * f) / SAMPLE_RATE;
    const body = Math.sin(phase) * Math.exp(-t * 14) * Math.min(1, t * 700);
    const knock = (r() * 2 - 1) * Math.exp(-t * 260) * 0.35;
    out[i] = body + knock;
  }
  return normalize(sweptLowpass(out, () => 900));
}

const cache = new Map<SfxSound, Float32Array>();
export function synthSfx(sound: SfxSound): Float32Array {
  let buf = cache.get(sound);
  if (!buf) {
    buf = { whoosh: synthWhoosh, swish: synthSwish, pop: synthPop, click: synthClick, thud: synthThud }[sound]();
    cache.set(sound, buf);
  }
  return buf;
}

/** PCM16 little-endian WAV stereo (mono diduplikasi) — dipakai ffmpeg sebagai masukan. */
export function encodeWavStereo(left: Float32Array, right: Float32Array = left, sampleRate = SAMPLE_RATE): Buffer {
  const frames = Math.min(left.length, right.length);
  const data = Buffer.alloc(frames * 4);
  for (let i = 0; i < frames; i++) {
    data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(left[i] * 32767))), i * 4);
    data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(right[i] * 32767))), i * 4 + 2);
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0); header.writeUInt32LE(36 + data.length, 4); header.write("WAVE", 8);
  header.write("fmt ", 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(2, 22);
  header.writeUInt32LE(sampleRate, 24); header.writeUInt32LE(sampleRate * 4, 28); header.writeUInt16LE(4, 32); header.writeUInt16LE(16, 34);
  header.write("data", 36); header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}
