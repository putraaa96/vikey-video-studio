/**
 * Audisi efek suara (tes buta): narasi video NYATA + beberapa gaya SFX, plus palet bunyi tunggal.
 * Jalankan di container agent-worker (punya DB + WAV suara):
 *   docker compose exec agent-worker npx tsx scripts/sfx-audition.ts <videoJobId> /tmp/sfx-ab
 * Keluaran: <out>/tes-sfx-ab.html (audio tertanam), kunci.txt, ringkasan.txt
 */
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { buildTimeline } from "../video/timeline/index.js";
import { parsePresetSnapshot } from "../core/studio/presets.js";
import { prisma } from "../core/db.js";
import { AudioConfigSchema } from "../core/audio/config.js";
import { buildAudioBeds } from "../core/audio/beds.js";
import { loadMotionCatalog } from "../core/motion/preset-schema.js";
import { SFX_SOUNDS, SAMPLE_RATE, encodeWavStereo, synthSfx } from "../core/audio/sfx-synth.js";
import { planBoundaries } from "../core/storyboard/transitions.js";

const execFileAsync = promisify(execFile);
const [jobId, outArg] = process.argv.slice(2);
if (!jobId) { console.error("pemakaian: sfx-audition.ts <videoJobId> [outDir]"); process.exit(2); }
const out = path.resolve(outArg ?? "storage/sfx-ab");
await mkdir(out, { recursive: true });

const job = await prisma.videoJob.findUnique({ where: { id: jobId }, select: { stylePresetJson: true } });
const timeline = await buildTimeline(jobId, parsePresetSnapshot(job?.stylePresetJson));
const scenes = timeline.scenes;
const totalS = timeline.totalDurationSeconds;
const catalog = loadMotionCatalog();
const boundaries = planBoundaries(
  scenes.map((s) => s.storyboard as { elements?: Array<{ type?: string; role?: string }> }),
  scenes.map((s) => Math.round((s.endSecond - s.startSecond) * 1000)),
);

// Trek narasi: tiap scene diisi hingga durasi slot-nya lalu disambung (sama dengan perakitan video).
const voPath = path.join(out, "vo.wav");
{
  const inputs = scenes.flatMap((s) => ["-i", s.voiceOverPath]);
  const fc = scenes.map((s, i) => `[${i}:a]aresample=44100,apad=whole_dur=${(s.endSecond - s.startSecond).toFixed(3)},atrim=0:${(s.endSecond - s.startSecond).toFixed(3)},asetpts=N/SR/TB[a${i}]`).join(";")
    + `;${scenes.map((_, i) => `[a${i}]`).join("")}concat=n=${scenes.length}:v=0:a=1[o]`;
  await execFileAsync("ffmpeg", ["-y", "-loglevel", "error", ...inputs, "-filter_complex", fc, "-map", "[o]", "-ac", "2", "-ar", "44100", voPath]);
}

type Variant = { code: string; label: string; sfx: Record<string, unknown> };
const variants: Variant[] = [
  { code: "polos", label: "Tanpa efek suara", sfx: { enabled: false } },
  { code: "hemat", label: "Hemat: maks 1 efek per beat, lebih pelan", sfx: { enabled: true, maxPerBeat: 1, gainDb: -4 } },
  { code: "standar", label: "Standar (default sekarang): maks 3 per beat", sfx: { enabled: true, maxPerBeat: 3, gainDb: 0 } },
  { code: "ramai", label: "Ramai: maks 5 per beat, +4 dB", sfx: { enabled: true, maxPerBeat: 5, minGapMs: 120, gainDb: 4 } },
];

const mp3: Record<string, string> = {};
const info: string[] = [];
for (const v of variants) {
  const cfg = AudioConfigSchema.parse({ music: { track: "none" }, sfx: v.sfx });
  const plan = await buildAudioBeds({
    videoJobId: `${jobId}-audition-${v.code}`, totalDurationS: totalS, config: cfg, catalog, workDir: path.join(out, v.code), boundaries,
    scenes: scenes.map((s) => ({ sceneIndex: s.sceneIndex, offsetMs: Math.round(s.startSecond * 1000), durationMs: Math.round((s.endSecond - s.startSecond) * 1000), words: (s.wordTimings ?? []).map((w) => ({ startMs: w.startMs, endMs: w.endMs ?? w.startMs + 250 })), storyboard: s.storyboard })),
  });
  const dst = path.join(out, `${v.code}.mp3`);
  const ins = ["-i", voPath, ...(plan.sfxWav ? ["-i", plan.sfxWav] : [])];
  const mix = plan.sfxWav ? "[0:a][1:a]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[a]" : "[0:a]loudnorm=I=-16:TP=-1.5:LRA=11[a]";
  await execFileAsync("ffmpeg", ["-y", "-loglevel", "error", ...ins, "-filter_complex", mix, "-map", "[a]", "-b:a", "96k", dst]);
  mp3[v.code] = dst;
  info.push(`${v.code}: ${plan.sfx.count} efek | ${v.label}`);
}

// Palet bunyi tunggal (didengar sendiri-sendiri).
const palette: Array<{ sound: string; file: string }> = [];
for (const s of SFX_SOUNDS) {
  const buf = synthSfx(s);
  const padded = new Float32Array(Math.round(SAMPLE_RATE * 0.9));
  padded.set(buf.subarray(0, padded.length), Math.round(SAMPLE_RATE * 0.1));
  const wav = path.join(out, `pal-${s}.wav`);
  await writeFile(wav, encodeWavStereo(padded));
  const m = path.join(out, `pal-${s}.mp3`);
  await execFileAsync("ffmpeg", ["-y", "-loglevel", "error", "-i", wav, "-b:a", "96k", m]);
  palette.push({ sound: s, file: m });
}

// Urutan acak tetap (kunci terpisah)
const order = variants.map((v) => v.code);
let seed = 20261012;
for (let i = order.length - 1; i > 0; i--) { seed = (seed * 1664525 + 1013904223) >>> 0; const j = seed % (i + 1); [order[i], order[j]] = [order[j], order[i]]; }
const tags = ["P", "Q", "R", "S"];
const b64 = async (f: string) => (await readFile(f)).toString("base64");
const rows: string[] = [];
for (let i = 0; i < order.length; i++) rows.push(`<div class="row"><span class="tag">${tags[i]}</span><audio controls preload="auto" src="data:audio/mpeg;base64,${await b64(mp3[order[i]])}"></audio></div>`);
const pal: string[] = [];
for (const p of palette) pal.push(`<div class="row"><span class="name">${p.sound}</span><audio controls preload="auto" src="data:audio/mpeg;base64,${await b64(p.file)}"></audio></div>`);
const html = `<!doctype html><html lang="id"><meta charset="utf-8"><title>Audisi efek suara</title><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:24px auto;padding:0 16px;background:#faf9f5;color:#1a1a1a}.row{display:flex;align-items:center;gap:12px;margin:12px 0}.tag{font-weight:700;width:32px;text-align:center;background:#111;color:#fff;border-radius:6px;padding:6px 0}.name{width:70px;font-family:monospace}audio{flex:1}.note{color:#555;font-size:14px}h2{font-size:16px;margin-top:28px}</style>
<h1>Audisi efek suara</h1>
<p class="note">Narasi video yang sama; empat tingkat efek suara (urutan acak, jangan buka kunci dulu). Nilai: mana yang terasa membantu, mana yang mengganggu/murahan, dan mana yang Anda pilih. Volume sudah disamakan.</p>
${rows.join("\n")}
<h2>Bunyi tunggal (palet)</h2>
<p class="note">Tiap efek didengar sendiri. Catat yang terdengar murahan/"game" agar diganti atau dimatikan.</p>
${pal.join("\n")}
</html>`;
await writeFile(path.join(out, "tes-sfx-ab.html"), html);
await writeFile(path.join(out, "kunci.txt"), order.map((c, i) => `${tags[i]} = ${variants.find((v) => v.code === c)!.label}`).join("\n") + "\n");
await writeFile(path.join(out, "ringkasan.txt"), info.join("\n") + `\ndurasi ${totalS.toFixed(1)} dtk, ${scenes.length} beat\n`);
console.log(info.join("\n"));
await prisma.$disconnect();
process.exit(0);
