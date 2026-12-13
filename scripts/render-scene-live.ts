/**
 * Gabungkan beat hasil scripts/live-scene.ts --tag=x jadi SATU video untuk ditonton (0 token).
 *   npx tsx scripts/render-scene-live.ts <tag> [<tag> ...]
 * Tiap beat-XX.json dirender lewat StoryboardScene (timing kata sintetis 340 ms/kata,
 * sama seperti live-scene; tanpa suara), lalu disambung ffmpeg -> storage/verification/scene-live/<tag>/video.mp4.
 */
import { execFile } from "node:child_process";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { renderCompositionToMp4 } from "../video/renderer/remotion-api.js";

const run = promisify(execFile);
const root = path.resolve("storage/verification/scene-live");

for (const tag of process.argv.slice(2).filter((a) => !a.startsWith("--"))) {
  const dir = path.join(root, tag);
  const beats = (await readdir(dir)).filter((f) => /^beat-\d+\.json$/.test(f)).sort();
  const parts: string[] = [];
  for (const f of beats) {
    const { vo, storyboard, choice } = JSON.parse(await readFile(path.join(dir, f), "utf8"));
    const words: string[] = vo.split(" ");
    const wordTimings = words.map((w, k) => ({ word: w, startMs: 250 + k * 340, endMs: 250 + k * 340 + 300 }));
    const durationInFrames = Math.ceil(((250 + words.length * 340 + 1600) / 1000) * 30);
    const out = path.join(dir, f.replace(".json", ".mp4"));
    await renderCompositionToMp4({ compositionId: "StoryboardScene", inputProps: { storyboard, wordTimings, brandAccent: null, durationInFrames }, outputLocation: out });
    parts.push(out);
    console.log(`${tag} ${f} (${choice?.pattern}) dirender`);
  }
  const list = path.join(dir, "concat.txt");
  await writeFile(list, parts.map((p) => `file '${p.replace(/\\/g, "/")}'`).join("\n"));
  const video = path.join(dir, "video.mp4");
  await run("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", video]);
  await rm(list);
  for (const p of parts) await rm(p);
  console.log(`-> ${video}`);
}
