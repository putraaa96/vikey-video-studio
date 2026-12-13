/**
 * Membangun 9 storyboard golden dari core/storyboard/golden-patterns/choices.json
 * lewat buildPattern + commitStoryboard (resolver + lint). Hasil ->
 * core/storyboard/golden-patterns/beat-01..09.json (sudah resolved).
 * Fixture tulisan-tangan beat-03/05/08.example.json tetap sebagai kalibrasi resolver.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { StyleBibleSchema, VoiceAssetSchema } from "../core/storyboard/schema.js";
import { commitStoryboard } from "../core/storyboard/commit.js";
import { createFontkitMetrics, loadStoryboardFonts } from "../core/storyboard/font-metrics.js";
import { PatternChoiceSchema, buildPattern } from "../core/storyboard/patterns.js";

const root = process.cwd();
const dir = path.join(root, "core/storyboard/golden-patterns");
const json = async (p: string) => JSON.parse(await readFile(path.join(root, p), "utf8"));
const bible = StyleBibleSchema.parse(await json("core/storyboard/style-bible.example.json"));
const voice = VoiceAssetSchema.parse(await json("core/storyboard/voice-tokens.example.json"));
await loadStoryboardFonts(bible);
const metrics = createFontkitMetrics(bible);
const { beats } = JSON.parse(await readFile(path.join(dir, "choices.json"), "utf8")) as { beats: Array<{ range: [number, number]; pattern: string; slots: unknown }> };

let bad = 0;
for (const [i, b] of beats.entries()) {
  const n = String(i + 1).padStart(2, "0");
  const toks = voice.tokens.filter((t) => t.index >= b.range[0] && t.index <= b.range[1]);
  const choice = PatternChoiceSchema.parse({ pattern: b.pattern, slots: b.slots });
  const value = {
    version: "2.0", sceneId: `golden-beat-${n}`, voiceAssetId: voice.voiceAssetId, styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas,
    beat: { index: i + 1, startTokenId: toks[0].tokenId, endTokenId: toks[toks.length - 1].tokenId, vo: toks.map((t) => t.text).join(" ") },
    background: { color: "bg", pattern: "dots", driftPct: 2 }, transitionOut: { preset: "fade", durationMs: 200 },
    elements: buildPattern(choice, { tokens: toks, tagText: "BOT TELEGRAM" }),
  };
  const r = commitStoryboard({ value, bible, voice, metrics, alignmentSource: "heuristic" });
  const errors = r.issues.filter((x) => x.level === "error");
  console.log(`beat-${n}: ${r.status} (${b.pattern})${errors.length ? " " + errors.map((e) => `${e.path}: ${e.message}`).join("; ") : ""}`);
  if (r.status !== "PASS") bad++;
  await writeFile(path.join(dir, `beat-${n}.json`), JSON.stringify(r.storyboard, null, 2) + "\n");
}
if (bad) process.exitCode = 1;
