/**
 * Edukasi — suara narasi satu video, dijalankan dari HOST.
 *
 *   npx tsx scripts/edu-voice.ts keran
 *
 * Tiap baris: Edge TTS di container agent-worker → potong hening, loudnorm →
 * waktu kata dari Whisper (untuk teks yang menyala per kata). Hasil:
 * remotion/public/edu/<id>/*.wav dan remotion/src/edu/<id>-voice.ts.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const CONTAINER = process.env.SKIT_TTS_CONTAINER ?? "vikey-video-studio-v1-full-agent-worker-1";
const EDGE = "/opt/whisper/venv/bin/edge-tts";
const VOICE = process.env.EDU_VOICE ?? "id-ID-ArdiNeural";
const RATE = process.env.EDU_RATE ?? "+6%";
const FPS = 30;

const docker = (args: string[]) => execFileSync("docker", args, { env: { ...process.env, MSYS_NO_PATHCONV: "1" }, stdio: ["pipe", "pipe", "pipe"] }).toString();

/** Cadangan saat Docker mati: Edge TTS lokal (EDU_EDGE_BIN); waktu kata lalu dibagi per suku kata (tanpa Whisper). */
const LOCAL_EDGE = process.env.EDU_EDGE_BIN;

function tts(text: string, out: string) {
  if (LOCAL_EDGE) {
    execFileSync(LOCAL_EDGE, ["--voice", VOICE, `--rate=${RATE}`, "--text", text, "--write-media", out]);
    return;
  }
  const remote = `/tmp/edu-voice/${out.replace(/^.*[\\/]/, "")}`;
  docker(["exec", CONTAINER, "mkdir", "-p", "/tmp/edu-voice"]);
  docker(["exec", CONTAINER, EDGE, "--voice", VOICE, `--rate=${RATE}`, "--text", text, "--write-media", remote]);
  docker(["cp", `${CONTAINER}:${remote}`, out]);
  docker(["exec", CONTAINER, "rm", "-f", remote]);
}

function whisper(files: string[]): Record<string, { word: string; start: number }[]> {
  if (LOCAL_EDGE) return {};
  docker(["exec", CONTAINER, "mkdir", "-p", "/tmp/edu-in"]);
  for (const f of files) docker(["cp", f, `${CONTAINER}:/tmp/edu-in/${f.replace(/^.*[\\/]/, "")}`]);
  const names = files.map((f) => f.replace(/^.*[\\/]/, ""));
  const script = names.map((n) => `/opt/whisper/venv/bin/python /opt/whisper/transcribe.py /tmp/edu-in/${n} --model-dir /opt/whisper/models && echo`).join(" && ");
  const out = docker(["exec", CONTAINER, "sh", "-c", script]);
  docker(["exec", CONTAINER, "rm", "-rf", "/tmp/edu-in"]);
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

function frameCount(file: string): number {
  const { rate, ch, data } = readPcm16(file);
  return Math.ceil((data.length / 2 / ch / rate) * FPS);
}

/** Waktu kata: pakai Whisper bila jumlah katanya cocok; kalau tidak, bagi rata per suku kata. */
function wordTimes(text: string, seconds: number, heard: { start: number }[]) {
  const words = text.split(/\s+/);
  if (heard.length === words.length) return words.map((word, i) => ({ word, start: +heard[i].start.toFixed(3) }));
  const syl = (w: string) => Math.max(1, (w.toLowerCase().match(/[aiueo]+/g) ?? []).length);
  const total = words.reduce((t, w) => t + syl(w), 0);
  let acc = 0;
  return words.map((word) => {
    const start = +((seconds * acc) / total).toFixed(3);
    acc += syl(word);
    return { word, start };
  });
}

async function main() {
  const id = process.argv[2] ?? "keran";
  const root = resolve(import.meta.dirname, "..");
  const mod = await import(pathToFileURL(join(root, "remotion/src/edu", `${id}-script.ts`)).href);
  const lines: { id: string; text: string }[] = [...mod.LINES];
  const dir = join(root, "remotion/public/edu", id);
  mkdirSync(dir, { recursive: true });

  for (const line of lines) {
    const raw = join(dir, `${line.id}-raw.mp3`);
    tts(line.text, raw);
    execFileSync("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-y", "-i", raw,
      "-af", "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,loudnorm=I=-16:TP=-1.5",
      "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le", join(dir, `${line.id}.wav`),
    ]);
    rmSync(raw);
    console.log(`suara ${line.id}: ${line.text}`);
  }

  const heard = whisper(lines.map((l) => join(dir, `${l.id}.wav`)));
  const voice = lines.map((line) => {
    const frames = frameCount(join(dir, `${line.id}.wav`));
    return {
      id: line.id,
      src: `edu/${id}/${line.id}.wav`,
      frames,
      words: wordTimes(line.text, frames / FPS, heard[`${line.id}.wav`] ?? []),
    };
  });

  const camel = id.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
  const outTs = join(root, "remotion/src/edu", `${id}-voice.ts`);
  writeFileSync(outTs, `// Dibuat otomatis oleh scripts/edu-voice.ts — jangan diedit tangan.\nexport const ${camel}Voice = ${JSON.stringify(voice)} as const;\n`);
  const total = voice.reduce((s, v) => s + v.frames / FPS, 0);
  console.log(`→ ${outTs} (${voice.length} baris, ${total.toFixed(1)} dtk suara)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
