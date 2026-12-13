/**
 * Drama Marketing — suara + SFX untuk satu episode, dijalankan dari HOST.
 *
 *   npx tsx scripts/drama-voice.ts si-biru
 *
 * Tiap baris: Piper (image vikey-app:local) → potong hening, geser pitch per
 * karakter, loudnorm → amplop kekerasan per frame (untuk mulut) → waktu kata
 * dari Whisper (untuk teks). Hasil: remotion/public/drama/<id>/*.wav dan
 * remotion/src/drama/<id>-voice.ts. Piper dipakai sementara; nanti diganti
 * ElevenLabs dengan format keluaran yang sama.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { SKIT_SFX, synthSkitSfx } from "../core/audio/skit-sfx.js";
import { SAMPLE_RATE, encodeWavStereo, synthSfx } from "../core/audio/sfx-synth.js";

export interface DramaLine {
  id: string;
  who: "biru" | "pengiklan";
  text: string;
}

const IMAGE = process.env.DRAMA_TTS_IMAGE ?? "vikey-app:local";
const FPS = 60;
/** Faktor pitch per karakter (1 = suara asli Piper). */
const PITCH: Record<DramaLine["who"], number> = { biru: 1, pengiklan: 0.84 };

const dockerPath = (p: string) => p.replace(/\//g, "\\");
const run = (args: string[], input?: string) =>
  execFileSync("docker", args, { input, env: { ...process.env, MSYS_NO_PATHCONV: "1" }, stdio: ["pipe", "pipe", "pipe"] }).toString();

function piper(text: string, dir: string, name: string) {
  run(
    [
      "run", "--rm", "-i", "-v", `${dockerPath(dir)}:/out`, "--entrypoint", "/opt/piper/piper", IMAGE,
      "--model", "/opt/piper/id_ID-news_tts-medium.onnx",
      "--length_scale", "0.95", "--noise_scale", "0.8", "--noise_w", "0.9", "--sentence_silence", "0",
      "--output_file", `/out/${name}`,
    ],
    text,
  );
}

function whisper(dir: string, names: string[]): Record<string, { word: string; start: number }[]> {
  const script = names.map((n) => `/opt/whisper/venv/bin/python /opt/whisper/transcribe.py /in/${n} --model-dir /opt/whisper/models && echo`).join(" && ");
  const out = run(["run", "--rm", "-v", `${dockerPath(dir)}:/in`, "--entrypoint", "sh", IMAGE, "-c", script]);
  const rows = out.split(/\r?\n/).filter((l) => l.startsWith("{"));
  return Object.fromEntries(names.map((n, i) => [n, JSON.parse(rows[i] ?? "{}").words ?? []]));
}

function readPcm16(file: string): { rate: number; ch: number; data: Buffer } {
  const buf = readFileSync(file);
  let off = 12;
  let rate = 0, ch = 1, data: Buffer | null = null;
  while (off < buf.length) {
    const id = buf.toString("ascii", off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === "fmt ") { ch = buf.readUInt16LE(off + 10); rate = buf.readUInt32LE(off + 12); }
    if (id === "data") data = buf.subarray(off + 8, off + 8 + size);
    off += 8 + size + (size % 2);
  }
  if (!data) throw new Error(`WAV tanpa data: ${file}`);
  return { rate, ch, data };
}

/** Kekerasan per frame, 0..1, dinormalisasi ke puncak baris itu. */
function envelope(file: string): number[] {
  const { rate, ch, data } = readPcm16(file);
  const per = Math.round(rate / FPS);
  const n = Math.floor(data.length / 2 / ch / per);
  const rms: number[] = [];
  for (let f = 0; f < n; f++) {
    let s = 0;
    for (let i = 0; i < per; i++) {
      const v = data.readInt16LE((f * per + i) * ch * 2) / 32768;
      s += v * v;
    }
    rms.push(Math.sqrt(s / per));
  }
  const peak = Math.max(...rms) || 1;
  return rms.map((v) => +Math.min(1, Math.max(0, (v / peak - 0.06) / 0.7)).toFixed(3));
}

/** Waktu kata: pakai Whisper bila jumlah katanya cocok; kalau tidak, bagi rentang bersuara per suku kata. */
function wordTimes(text: string, env: number[], heard: { start: number }[]) {
  const words = text.split(/\s+/);
  const onset = env.findIndex((v) => v > 0.08) / FPS;
  if (heard.length === words.length) {
    return words.map((word, i) => ({ word, start: +Math.max(heard[i].start, i === 0 ? onset : 0).toFixed(3) }));
  }
  const end = (env.length - [...env].reverse().findIndex((v) => v > 0.08)) / FPS;
  const syl = (w: string) => Math.max(1, (w.toLowerCase().match(/[aiueo]+/g) ?? []).length);
  const total = words.reduce((t, w) => t + syl(w), 0);
  let acc = 0;
  return words.map((word) => {
    const start = +(onset + ((end - onset) * acc) / total).toFixed(3);
    acc += syl(word);
    return { word, start };
  });
}

/** Alarm dua nada untuk "akun dinonaktifkan". */
function synthAlarm(): Float32Array {
  const len = Math.round(1.1 * SAMPLE_RATE);
  const out = new Float32Array(len);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const f = Math.floor(t / 0.22) % 2 === 0 ? 880 : 660;
    phase += (2 * Math.PI * f) / SAMPLE_RATE;
    const tone = Math.sin(phase) * 0.6 + Math.sin(phase * 3) * 0.15;
    const env = Math.min(1, t / 0.01) * Math.min(1, (1.1 - t) / 0.15);
    out[i] = tone * env * 0.6;
  }
  return out;
}

async function main() {
  const id = process.argv[2] ?? "si-biru";
  const root = resolve(import.meta.dirname, "..");
  const mod = await import(pathToFileURL(join(root, "remotion/src/drama", `${id}-script.ts`)).href);
  const lines: DramaLine[] = mod.LINES;
  const dir = join(root, "remotion/public/drama", id);
  mkdirSync(dir, { recursive: true });

  for (const line of lines) {
    const raw = `${line.id}-raw.wav`;
    piper(line.text, dir, raw);
    const p = PITCH[line.who];
    const pitch = p === 1 ? "" : `asetrate=22050*${p},aresample=22050,atempo=${(1 / p).toFixed(4)},`;
    execFileSync("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-y", "-i", join(dir, raw),
      "-af", `${pitch}silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,loudnorm=I=-16:TP=-1.5`,
      "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le", join(dir, `${line.id}.wav`),
    ]);
    rmSync(join(dir, raw));
    console.log(`suara ${line.id}: ${line.text}`);
  }

  const heard = whisper(dir, lines.map((l) => `${l.id}.wav`));
  const voice = lines.map((line) => {
    const env = envelope(join(dir, `${line.id}.wav`));
    return {
      id: line.id,
      src: `drama/${id}/${line.id}.wav`,
      frames: env.length,
      words: wordTimes(line.text, env, heard[`${line.id}.wav`] ?? []),
      envelope: env,
    };
  });

  const sfxDir = join(root, "remotion/public/drama/sfx");
  mkdirSync(sfxDir, { recursive: true });
  for (const sound of SKIT_SFX) writeFileSync(join(sfxDir, `${sound}.wav`), encodeWavStereo(synthSkitSfx(sound)));
  writeFileSync(join(sfxDir, "pop.wav"), encodeWavStereo(synthSfx("pop")));
  writeFileSync(join(sfxDir, "alarm.wav"), encodeWavStereo(synthAlarm()));

  const camel = id.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
  const outTs = join(root, "remotion/src/drama", `${id}-voice.ts`);
  writeFileSync(
    outTs,
    `// Dibuat otomatis oleh scripts/drama-voice.ts — jangan diedit tangan.\n` +
      `export const ${camel}Voice = ${JSON.stringify(voice)} as const;\n`,
  );
  const total = voice.reduce((s, v) => s + v.frames / FPS, 0);
  console.log(`→ ${outTs} (${voice.length} baris, ${total.toFixed(1)} dtk suara)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
