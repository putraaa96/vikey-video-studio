/**
 * Render contoh pola `scene` (Scene Composer) untuk diperiksa mata: dua kasus revisi
 * (harga naik saat checkout; menunggu balasan lalu pindah ke toko sebelah).
 *   npx tsx scripts/preview-scene.ts [outDir] [--mp4]
 * Tanpa --mp4 hanya still per kejadian (cepat). Tanpa audio: timing kata sintetis 340 ms/kata.
 */
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { StyleBibleSchema } from "../core/storyboard/schema.js";
import { createFontkitMetrics, loadStoryboardFonts } from "../core/storyboard/font-metrics.js";
import { SCENE_FPS as FPS, SCENE_LEAD_MS as LEAD_MS, SCENE_WORD_MS as WORD_MS, buildSceneCase } from "./fixtures/build-scene-case.js";
import { renderCompositionStill, renderCompositionToMp4 } from "../video/renderer/remotion-api.js";
import { SCENE_CASES } from "./fixtures/scene-cases.js";
import { SCENE_GALLERY } from "./fixtures/scene-gallery.js";
import { THEMES } from "../core/storyboard/themes.js";

// --set=gallery: galeri pack P5–P6 · --themes: still akhir di setiap tema tampilan
const args = process.argv.slice(2);
const out = path.resolve(args.find((a) => !a.startsWith("--")) ?? "storage/verification/scene");
const mp4 = args.includes("--mp4");
const themes = args.includes("--themes") ? Object.keys(THEMES) : [];
const CASES = args.includes("--set=gallery") ? SCENE_GALLERY : SCENE_CASES;
await mkdir(out, { recursive: true });
const bible = StyleBibleSchema.parse(JSON.parse(await readFile("core/storyboard/style-bible.example.json", "utf8")));
await loadStoryboardFonts(bible);
const metrics = createFontkitMetrics(bible);

for (const c of CASES) {
  const { props, words, warnings } = buildSceneCase(c, bible, metrics);
  if (warnings.length) console.log(`${c.name}: peringatan lint: ${warnings.join("; ")}`);
  const { durationInFrames } = props;
  // still tepat setelah tiap kata pemicu (+ akhir)
  const frames = [...new Set([...c.stillWords.map((w) => {
    const i = words.findIndex((x) => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").startsWith(w.toLowerCase()));
    return Math.round(((LEAD_MS + Math.max(0, i) * WORD_MS + 700) / 1000) * FPS);
  }), durationInFrames - 2])];
  for (const f of frames) {
    await renderCompositionStill({ compositionId: "StoryboardScene", inputProps: props, output: path.join(out, `${c.name}-f${String(f).padStart(3, "0")}.png`), frame: f });
    console.log("still", c.name, f);
  }
  for (const themeId of themes) {
    await renderCompositionStill({ compositionId: "StoryboardScene", inputProps: { ...props, themeId }, output: path.join(out, `${c.name}-tema-${themeId}.png`), frame: durationInFrames - 2 });
    console.log("tema", c.name, themeId);
  }
  if (mp4) {
    await renderCompositionToMp4({ compositionId: "StoryboardScene", inputProps: props, outputLocation: path.join(out, `${c.name}.mp4`) });
    console.log("mp4", c.name);
  }
}
console.log("->", out);
