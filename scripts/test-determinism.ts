/**
 * Fase 6/5: render dua kali harus menghasilkan frame yang sama — termasuk
 * semua preset gerak katalog. Dua bundle terpisah, beberapa frame di tengah
 * motion, hash SHA-256.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { StyleBibleSchema, VoiceAssetSchema } from "../core/storyboard/schema.js";
import { commitStoryboard } from "../core/storyboard/commit.js";
import { createFontkitMetrics, loadStoryboardFonts } from "../core/storyboard/font-metrics.js";
import { PatternChoiceSchema, buildPattern } from "../core/storyboard/patterns.js";

const root = process.cwd();
const req = createRequire(path.join(root, "remotion", "package.json"));
const bundler = req("@remotion/bundler");
const renderer = req("@remotion/renderer");

const bible = StyleBibleSchema.parse(JSON.parse(await readFile(path.join(root, "core/storyboard/style-bible.example.json"), "utf8")));
const voice = VoiceAssetSchema.parse(JSON.parse(await readFile(path.join(root, "core/storyboard/voice-tokens.example.json"), "utf8")));
await loadStoryboardFonts(bible);
const metrics = createFontkitMetrics(bible);

function propsFor(range: [number, number], storyboard: any) {
  const toks = voice.tokens.filter((t) => t.index >= range[0] && t.index <= range[1]);
  const wordTimings = toks.map((t) => ({ word: t.text, startMs: t.startMs - toks[0].startMs, endMs: t.endMs - toks[0].startMs }));
  return { storyboard, theme: "light", settled: false, wordTimings };
}
function built(name: string, range: [number, number], choice: unknown) {
  const toks = voice.tokens.filter((t) => t.index >= range[0] && t.index <= range[1]);
  const elements = buildPattern(PatternChoiceSchema.parse(choice), { tokens: toks, tagText: "BOT TELEGRAM" });
  const value = { version: "2.0", sceneId: `det-${name}`, voiceAssetId: "vo1", styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas, beat: { index: 1, startTokenId: toks[0].tokenId, endTokenId: toks[toks.length - 1].tokenId, vo: toks.map((t) => t.text).join(" ") }, background: { color: "bg", pattern: "dots", driftPct: 6 }, transitionOut: { preset: "fade", durationMs: 300 }, elements };
  const r = commitStoryboard({ value, bible, voice, metrics, alignmentSource: "heuristic" });
  assert.equal(r.status, "PASS", `${name}: ${JSON.stringify(r.issues.filter((i) => i.level === "error"))}`);
  return propsFor(range, r.storyboard);
}

const fixture05 = JSON.parse(await readFile(path.join(root, "core/storyboard/beat-05.example.json"), "utf8"));
const cases: Record<string, any> = {
  "fixture-beat-05": propsFor([23, 30], fixture05),
  "chat (maskReveal, lightSweep, wordPop, wordStagger, underline)": built("chat", [0, 5], { pattern: "chat-demo", slots: { heading: { text: "Bongkar Video Bot", accent: ["Video Bot"] }, chat: { title: "Bongkar Video Bot" }, messages: [{ side: "out", text: "/start" }, { side: "in", text: "Halo!" }], button: "MULAI" } }),
  "compare (stagger)": built("compare", [6, 13], { pattern: "compare-cards", slots: { heading: { text: "sering meleset?", accent: ["meleset?"] }, left: { title: "Referensi", mono: [], bars: 4 }, right: { title: "Hasil AI", mono: [], bars: 4, emphasis: true }, link: false, stamp: { text: "nebak-nebak", tone: "note" } } }),
  "flow (perspectiveTilt)": built("flow", [23, 30], { pattern: "flow-cards", slots: { heading: { text: "Pilih replikasi", accent: [] }, nodes: [{ title: "A", mono: [] }, { title: "B", mono: [] }, { title: "C", mono: [] }] } }),
  "statement (countUp)": built("stat", [6, 13], { pattern: "statement", slots: { heading: { text: "Prompt per segmen", accent: ["segmen"] }, card: { title: "Hasil", mono: [] }, stat: "939 token" } }),
};
const frames = [0, 12, 30, 52, 80, 120];

async function renderAll(label: string): Promise<Record<string, string[]>> {
  const serveUrl: string = await bundler.bundle({ entryPoint: path.join(root, "remotion", "src", "index.tsx") });
  const dir = await mkdtemp(path.join(tmpdir(), `det-${label}-`));
  const out: Record<string, string[]> = {};
  try {
    for (const [name, inputProps] of Object.entries(cases)) {
      const composition = await renderer.selectComposition({ serveUrl, id: "StoryboardStill", inputProps });
      out[name] = [];
      for (const frame of frames) {
        const output = path.join(dir, `f${frame}.png`);
        await renderer.renderStill({ composition, serveUrl, output, frame, inputProps, imageFormat: "png" });
        out[name].push(createHash("sha256").update(await readFile(output)).digest("hex"));
      }
    }
    return out;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const first = await renderAll("a");
const second = await renderAll("b");
for (const name of Object.keys(cases)) {
  const same = first[name].every((h, i) => h === second[name][i]);
  const distinct = new Set(first[name]).size;
  console.log(`${same ? "sama" : "BEDA"}  ${name}  (${distinct} frame berbeda dari ${frames.length})`);
  assert.deepEqual(first[name], second[name], `${name}: frame hash harus identik antar render`);
  assert.ok(distinct > 1, `${name}: motion harus mengubah frame`);
}
console.log("determinisme: PASS");
