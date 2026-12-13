/**
 * Uji LIVE (tanpa DB): perencana busur + sutradara beat + juri, lewat provider
 * openai-compatible (Vikey). Menulis storyboard hasil ke
 * storage/moodboards/live-patterns/*.json untuk dirender.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { z } from "zod";
import { StyleBibleSchema, VoiceAssetSchema } from "../core/storyboard/schema.js";
import { commitStoryboard } from "../core/storyboard/commit.js";
import { createFontkitMetrics, loadStoryboardFonts } from "../core/storyboard/font-metrics.js";
import { directBeat, planArc, type Llm } from "../core/storyboard/direct.js";
import { renderTemplate } from "../core/orchestrator/run-agent.js";
import { OpenAiProvider } from "../providers/openai/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const json = async (p: string) => JSON.parse(await readFile(path.join(root, p), "utf8"));
const bible = StyleBibleSchema.parse(await json("core/storyboard/style-bible.example.json"));
const voice = VoiceAssetSchema.parse(await json("core/storyboard/voice-tokens.example.json"));
await loadStoryboardFonts(bible);
const metrics = createFontkitMetrics(bible);
const model = process.env.LIVE_MODEL ?? "gemini/gemini-3.8-flash";
const provider = new OpenAiProvider();

const FENCE = /^\s*```(?:json)?\s*|\s*```\s*$/g;
const llm: Llm = async <T,>(name: string, vars: Record<string, unknown>, schema: z.ZodType<T, z.ZodTypeDef, unknown>, maxOutputTokens: number) => {
  const template = await readFile(path.join(root, `config/prompts/production.${name}.txt`), "utf8");
  let lastError: unknown;
  for (let i = 0; i < 2; i++) {
    const res = await provider.generate({ model, prompt: renderTemplate(template, vars), jsonMode: true, maxOutputTokens });
    try { return schema.parse(JSON.parse(res.text.replace(FENCE, ""))); } catch (e) { lastError = e; }
  }
  throw lastError;
};

const ranges: Array<[number, number]> = [[0, 5], [6, 13], [14, 18], [19, 22], [23, 30], [31, 36], [37, 42], [43, 48], [49, 53]];
const vos = ranges.map(([a, b]) => voice.tokens.filter((t) => t.index >= a && t.index <= b).map((t) => t.text).join(" "));
const summary = voice.tokens.map((t) => t.text).join(" ");
const outDir = path.join(root, "storage/moodboards/live-patterns");
await mkdir(outDir, { recursive: true });

const arc = await planArc(llm, vos);
console.log("BUSUR:");
for (const b of arc.beats) console.log(`  ${b.index}. [${b.role}] ${b.pattern} - ${b.show}`);

const used: string[] = [];
let pass = 0, accepted = 0;
for (const [i, [a, b]] of ranges.entries()) {
  const toks = voice.tokens.filter((t) => t.index >= a && t.index <= b);
  const vo = vos[i];
  const d = await directBeat(llm, { beat: vo, concept: { noun: "", metaphor: "" }, summary, beatNumber: i + 1, beatTotal: ranges.length, arc: arc.beats[i], previousPatterns: used, tokens: toks, tagText: "BOT TELEGRAM" });
  used.push(d.choice.pattern);
  const value = { version: "2.0", sceneId: `live-${i + 1}`, voiceAssetId: "vo1", styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas, beat: { index: i + 1, startTokenId: toks[0].tokenId, endTokenId: toks[toks.length - 1].tokenId, vo }, background: { color: "bg", pattern: "dots", driftPct: 2 }, elements: d.elements };
  const r = commitStoryboard({ value, bible, voice, metrics, alignmentSource: "heuristic" });
  const errs = r.issues.filter((x) => x.level === "error").map((x) => `${x.path}: ${x.message}`);
  if (r.status === "PASS") pass++;
  if (d.accepted) accepted++;
  const notes = d.judge?.issues.length ? `\n  catatan: ${d.judge.issues.join("; ")}` : "";
  console.log(`beat ${i + 1} "${vo}"\n  ${d.choice.pattern} | lint ${r.status}${errs.length ? " " + errs.join("; ") : ""} | juri ${d.judge ? d.judge.score + "/5" : "n/a"}${d.accepted ? "" : " (DITOLAK)"} | percobaan ${d.attempts}${notes}`);
  await writeFile(path.join(outDir, `beat-${String(i + 1).padStart(2, "0")}.json`), JSON.stringify(r.storyboard, null, 2));
}
console.log(`\nlint PASS ${pass}/${ranges.length} | juri diterima ${accepted}/${ranges.length} | pola: ${used.join(", ")}`);
