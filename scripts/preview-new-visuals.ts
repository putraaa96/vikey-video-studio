/**
 * Render beberapa frame uji (caption pages, grafik batang, daftar centang,
 * transisi wipe/push) ke folder keluaran untuk diperiksa mata.
 *   npx tsx scripts/preview-new-visuals.ts [outDir]
 */
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { StyleBibleSchema, VoiceAssetSchema } from "../core/storyboard/schema.js";
import { commitStoryboard } from "../core/storyboard/commit.js";
import { createFontkitMetrics, loadStoryboardFonts } from "../core/storyboard/font-metrics.js";
import { PatternChoiceSchema, buildPattern } from "../core/storyboard/patterns.js";
import { renderCompositionStill } from "../video/renderer/remotion-api.js";

const out = path.resolve(process.argv[2] ?? "storage/verification/new-visuals");
await mkdir(out, { recursive: true });
const bible = StyleBibleSchema.parse(JSON.parse(await readFile("core/storyboard/style-bible.example.json", "utf8")));
await loadStoryboardFonts(bible);
const metrics = createFontkitMetrics(bible);

function make(vo: string, choice: unknown, captionMode: "bar" | "pages") {
  const tokens = vo.split(" ").map((w, i) => ({ tokenId: `vo0:t${i}`, index: i, text: w, startMs: 250 + i * 340, endMs: 250 + i * 340 + 300 }));
  const voice = VoiceAssetSchema.parse({ voiceAssetId: "vo0", tokens });
  const value = {
    version: "2.0", sceneId: "v-1", voiceAssetId: "vo0", styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas,
    beat: { index: 1, startTokenId: tokens[0].tokenId, endTokenId: tokens[tokens.length - 1].tokenId, vo },
    background: { color: "bg", pattern: "dots", driftPct: 2 },
    elements: buildPattern(PatternChoiceSchema.parse(choice), { tokens, captionMode, keywordTokenId: tokens[Math.floor(tokens.length / 2)].tokenId }),
  };
  const r = commitStoryboard({ value, bible, voice, metrics, alignmentSource: "whisper" });
  if (r.status !== "PASS") throw new Error(`commit ${r.status}: ${r.issues.filter((i) => i.level === "error").map((i) => i.message).join("; ")}`);
  return { storyboard: r.storyboard, wordTimings: tokens.map((t) => ({ word: t.text, startMs: t.startMs, endMs: t.endMs })) };
}

const chat = { pattern: "chat-demo", slots: { heading: { text: "Kirim video referensi", accent: ["video"] }, chat: { title: "Bongkar Video Bot", subtitle: "bot" }, messages: [{ side: "out", text: "/start", time: "12.01" }, { side: "in", text: "Halo! Kirim video referensi, nanti aku bongkar jadi prompt per segmen." }], button: "MULAI" } };
const bars = { pattern: "data-bars", slots: { heading: { text: "Naik drastis", accent: ["drastis"] }, unit: "%", bars: [{ label: "Sebelum", value: 40 }, { label: "Sesudah", value: 85 }] } };
const list = { pattern: "checklist", slots: { heading: { text: "Yang kamu butuhkan", accent: ["butuhkan"] }, items: ["Akun Telegram", "Kuota kredit", "Video referensi"] } };

const vo1 = "Bot Telegram menerima pesanmu, lalu membalas otomatis dalam hitungan detik.";
const vo2 = "Sebelum dipakai hanya 40 persen video lolos, sesudah naik jadi delapan puluh lima persen dalam seminggu.";
const vo3 = "Kamu butuh akun Telegram, kuota kredit, dan satu video referensi.";

const shots: Array<{ name: string; sb: ReturnType<typeof make>; frame: number; dur: number; extra?: Record<string, unknown> }> = [
  { name: "pages-a", sb: make(vo1, chat, "pages"), frame: 18, dur: 150 },
  { name: "pages-b", sb: make(vo1, chat, "pages"), frame: 52, dur: 150 },
  { name: "pages-c", sb: make(vo1, chat, "pages"), frame: 100, dur: 150 },
  { name: "bar-mode", sb: make(vo1, chat, "bar"), frame: 100, dur: 150 },
  { name: "bars-mid", sb: make(vo2, bars, "pages"), frame: 60, dur: 180 },
  { name: "bars-end", sb: make(vo2, bars, "pages"), frame: 170, dur: 180 },
  { name: "checklist-mid", sb: make(vo3, list, "pages"), frame: 70, dur: 150 },
  { name: "checklist-end", sb: make(vo3, list, "pages"), frame: 140, dur: 150 },
  { name: "wipe-out", sb: make(vo1, chat, "pages"), frame: 144, dur: 150, extra: { boundaryOut: { type: "wipe", durationMs: 420 } } },
  { name: "wipe-in", sb: make(vo1, chat, "pages"), frame: 6, dur: 150, extra: { boundaryIn: { type: "wipe", durationMs: 420 } } },
  { name: "push-out", sb: make(vo1, chat, "pages"), frame: 143, dur: 150, extra: { boundaryOut: { type: "push", durationMs: 360 } } },
];
for (const s of shots) {
  await renderCompositionStill({ compositionId: "StoryboardScene", inputProps: { storyboard: s.sb.storyboard, wordTimings: s.sb.wordTimings, brandAccent: null, durationInFrames: s.dur, ...(s.extra ?? {}) }, output: path.join(out, `${s.name}.png`), frame: s.frame });
  console.log("ok", s.name);
}
console.log("->", out);
