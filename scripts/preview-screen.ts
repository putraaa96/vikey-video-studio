/**
 * Frame uji elemen `screen` (aset nyata + kamera + callout) ke folder keluaran.
 *   npx tsx scripts/preview-screen.ts [outDir] [assetId] [regionAwal] [regionCallout]
 * Butuh aset terdaftar (npx tsx scripts/seed-screen-assets.ts).
 */
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { StyleBibleSchema, VoiceAssetSchema } from "../core/storyboard/schema.js";
import { commitStoryboard } from "../core/storyboard/commit.js";
import { createFontkitMetrics, loadStoryboardFonts } from "../core/storyboard/font-metrics.js";
import { PatternChoiceSchema, buildPattern } from "../core/storyboard/patterns.js";
import { loadAssetsForStoryboards, loadScreenLibrary } from "../core/assets/screens.js";
import { renderCompositionStill } from "../video/renderer/remotion-api.js";

const out = path.resolve(process.argv[2] ?? "storage/verification/screen");
const assetId = process.argv[3] ?? "meta-ads-daftar-kampanye";
await mkdir(out, { recursive: true });
const bible = StyleBibleSchema.parse(JSON.parse(await readFile("core/storyboard/style-bible.example.json", "utf8")));
await loadStoryboardFonts(bible);
const metrics = createFontkitMetrics(bible);
const lib = await loadScreenLibrary();
const asset = lib.assets.find((a) => a.id === assetId);
if (!asset) throw new Error(`aset ${assetId} tidak ada; jalankan seed-screen-assets`);

const vo = "Buka Meta Ads Manager, klik buat kampanye, lalu cek anggaran harian dan biaya per hasilnya di sini.";
const toks = vo.split(" ").map((w, i) => ({ tokenId: `vo0:t${i}`, index: i, text: w, startMs: 250 + i * 340, endMs: 250 + i * 340 + 300 }));
const voice = VoiceAssetSchema.parse({ voiceAssetId: "vo0", tokens: toks });
const first = asset.regions.find((r) => r.id === (process.argv[4] ?? "buat")) ?? asset.regions[0];
const second = asset.regions.find((r) => r.id === (process.argv[5] ?? "anggaran")) ?? asset.regions[1] ?? first;
const choice = PatternChoiceSchema.parse({ pattern: "screen-demo", slots: { heading: { text: "Cek anggaran harian", accent: ["anggaran"] }, assetId, focus: [{ region: first.id, word: "buat" }, { region: second.id, word: "anggaran" }], callouts: [{ region: second.id, text: "Anggaran harian" }] } });
const info = { [asset.id]: { width: asset.width, height: asset.height, regions: asset.regions } };
const r = commitStoryboard({
  value: { version: "2.0", sceneId: "p-1", voiceAssetId: "vo0", styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas, beat: { index: 1, startTokenId: toks[0].tokenId, endTokenId: toks[toks.length - 1].tokenId, vo }, background: { color: "bg", pattern: "dots", driftPct: 2 }, elements: buildPattern(choice, { tokens: toks, captionMode: "pages", assets: { [asset.id]: { device: asset.device, regions: asset.regions } } }) },
  bible, voice, metrics, alignmentSource: "whisper", assets: info,
});
if (r.status !== "PASS") throw new Error(`commit ${r.status}: ${r.issues.filter((i) => i.level === "error").map((i) => i.message).join("; ")}`);
const assets = await loadAssetsForStoryboards([r.storyboard]);
const wordTimings = toks.map((t) => ({ word: t.text, startMs: t.startMs, endMs: t.endMs }));
for (const [name, frame] of [["a-awal", 20], ["b-fokus-buat", 100], ["c-fokus-anggaran", 175], ["d-akhir", 230]] as const) {
  await renderCompositionStill({ compositionId: "StoryboardScene", inputProps: { storyboard: r.storyboard, wordTimings, brandAccent: null, durationInFrames: 240, assets }, output: path.join(out, `${name}.png`), frame });
  console.log("ok", name);
}
console.log("->", out);
