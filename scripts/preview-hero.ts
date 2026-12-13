/**
 * Render frame uji elemen hero (ikon SVG besar) untuk diperiksa mata.
 *   npx tsx scripts/preview-hero.ts [outDir]
 */
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { StyleBibleSchema, VoiceAssetSchema } from "../core/storyboard/schema.js";
import { commitStoryboard } from "../core/storyboard/commit.js";
import { createFontkitMetrics, loadStoryboardFonts } from "../core/storyboard/font-metrics.js";
import { PatternChoiceSchema, buildPattern } from "../core/storyboard/patterns.js";
import { renderCompositionStill } from "../video/renderer/remotion-api.js";

const out = path.resolve(process.argv[2] ?? "storage/verification/hero");
await mkdir(out, { recursive: true });
const bible = StyleBibleSchema.parse(JSON.parse(await readFile("core/storyboard/style-bible.example.json", "utf8")));
await loadStoryboardFonts(bible);
const metrics = createFontkitMetrics(bible);

function make(vo: string, choice: unknown, hero?: { icon: string; sizePx?: number }) {
  const tokens = vo.split(" ").map((w, i) => ({ tokenId: `vo0:t${i}`, index: i, text: w, startMs: 250 + i * 340, endMs: 250 + i * 340 + 300 }));
  const voice = VoiceAssetSchema.parse({ voiceAssetId: "vo0", tokens });
  const value = {
    version: "2.0", sceneId: "v-1", voiceAssetId: "vo0", styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas,
    beat: { index: 1, startTokenId: tokens[0].tokenId, endTokenId: tokens[tokens.length - 1].tokenId, vo },
    background: { color: "bg", pattern: "dots", driftPct: 2 },
    elements: buildPattern(PatternChoiceSchema.parse(choice), { tokens, captionMode: "pages", keywordTokenId: tokens[Math.floor(tokens.length / 2)].tokenId, ...(hero ? { hero } : {}) }),
  };
  const r = commitStoryboard({ value, bible, voice, metrics, alignmentSource: "whisper" });
  if (r.status !== "PASS") throw new Error(`commit ${r.status}: ${r.issues.filter((i) => i.level === "error").map((i) => i.message).join("; ")}`);
  return { storyboard: r.storyboard, wordTimings: tokens.map((t) => ({ word: t.text, startMs: t.startMs, endMs: t.endMs })) };
}

const voA = "Modal iklan Rp50 ribu habis sehari tapi warkop tetap sepi pembeli";
const voB = "Orang di ujung kota lihat iklan tapi tidak mau jalan lima belas kilometer";
const a = { pattern: "statement", slots: { heading: { text: "Iklan boncos tapi sepi", accent: ["sepi"] }, card: { title: "Radius se-kota", mono: ["3-5 km saja"] }, sticker: { text: "BOCOR", variant: "stamp" } } };
const b = { pattern: "statement", slots: { heading: { text: "Orang jauh tak datang", accent: ["tak datang"] }, card: { title: "15 km", mono: ["terlalu jauh"] } } };
const voC = "Pelanggan laundry ramai awal bulan terus menghilang ke laundry sebelah";
const voD = "Iklan jalan terus tapi chat tidak dibalas dan pembeli pergi";
const voE = "Jangan nunggu sampai telat padahal notifikasi sudah bunyi dari tadi";
const iconScene = (layers: unknown[]) => ({ pattern: "icon-scene", slots: { layers } });
const shots: Array<{ name: string; sb: ReturnType<typeof make>; frames: number[] }> = [
  { name: "scene-laundry", sb: make(voC, iconScene([{ icon: "users", word: "Pelanggan", label: "pelanggan" }, { icon: "heart-break", word: "menghilang", label: "menghilang", problem: true, loop: "bob" }])), frames: [170] },
  { name: "scene-chat", sb: make(voD, iconScene([{ icon: "megaphone", word: "Iklan", label: "iklan", loop: "pulse" }, { icon: "chat-circle-dots", word: "chat", label: "chat" }, { icon: "x-circle", word: "dibalas", label: "dibalas", problem: true }])), frames: [170] },
  { name: "scene-alarm", sb: make(voE, iconScene([{ icon: "alarm", word: "telat", label: "telat", problem: true, loop: "bob" }, { icon: "bell-ringing", word: "notifikasi", label: "notifikasi", loop: "spin" }])), frames: [170] },
  { name: "tanpa-hero-pembanding", sb: make(voB, b), frames: [170] },
];
for (const s of shots) for (const f of s.frames) {
  await renderCompositionStill({ compositionId: "StoryboardScene", inputProps: { storyboard: s.sb.storyboard, wordTimings: s.sb.wordTimings, brandAccent: null, durationInFrames: 180 }, output: path.join(out, `${s.name}-f${f}.png`), frame: f });
  console.log("ok", s.name, f);
}
console.log("->", out);
