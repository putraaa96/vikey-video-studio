/**
 * Perbandingan tema: beat yang SAMA (layar + CTA) dirender di tiap tema, disusun berdampingan.
 *   npx tsx scripts/preview-themes.ts [outDir]
 */
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { StyleBibleSchema, VoiceAssetSchema } from "../core/storyboard/schema.js";
import { commitStoryboard } from "../core/storyboard/commit.js";
import { createFontkitMetrics, loadStoryboardFonts } from "../core/storyboard/font-metrics.js";
import { PatternChoiceSchema, buildPattern } from "../core/storyboard/patterns.js";
import { applyCtaCopy, ctaScreenCopy } from "../core/storyboard/cta-copy.js";
import { THEME_IDS } from "../core/storyboard/themes.js";
import { ensureMockScreens } from "../core/assets/mock-screens.js";
import { loadAssetsForStoryboards, loadScreenLibrary } from "../core/assets/screens.js";
import { renderCompositionStill } from "../video/renderer/remotion-api.js";

const out = path.resolve(process.argv[2] ?? "storage/verification/themes");
await mkdir(out, { recursive: true });
const bible = StyleBibleSchema.parse(JSON.parse(await readFile("core/storyboard/style-bible.example.json", "utf8")));
await loadStoryboardFonts(bible);
const metrics = createFontkitMetrics(bible);
await ensureMockScreens();
const lib = await loadScreenLibrary();
const asset = lib.assets.find((a) => a.id === "mock-meta-audiens")!;
const assetInfo = { [asset.id]: { width: asset.width, height: asset.height, regions: asset.regions } };
const ctxAssets = { [asset.id]: { device: asset.device, regions: asset.regions.map((r) => ({ id: r.id, label: r.label })) } };

function beat(vo: string, choice: ReturnType<typeof PatternChoiceSchema.parse>, id: string) {
  const toks = vo.split(" ").map((w, i) => ({ tokenId: `vo0:t${i}`, index: i, text: w, startMs: 250 + i * 340, endMs: 250 + i * 340 + 300 }));
  const voice = VoiceAssetSchema.parse({ voiceAssetId: "vo0", tokens: toks });
  const r = commitStoryboard({
    value: { version: "2.0", sceneId: id, voiceAssetId: "vo0", styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas, beat: { index: 1, startTokenId: toks[0].tokenId, endTokenId: toks[toks.length - 1].tokenId, vo }, background: { color: "bg", pattern: "dots", driftPct: 2 }, elements: buildPattern(choice, { tokens: toks, captionMode: "bar", assets: ctxAssets }) },
    bible, voice, metrics, alignmentSource: "whisper", assets: assetInfo,
  });
  if (r.status !== "PASS") throw new Error(`${id}: ${r.status} ${r.issues.filter((i) => i.level === "error").map((i) => i.message).join("; ")}`);
  return { storyboard: r.storyboard, wordTimings: toks.map((t) => ({ word: t.text, startMs: t.startMs, endMs: t.endMs })) };
}

const screen = beat(
  "Set lokasi radius lima kilometer lalu pilih minat spesifik buat audiensmu.",
  PatternChoiceSchema.parse({ pattern: "screen-demo", slots: { heading: { text: "Atur target audiens", accent: ["audiens"] }, assetId: asset.id, focus: [{ region: "lokasi", word: "lokasi" }, { region: "penargetan", word: "minat" }], callouts: [{ region: "penargetan", text: "Minat spesifik" }] } }),
  "theme-screen",
);
const cta = beat(
  "Simpan video ini biar nggak lupa cara atur anggaran dan audiens iklan.",
  applyCtaCopy(PatternChoiceSchema.parse({ pattern: "cta", slots: { heading: { text: "Simpan Panduan Iklan", accent: ["Simpan"] }, button: "x" } }), ctaScreenCopy({ type: "save", text: "Contekan setting anggaran" }, "@tokokuebunda")),
  "theme-cta",
);
const assets = await loadAssetsForStoryboards([screen.storyboard]);

const sharp = (await import("sharp")).default;
const cells: Array<{ input: Buffer; left: number; top: number }> = [];
const W = 360, H = 640, PAD = 16;
for (const [col, themeId] of THEME_IDS.entries()) {
  for (const [row, b] of [screen, cta].entries()) {
    const file = path.join(out, `${themeId}-${row === 0 ? "layar" : "cta"}.png`);
    await renderCompositionStill({ compositionId: "StoryboardScene", inputProps: { storyboard: b.storyboard, wordTimings: b.wordTimings, brandAccent: null, durationInFrames: 240, assets: row === 0 ? assets : {}, themeId }, output: file, frame: 230 });
    cells.push({ input: await sharp(file).resize(W, H).png().toBuffer(), left: PAD + col * (W + PAD), top: PAD + row * (H + PAD) });
    console.log("ok", themeId, row === 0 ? "layar" : "cta");
  }
}
const total = { width: PAD + THEME_IDS.length * (W + PAD), height: PAD + 2 * (H + PAD) };
await sharp({ create: { width: total.width, height: total.height, channels: 3, background: "#d9d9d9" } }).composite(cells).png().toFile(path.join(out, "perbandingan-tema.png"));
console.log("->", path.join(out, "perbandingan-tema.png"));
