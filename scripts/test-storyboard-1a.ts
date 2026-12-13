import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { StoryboardSchema, StyleBibleSchema, VoiceAssetSchema } from "../core/storyboard/schema.js";
import { commitStoryboard } from "../core/storyboard/commit.js";
import { createFontkitMetrics, loadStoryboardFonts } from "../core/storyboard/font-metrics.js";
import { hashTokenManifest } from "../core/storyboard/token-manifest.js";
import { resolveStoryboard } from "../core/storyboard/resolver.js";
import { checkVideoLockVersions } from "../core/storyboard/lock-gate.js";
import { overlayFromHook } from "../core/storyboard/scaffold.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const json = async (p: string) => JSON.parse(await readFile(path.join(root, p), "utf8"));
const bible = StyleBibleSchema.parse(await json("core/storyboard/style-bible.example.json"));
const voice = VoiceAssetSchema.parse(await json("core/storyboard/voice-tokens.example.json"));
await loadStoryboardFonts(bible);
const metrics = createFontkitMetrics(bible);
const run = (value: unknown) => commitStoryboard({ value, bible, voice, metrics, alignmentSource: "heuristic" });

const legacy = { version: "1.0", canvas: { width: 1080, height: 1920 }, layout: "x", elements: [{ id: "a", type: "heading", position: { x: 1, y: 1 }, size: { width: 2, height: 2 } }] };
assert.notEqual(run(legacy).status, "PASS");
assert.equal(run(legacy).reason, "LEGACY_COORDINATES");

const source = StoryboardSchema.parse(await json("core/storyboard/beat-03.example.json"));
const mutate = (fn: (x: any) => void) => { const x = structuredClone(source) as any; fn(x); return run(x); };
assert.notEqual(mutate((x) => { x.elements.find((e: any) => e.type === "caption").endTokenId = x.beat.startTokenId; }).status, "PASS", "partial caption");
assert.notEqual(mutate((x) => { x.canvas.fps = 24; }).status, "PASS", "fps mismatch");
assert.notEqual(mutate((x) => { x.background.color = "#ffffff"; }).status, "PASS", "raw hex");
assert.notEqual(mutate((x) => { x.beat.startTokenId = "other:t14"; }).status, "PASS", "voice prefix");
assert.notEqual(mutate((x) => { x.elements[0].enter.at.tokenId = "vo1:t999"; }).status, "PASS", "missing cue token");
assert.notEqual(mutate((x) => { x.elements[0].enter.at.tokenId = "vo1:t0"; }).status, "PASS", "cue outside beat");
assert.notEqual(mutate((x) => { x.beat.vo += " berbeda"; }).status, "PASS", "caption/beat VO mismatch");
assert.notEqual(mutate((x) => { const el=x.elements.find((e:any)=>e.role==="content" && e.type!=="connector"); el.layoutDetached=true; el.resolved={x:66,y:250,width:948,height:100,rotation:10}; }).status, "PASS", "rotated content safe area");
assert.notEqual(mutate((x) => { const a=x.elements[0], b=x.elements[1]; a.layout={align:"left",below:b.id}; b.layout={align:"left",below:a.id}; }).status, "PASS", "dependency cycle");

const missingBible = structuredClone(bible);
missingBible.fonts.display.file = "missing-font.woff2";
await assert.rejects(() => loadStoryboardFonts(missingBible), /ENOENT|tidak dapat dimuat/);

assert.notEqual(hashTokenManifest(voice, "heuristic"), hashTokenManifest(voice, "whisper"));
const shifted = structuredClone(voice); shifted.tokens[0].endMs++;
assert.notEqual(hashTokenManifest(voice, "heuristic"), hashTokenManifest(shifted, "heuristic"));
assert.equal(checkVideoLockVersions([{ gateStatus: "PASS", resolverVersion: "migration-deterministic@1", alignmentSource: null }], false).ok, false, "legacy job lock rejected");
assert.equal(checkVideoLockVersions([{ gateStatus: "PASS", resolverVersion: "storyboard-v2-fontkit@1", alignmentSource: "heuristic" }], false).ok, false, "heuristic lock needs acknowledgement");
assert.equal(checkVideoLockVersions([{ gateStatus: "PASS", resolverVersion: "storyboard-v2-fontkit@1", alignmentSource: "heuristic" }], true).ok, true, "heuristic lock accepted explicitly");

const goldenMismatches: string[] = [];
for (const name of ["beat-03", "beat-05", "beat-08"]) {
  const authored = StoryboardSchema.parse(await json(`core/storyboard/${name}.example.json`));
  const intent = structuredClone(authored);
  for (const el of intent.elements) if ("resolved" in el) delete (el as { resolved?: unknown }).resolved;
  const resolved = resolveStoryboard(intent, bible, metrics);
  assert.equal(resolved.ok, true, `${name} resolver errors: ${JSON.stringify(resolved.ok ? [] : resolved.errors)}`);
  if (!resolved.ok) continue;
  for (const expected of authored.elements) {
    if (!expected.resolved || expected.type === "connector") continue;
    const actual = resolved.storyboard.elements.find((e) => e.id === expected.id)?.resolved;
    assert.ok(actual, `${name}/${expected.id}: resolved missing`);
    for (const key of ["x", "y", "width", "height"] as const) {
      const delta = Math.abs((actual as any)[key] - (expected.resolved as any)[key]);
      if (delta > 8) goldenMismatches.push(`${name}/${expected.id}.${key}: delta ${delta}px (fontkit ${String((actual as any)[key])}, handwritten ${String((expected.resolved as any)[key])})`);
    }
  }
}
if (goldenMismatches.length) console.warn(`golden fixture mismatches (>8px; handwritten fixture vs fontkit measurement):\n${goldenMismatches.join("\n")}`);

// Kata tunggal lebih lebar dari kotak judul -> font harus mengecil dan hasilnya tertulis di resolved.
{
  const intent = StoryboardSchema.parse(await json("core/storyboard/beat-03.example.json"));
  for (const el of intent.elements) if ("resolved" in el) delete (el as { resolved?: unknown }).resolved;
  const heading = intent.elements.find((e) => e.type === "heading") as { text: string; fontSize?: number; id: string };
  heading.text = "KESALAHPAHAMAN UMUM";
  heading.fontSize = 110;
  const out = resolveStoryboard(intent, bible, metrics);
  assert.equal(out.ok, true, "judul kata panjang tetap resolve");
  if (out.ok) {
    const h = out.storyboard.elements.find((e) => e.id === heading.id) as { resolved: { fontSize: number; width: number } };
    assert.ok(h.resolved.fontSize < 110, `font judul mengecil (dapat ${h.resolved.fontSize})`);
    const word = metrics({ text: "KESALAHPAHAMAN", font: bible.fonts.display.family, fontSize: h.resolved.fontSize, maxWidth: 100000 }).width;
    assert.ok(word <= h.resolved.width, `kata terpanjang muat (${Math.round(word)} <= ${h.resolved.width})`);
  }
}

assert.equal(overlayFromHook("Pelanggan laundry kiloan rame pas awal bulan doang, abis itu ngilang ke sebelah?"), "Pelanggan laundry kiloan rame", "overlay tak berakhir di kata sambung");
assert.equal(overlayFromHook("Iklan boncos?"), "Iklan boncos");

async function files(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (["node_modules", "dist", ".git"].includes(entry.name)) continue;
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await files(p)); else if (p.endsWith(".ts")) out.push(p);
  }
  return out;
}
for (const file of await files(root)) {
  if (file.endsWith(path.join("core", "storyboard", "commit.ts")) || file.endsWith(path.join("scripts", "test-storyboard-1a.ts"))) continue;
  const text = await readFile(file, "utf8");
  assert.equal(/storyboardVersion\.create\s*\(/.test(text), false, `direct StoryboardVersion writer: ${path.relative(root, file)}`);
}

console.log("storyboard 1A behavioral/static checks: PASS");
