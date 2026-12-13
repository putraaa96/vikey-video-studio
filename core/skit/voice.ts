import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { SkitBeat, SkitVoiceClip } from "../../remotion/src/skit/types.js";

const execFileAsync = promisify(execFile);

/**
 * Suara dua tokoh skit: per baris Edge TTS → pangkas hening → envelope mulut
 * per frame. Dipakai worker (Edge CLI langsung di container) dan
 * scripts/skit-voice.ts (lewat `docker exec` dari host).
 */

export const SKIT_VOICES = {
  /** Pak Bos: Ardi sedikit cepat. */
  bos: { voice: "id-ID-ArdiNeural", rate: "+8%", pitch: "+0Hz" },
  /** Panda: Ardi lambat + nada rendah (varian "A" pilihan pemilik). */
  panda: { voice: "id-ID-ArdiNeural", rate: "-15%", pitch: "-25Hz" },
} as const;

export type SkitVoiceSpec = (typeof SKIT_VOICES)[keyof typeof SKIT_VOICES];
/** Sintesis satu kalimat ke file mp3 `out`. */
export type SkitTts = (spec: SkitVoiceSpec, text: string, out: string) => Promise<void>;

const FPS = 30;
/** Ikut masuk hash cache: ubah bila aturan pemangkasan berubah. */
const TRIM_VERSION = "trim-v1";

/** Edge CLI di image (venv whisper); dapat ditimpa SKIT_EDGE_TTS_CLI. */
export const edgeCliTts: SkitTts = async (spec, text, out) => {
  const cli = process.env.SKIT_EDGE_TTS_CLI ?? "/opt/whisper/venv/bin/edge-tts";
  await execFileAsync(cli, ["--voice", spec.voice, `--rate=${spec.rate}`, `--pitch=${spec.pitch}`, "--text", text, "--write-media", out], { timeout: 60_000 });
};

/**
 * Teks untuk TTS (caption tetap memakai teks asli). Koma sebelum sapaan
 * ("Siap, Pak") membuat Edge berhenti terlalu lama sehingga "Pak" terdengar
 * terpisah; elipsis pembuka diganti `speechDelay` di beat, bukan jeda TTS.
 */
export function ttsText(text: string): string {
  return text
    .replace(/,\s*(Pak|Bu|Bos|Mas|Mbak)\b/g, " $1")
    .replace(/^\s*(\.\.\.|…)\s*/, "")
    .trim();
}

/**
 * Edge TTS menyisakan ±0,25 dtk hening di awal dan ±1 dtk di akhir tiap klip;
 * dalam dialog cepat itu membuat tempo lambat dan punchline kehilangan ritme.
 * Pangkas kedua ujung (sisakan sedikit napas), lalu encode ulang.
 */
async function trimSilence(input: string, output: string): Promise<void> {
  const cut = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05";
  const af = `${cut},areverse,${cut},areverse,apad=pad_dur=0.08`;
  await execFileAsync("ffmpeg", ["-v", "error", "-y", "-i", input, "-af", af, "-codec:a", "libmp3lame", "-q:a", "3", output], { timeout: 60_000 });
}

async function probeSeconds(file: string): Promise<number> {
  const { stdout } = await execFileAsync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file]);
  return Number(stdout.trim());
}

/** "1"/"0" per frame: mulut terbuka bila RMS frame > 30% puncak RMS klip. */
async function mouthEnvelope(file: string): Promise<string> {
  const rate = 16000;
  const { stdout } = await execFileAsync("ffmpeg", ["-v", "error", "-i", file, "-ac", "1", "-ar", String(rate), "-f", "s16le", "-"], {
    encoding: "buffer",
    maxBuffer: 64 * 1024 * 1024,
  });
  const pcm = stdout as Buffer;
  const samples = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.length / 2));
  const win = Math.round(rate / FPS);
  const rms: number[] = [];
  for (let i = 0; i < samples.length; i += win) {
    let sum = 0;
    const end = Math.min(samples.length, i + win);
    for (let j = i; j < end; j++) sum += samples[j] * samples[j];
    rms.push(Math.sqrt(sum / Math.max(1, end - i)));
  }
  const peak = Math.max(1, ...rms);
  return rms.map((v) => (v > peak * 0.3 ? "1" : "0")).join("");
}

const exists = (p: string) => stat(p).then((s) => s.isFile(), () => false);

/**
 * Suara semua beat ke `dir` (cache per baris: nama file memuat hash suara +
 * teks + aturan pangkas). `src` klip = `${srcPrefix}/<file>` (path
 * staticFile di Remotion). File lama di `dir` yang tidak terpakai dibuang.
 */
export async function synthSkitVoice(
  beats: SkitBeat[],
  opts: { dir: string; srcPrefix: string; tts?: SkitTts; onLine?: (msg: string) => void },
): Promise<(SkitVoiceClip | null)[]> {
  const tts = opts.tts ?? edgeCliTts;
  await mkdir(opts.dir, { recursive: true });
  const voice: (SkitVoiceClip | null)[] = [];
  for (const [i, beat] of beats.entries()) {
    if (!beat.text || (beat.shot !== "bos" && beat.shot !== "panda")) {
      voice.push(null);
      continue;
    }
    const spec = SKIT_VOICES[beat.shot];
    const spoken = ttsText(beat.text);
    const hash = createHash("sha1").update(JSON.stringify([spec, spoken, TRIM_VERSION])).digest("hex").slice(0, 8);
    const name = `${String(i).padStart(2, "0")}-${hash}.mp3`;
    const file = path.join(opts.dir, name);
    if (!(await exists(file))) {
      const raw = `${file}.raw.mp3`;
      await tts(spec, spoken, raw);
      const tmp = `${file}.tmp.mp3`;
      await trimSilence(raw, tmp);
      await rename(tmp, file);
      await rm(raw, { force: true });
      opts.onLine?.(`tts  ${name}  ${beat.shot}: ${beat.text}`);
    } else {
      opts.onLine?.(`cache ${name}`);
    }
    voice.push({ src: `${opts.srcPrefix}/${name}`, seconds: await probeSeconds(file), mouth: await mouthEnvelope(file) });
  }
  const used = new Set(voice.filter((c): c is SkitVoiceClip => c !== null).map((c) => c.src.split("/").pop()));
  for (const f of await readdir(opts.dir)) if (!used.has(f)) await rm(path.join(opts.dir, f), { force: true });
  return voice;
}
