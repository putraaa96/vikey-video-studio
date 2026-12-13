/**
 * Frame uji layar penutup (CTA): dengan dan tanpa nama akun, tiap jenis CTA.
 *   npx tsx scripts/preview-cta.ts [outDir]
 */
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { StyleBibleSchema, VoiceAssetSchema } from "../core/storyboard/schema.js";
import { commitStoryboard } from "../core/storyboard/commit.js";
import { createFontkitMetrics, loadStoryboardFonts } from "../core/storyboard/font-metrics.js";
import { PatternChoiceSchema, buildPattern } from "../core/storyboard/patterns.js";
import { applyCtaCopy, ctaScreenCopy, type CtaKind } from "../core/storyboard/cta-copy.js";
import { renderCompositionStill } from "../video/renderer/remotion-api.js";

const out = path.resolve(process.argv[2] ?? "storage/verification/cta");
await mkdir(out, { recursive: true });
const bible = StyleBibleSchema.parse(JSON.parse(await readFile("core/storyboard/style-bible.example.json", "utf8")));
await loadStoryboardFonts(bible);
const metrics = createFontkitMetrics(bible);
const vo = "Simpan video ini biar nggak lupa cara atur anggaran dan audiens iklan Meta Ads buat UMKM.";
const toks = vo.split(" ").map((w, i) => ({ tokenId: `vo0:t${i}`, index: i, text: w, startMs: 250 + i * 340, endMs: 250 + i * 340 + 300 }));
const voice = VoiceAssetSchema.parse({ voiceAssetId: "vo0", tokens: toks });
const wordTimings = toks.map((t) => ({ word: t.text, startMs: t.startMs, endMs: t.endMs }));

const cases: Array<{ name: string; type: CtaKind; text: string; account?: string }> = [
  { name: "save-akun", type: "save", text: "Contekan setting anggaran & audiens", account: "@tokokuebunda" },
  { name: "follow-tanpa-akun", type: "follow", text: "Ikuti untuk tips iklan lainnya" },
  { name: "link-akun", type: "link", text: "Panduan lengkap ada di link bio", account: "@tokokuebunda" },
];
for (const c of cases) {
  // LLM "mengarang" handle: harus ditimpa oleh data pengguna
  const llmChoice = PatternChoiceSchema.parse({ pattern: "cta", slots: { heading: { text: "Simpan Panduan Iklan", accent: ["Simpan"] }, handle: "@tipsiklanumkm", button: "Simpan Video Ini", disclaimer: "karangan model" } });
  const choice = applyCtaCopy(llmChoice, ctaScreenCopy({ type: c.type, text: c.text }, c.account));
  const r = commitStoryboard({
    value: { version: "2.0", sceneId: `cta-${c.name}`, voiceAssetId: "vo0", styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas, beat: { index: 1, startTokenId: toks[0].tokenId, endTokenId: toks[toks.length - 1].tokenId, vo }, background: { color: "bg", pattern: "dots", driftPct: 2 }, elements: buildPattern(choice, { tokens: toks, captionMode: "bar", assets: {} }) },
    bible, voice, metrics, alignmentSource: "whisper",
  });
  if (r.status !== "PASS") throw new Error(`${c.name}: ${r.status} ${r.issues.filter((i) => i.level === "error").map((i) => i.message).join("; ")}`);
  await renderCompositionStill({ compositionId: "StoryboardScene", inputProps: { storyboard: r.storyboard, wordTimings, brandAccent: null, durationInFrames: 240, assets: {} }, output: path.join(out, `${c.name}.png`), frame: 230 });
  console.log("ok", c.name);
}
