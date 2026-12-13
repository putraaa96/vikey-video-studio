/**
 * Smoke moodboard (Fase 4B): 9 beat golden "Bongkar Video Bot" -> satu JPG.
 *   npx tsx scripts/smoke-moodboard.ts  -> storage/moodboards/fase-4-smoke.jpg
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { renderMoodboardJpg } from "../core/storyboard/moodboard-jpg.js";

const voice = JSON.parse(await readFile(path.resolve("core/storyboard/voice-tokens.example.json"), "utf8"));
const scenes = [] as Array<{ sceneIndex: number; startSecond: number; endSecond: number; voiceOver: string; storyboard: unknown }>;
for (let i = 1; i <= 9; i++) {
  const n = String(i).padStart(2, "0");
  const sb = JSON.parse(await readFile(path.resolve(`core/storyboard/golden-patterns/beat-${n}.json`), "utf8"));
  const a = Number(sb.beat.startTokenId.split(":t")[1]);
  const b = Number(sb.beat.endTokenId.split(":t")[1]);
  const toks = voice.tokens.filter((t: { index: number }) => t.index >= a && t.index <= b);
  scenes.push({
    sceneIndex: i - 1,
    startSecond: toks[0].startMs / 1000,
    endSecond: toks[toks.length - 1].endMs / 1000,
    voiceOver: sb.beat.vo,
    storyboard: sb,
  });
}
await mkdir(path.resolve("storage/moodboards"), { recursive: true });
const jpg = await renderMoodboardJpg(scenes, { title: "Arah: Explainer Cards — Bongkar Video Bot" });
const out = path.resolve("storage/moodboards/fase-4-smoke.jpg");
await writeFile(out, jpg);
console.log(JSON.stringify({ out, bytes: jpg.length, scenes: scenes.length }));
