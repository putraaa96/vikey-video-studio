/**
 * Uji beban render (video panjang): N beat storyboard golden → MP4 penuh.
 * Mengukur waktu dinding, memori puncak (jumlah RSS seluruh proses; Linux),
 * dan drift durasi. Cache render dimatikan agar tiap klip benar-benar dirender.
 *
 *   npx tsx scripts/load-test-render.ts --beats 12 [--out storage/loadtest]
 * Jalankan di container render-worker agar sama dengan produksi:
 *   docker compose exec render-worker npx tsx scripts/load-test-render.ts --beats 12
 */
process.env.REMOTION_CACHE = "0";
import { execFile } from "node:child_process";
import { mkdir, readFile, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { renderTimelineWithMotion } from "../video/renderer/index.js";
import type { Timeline, TimelineScene } from "../video/timeline/index.js";

const execFileAsync = promisify(execFile);
const arg = (n: string, d: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : d; };
const beats = Number(arg("beats", "12"));
const outDir = path.resolve(arg("out", "storage/loadtest"));
const jobId = `loadtest-${beats}`;
const work = path.join(outDir, jobId);
await rm(work, { recursive: true, force: true });
await mkdir(work, { recursive: true });

const voice = JSON.parse(await readFile("core/storyboard/voice-tokens.example.json", "utf8")) as { tokens: Array<{ index: number; text: string; startMs: number; endMs: number }> };
const scenes: TimelineScene[] = [];
let t = 0;
for (let i = 0; i < beats; i++) {
  const sb = JSON.parse(await readFile(`core/storyboard/golden-patterns/beat-0${(i % 9) + 1}.json`, "utf8"));
  const first = Number(sb.beat.startTokenId.split(":t")[1]), last = Number(sb.beat.endTokenId.split(":t")[1]);
  const toks = voice.tokens.filter((x) => x.index >= first && x.index <= last);
  const t0 = toks[0].startMs;
  const wordTimings = toks.map((x) => ({ word: x.text, startMs: x.startMs - t0, endMs: x.endMs - t0 }));
  const durS = Math.max(3, wordTimings[wordTimings.length - 1].endMs / 1000 + 0.8);
  const wav = path.join(work, `vo-${i}.wav`);
  await execFileAsync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", `sine=frequency=${180 + (i % 5) * 30}:sample_rate=24000:duration=${durS.toFixed(2)}`, "-af", "volume=0.05", "-ac", "1", wav]);
  scenes.push({
    sceneIndex: i, sceneType: "motion", startSecond: t, endSecond: t + durS, voiceOver: sb.beat.vo, voiceOverPath: wav, textOverlay: "",
    wordTimings, alignmentSource: "whisper", storyboard: { ...sb, sceneId: `scene-${i}` }, shots: [],
  } as TimelineScene);
  t += durS;
}
const timeline = { videoJobId: jobId, fps: 30, width: 1080, height: 1920, totalDurationSeconds: t, clips: [], scenes, renderConfig: { captionStyle: "bar" } } as unknown as Timeline;

/* Pemantau memori. Utama: memori ANON cgroup kontainer (tanpa cache berkas, tanpa hitung ganda
   halaman bersama); cadangan: jumlah RSS proses (menghitung ganda halaman bersama Chromium). */
async function cgroupAnonMb(): Promise<number> {
  for (const f of ["/sys/fs/cgroup/memory.stat", "/sys/fs/cgroup/memory/memory.stat"]) {
    try {
      const m = (await readFile(f, "utf8")).match(/^(?:total_)?anon\s+(\d+)/m);
      if (m) return Number(m[1]) / 1048576;
    } catch { /* coba berikutnya */ }
  }
  return NaN;
}
async function totalRssMb(): Promise<number> {
  const c = await cgroupAnonMb();
  if (Number.isFinite(c)) return c;
  try {
    let kb = 0;
    for (const pid of (await readdir("/proc")).filter((x) => /^\d+$/.test(x))) {
      try {
        const s = await readFile(`/proc/${pid}/status`, "utf8");
        const m = s.match(/VmRSS:\s+(\d+)\s+kB/);
        if (m) kb += Number(m[1]);
      } catch { /* proses sudah selesai */ }
    }
    return kb / 1024;
  } catch { return NaN; }
}
let peak = 0;
let stop = false;
const mon = (async () => { while (!stop) { const v = await totalRssMb(); if (v > peak) peak = v; await new Promise((r) => setTimeout(r, 500)); } })();

const out = path.join(work, "final.mp4");
const t0 = Date.now();
await renderTimelineWithMotion(timeline, out, { motionDir: path.join(work, "motion") });
const wall = (Date.now() - t0) / 1000;
stop = true;
await mon;
const probe = await execFileAsync("ffprobe", ["-v", "error", "-show_entries", "format=duration:format=size", "-of", "default=nw=1", out]);
const dur = Number(/duration=([\d.]+)/.exec(probe.stdout)?.[1]);
const size = Number(/size=(\d+)/.exec(probe.stdout)?.[1]);
const result = {
  beats, videoSeconds: Number(t.toFixed(1)), wallSeconds: Number(wall.toFixed(1)), realtimeFactor: Number((wall / t).toFixed(2)),
  secondsPerBeat: Number((wall / beats).toFixed(1)), peakMemoryMb: Number.isFinite(peak) ? Math.round(peak) : null, memorySource: Number.isFinite(await cgroupAnonMb()) ? "cgroup anon" : "jumlah RSS (hitung ganda)",
  outputSeconds: dur, driftSeconds: Number((dur - t).toFixed(3)), sizeMb: Number((size / 1048576).toFixed(1)),
  scenesParallel: process.env.REMOTION_SCENE_PARALLEL ?? "3", concurrency: process.env.REMOTION_CONCURRENCY ?? "?",
};
console.log(JSON.stringify(result, null, 2));
