/**
 * Audisi musik latar (tes buta): narasi video NYATA + efek suara + tiap trek di library, ducking sesuai konfigurasi.
 * Jalankan di container agent-worker (punya DB + WAV suara + library musik):
 *   docker compose exec agent-worker npx tsx scripts/music-audition.ts <videoJobId> /tmp/music-ab
 * Keluaran: <out>/tes-musik-ab.html (audio tertanam), kunci.txt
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
import { loadMusicLibrary } from "../core/audio/music-library.js";
import { planBoundaries } from "../core/storyboard/transitions.js";

const execFileAsync = promisify(execFile);
const [jobId, outArg] = process.argv.slice(2);
if (!jobId) { console.error("pemakaian: music-audition.ts <videoJobId> [outDir]"); process.exit(2); }
const out = path.resolve(outArg ?? "storage/music-ab");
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

const voPath = path.join(out, "vo.wav");
{
  const inputs = scenes.flatMap((s) => ["-i", s.voiceOverPath]);
  const fc = scenes.map((s, i) => `[${i}:a]aresample=44100,apad=whole_dur=${(s.endSecond - s.startSecond).toFixed(3)},atrim=0:${(s.endSecond - s.startSecond).toFixed(3)},asetpts=N/SR/TB[a${i}]`).join(";")
    + `;${scenes.map((_, i) => `[a${i}]`).join("")}concat=n=${scenes.length}:v=0:a=1[o]`;
  await execFileAsync("ffmpeg", ["-y", "-loglevel", "error", ...inputs, "-filter_complex", fc, "-map", "[o]", "-ac", "2", "-ar", "44100", voPath]);
}

const lib = await loadMusicLibrary();
const variants = [{ code: "polos", label: "Tanpa musik (hanya narasi + efek)", track: "none" }, ...lib.tracks.map((t) => ({ code: t.id, label: `${t.title} — ${t.durationS.toFixed(0)} dtk, ${t.loudnessLufs} LUFS`, track: t.id }))];

const mp3: Record<string, string> = {};
const notes: string[] = [];
for (const v of variants) {
  const cfg = AudioConfigSchema.parse({ music: { track: v.track, gainDb: -14, duck: { dbWhileVO: -8 } }, sfx: { enabled: true } });
  const plan = await buildAudioBeds({
    videoJobId: `${jobId}-music-${v.code}`, totalDurationS: totalS, config: cfg, catalog, workDir: path.join(out, v.code), boundaries,
    scenes: scenes.map((s) => ({ sceneIndex: s.sceneIndex, offsetMs: Math.round(s.startSecond * 1000), durationMs: Math.round((s.endSecond - s.startSecond) * 1000), words: (s.wordTimings ?? []).map((w) => ({ startMs: w.startMs, endMs: w.endMs ?? w.startMs + 250 })), storyboard: s.storyboard })),
  });
  if (plan.warnings.length) notes.push(`${v.code}: ${plan.warnings.join("; ")}`);
  const dst = path.join(out, `${v.code}.mp3`);
  const ins = ["-i", voPath, ...(plan.sfxWav ? ["-i", plan.sfxWav] : []), ...(plan.musicWav ? ["-i", plan.musicWav] : [])];
  const n = ins.filter((x) => x === "-i").length;
  const mix = n === 1 ? "[0:a]loudnorm=I=-16:TP=-1.5:LRA=11[a]" : `${Array.from({ length: n }, (_, i) => `[${i}:a]`).join("")}amix=inputs=${n}:duration=first:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[a]`;
  await execFileAsync("ffmpeg", ["-y", "-loglevel", "error", ...ins, "-filter_complex", mix, "-map", "[a]", "-b:a", "96k", dst]);
  mp3[v.code] = dst;
}

// urutan acak tetap; kunci terpisah
const order = variants.map((v) => v.code);
let seed = 20261013;
for (let i = order.length - 1; i > 0; i--) { seed = (seed * 1664525 + 1013904223) >>> 0; const j = seed % (i + 1); [order[i], order[j]] = [order[j], order[i]]; }
const tags = ["P", "Q", "R", "S", "T", "U", "V", "W"];
const b64 = async (f: string) => (await readFile(f)).toString("base64");
const rows: string[] = [];
for (let i = 0; i < order.length; i++) rows.push(`<div class="row"><span class="tag">${tags[i]}</span><audio controls preload="auto" src="data:audio/mpeg;base64,${await b64(mp3[order[i]])}"></audio></div>`);
const html = `<!doctype html><html lang="id"><meta charset="utf-8"><title>Audisi musik latar</title><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:24px auto;padding:0 16px;background:#faf9f5;color:#1a1a1a}.row{display:flex;align-items:center;gap:12px;margin:12px 0}.tag{font-weight:700;width:32px;text-align:center;background:#111;color:#fff;border-radius:6px;padding:6px 0}audio{flex:1}.note{color:#555;font-size:14px}</style>
<h1>Audisi musik latar</h1>
<p class="note">Narasi dan efek suara video yang sama; ${order.length} versi dengan musik berbeda (satu tanpa musik), urutan acak. Nilai: mana yang mendukung narasi tanpa mengganggu, mana yang terasa murahan/ramai, dan mana yang Anda pilih. Volume akhir sudah disamakan.</p>
${rows.join("\n")}
</html>`;
await writeFile(path.join(out, "tes-musik-ab.html"), html);
await writeFile(path.join(out, "kunci.txt"), order.map((c, i) => `${tags[i]} = ${variants.find((v) => v.code === c)!.label}`).join("\n") + "\n");
if (notes.length) console.log("PERINGATAN:\n" + notes.join("\n"));
console.log(order.map((c, i) => `${tags[i]} = ${c}`).join("\n"));
await prisma.$disconnect();
process.exit(0);
