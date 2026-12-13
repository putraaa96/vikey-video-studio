/**
 * Caption "pages" (gaya TikTok) — tes offline, tanpa DB/LLM/Chromium.
 *   npx tsx scripts/test-caption-pages.ts
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { StyleBibleSchema, VoiceAssetSchema } from "../core/storyboard/schema.js";
import { commitStoryboard } from "../core/storyboard/commit.js";
import { lint } from "../core/storyboard/lint.js";
import { createFontkitMetrics, loadStoryboardFonts } from "../core/storyboard/font-metrics.js";
import { PatternChoiceSchema, buildPattern } from "../core/storyboard/patterns.js";
import { CAPTION_BAND, buildCaptionPages, pageWindows, pagesToSrt, pagesToVtt } from "../core/storyboard/caption-pages.js";

let failed = 0;
const ok = (cond: boolean, name: string, extra = "") => { console.log(`${cond ? "ok  " : "FAIL"} ${name}${extra ? " — " + extra : ""}`); if (!cond) failed++; };

const root = process.cwd();
const json = async (p: string) => JSON.parse(await readFile(path.join(root, p), "utf8"));
const bible = StyleBibleSchema.parse(await json("core/storyboard/style-bible.example.json"));
const voice = VoiceAssetSchema.parse(await json("core/storyboard/voice-tokens.example.json"));
await loadStoryboardFonts(bible);
const metrics = createFontkitMetrics(bible);

/* ── unit: pemecahan halaman ── */
const mk = (words: string[]) => words.map((text, i) => ({ tokenId: `vo0:t${i}`, text, startMs: i * 300, endMs: i * 300 + 250 }));
{
  const toks = mk("Bot Telegram menerima pesanmu, lalu membalas otomatis dalam hitungan detik.".split(" "));
  const pages = buildCaptionPages(toks, { maxWords: 4, maxLines: 2 });
  ok(pages.every((p) => p.tokenIds.length <= 4), "maks 4 kata per halaman", pages.map((p) => p.text).join(" | "));
  ok(pages.flatMap((p) => p.tokenIds).join() === toks.map((t) => t.tokenId).join(), "semua token tercakup berurutan");
  ok(pages.some((p) => p.text.endsWith("pesanmu,")), "pecah di koma");
  ok(pages.every((p) => p.tokenIds.length >= 2) || pages.length === 1, "tanpa halaman satu kata bila bisa digabung");
  const again = buildCaptionPages(toks, { maxWords: 4, maxLines: 2 });
  ok(JSON.stringify(pages) === JSON.stringify(again), "deterministik");
  const narrow = buildCaptionPages(toks, { maxWords: 5, maxLines: 1, measure: (t) => ({ lines: t.length > 18 ? 2 : 1 }) });
  ok(narrow.every((p) => p.text.length <= 18 || p.tokenIds.length === 1), "batas lebar (pengukur) dihormati", narrow.map((p) => p.text).join(" | "));
}
{
  const toks = mk(["Selesai.", "Sekarang", "kamu", "bisa", "coba."]);
  const pages = buildCaptionPages(toks, { maxWords: 4, maxLines: 2 });
  ok(pages.length >= 1 && pages.flatMap((p) => p.tokenIds).length === 5, "kalimat pendek tetap utuh", pages.map((p) => p.text).join(" | "));
  const w = pageWindows(pages, 5000);
  ok(w.every((x, i) => x.toMs >= x.fromMs && (i === 0 || x.fromMs >= w[i - 1].toMs)), "jendela tampil tidak tumpang tindih");
}

/* ── golden 9 beat dalam mode pages ── */
const { beats } = await json("core/storyboard/golden-patterns/choices.json") as { beats: Array<{ range: [number, number]; pattern: string; slots: unknown }> };
const allScenes: Array<{ offsetMs: number; endMs: number; pages: ReturnType<typeof buildCaptionPages> }> = [];
for (const alignment of ["whisper", "heuristic"] as const) {
  let pass = 0, withPages = 0, highlightOff = 0;
  for (const [i, b] of beats.entries()) {
    const toks = voice.tokens.filter((t) => t.index >= b.range[0] && t.index <= b.range[1]);
    const choice = PatternChoiceSchema.parse({ pattern: b.pattern, slots: b.slots });
    const value = {
      version: "2.0", sceneId: `pages-${i + 1}`, voiceAssetId: voice.voiceAssetId, styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas,
      beat: { index: i + 1, startTokenId: toks[0].tokenId, endTokenId: toks[toks.length - 1].tokenId, vo: toks.map((t) => t.text).join(" ") },
      background: { color: "bg", pattern: "dots", driftPct: 2 },
      elements: buildPattern(choice, { tokens: toks, tagText: "BOT TELEGRAM", captionMode: "pages" }),
    };
    const r = commitStoryboard({ value, bible, voice, metrics, alignmentSource: alignment });
    const errors = r.issues.filter((x) => x.level === "error");
    if (r.status === "PASS") pass++; else console.log(`     beat ${i + 1}: ${errors.map((e) => `${e.path}: ${e.message}`).join("; ")}`);
    const cap = (r.storyboard as { elements?: Array<Record<string, any>> }).elements?.find((e) => e.type === "caption");
    const pages = cap?.resolved?.pages as ReturnType<typeof buildCaptionPages> | undefined;
    if (pages?.length) withPages++;
    if (cap?.pages?.activeWord === "none") highlightOff++;
    if (alignment === "whisper" && pages) allScenes.push({ offsetMs: i * 6000, endMs: toks[toks.length - 1].endMs, pages });
    if (cap) {
      const r0 = cap.resolved;
      ok(r0.y === CAPTION_BAND.y && r0.height === CAPTION_BAND.height, `beat ${i + 1}: caption di band tetap`, `y=${r0.y}`) || void 0;
    }
  }
  ok(pass === beats.length, `[${alignment}] 9/9 beat PASS dengan caption pages`, `${pass}/${beats.length}`);
  ok(withPages === beats.length, `[${alignment}] semua beat punya halaman`);
  ok(alignment === "heuristic" ? highlightOff === beats.length : highlightOff === 0, `[${alignment}] sorotan per kata ${alignment === "heuristic" ? "dimatikan" : "aktif"}`);
}

/* ── mode bar tidak berubah ── */
{
  const b = beats[0];
  const toks = voice.tokens.filter((t) => t.index >= b.range[0] && t.index <= b.range[1]);
  const value = {
    version: "2.0", sceneId: "bar-1", voiceAssetId: voice.voiceAssetId, styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas,
    beat: { index: 1, startTokenId: toks[0].tokenId, endTokenId: toks[toks.length - 1].tokenId, vo: toks.map((t) => t.text).join(" ") },
    background: { color: "bg", pattern: "dots", driftPct: 2 },
    elements: buildPattern(PatternChoiceSchema.parse({ pattern: b.pattern, slots: b.slots }), { tokens: toks }),
  };
  const r = commitStoryboard({ value, bible, voice, metrics, alignmentSource: "whisper" });
  const cap = (r.storyboard as { elements: Array<Record<string, any>> }).elements.find((e) => e.type === "caption")!;
  ok(r.status === "PASS" && cap.variant === undefined && cap.resolved.pages === undefined, "mode bar: tanpa field pages/variant (hash lama tetap)");
}

/* ── lint: konten menimpa band ── */
{
  const b = beats[0];
  const toks = voice.tokens.filter((t) => t.index >= b.range[0] && t.index <= b.range[1]);
  const value = {
    version: "2.0", sceneId: "band-1", voiceAssetId: voice.voiceAssetId, styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas,
    beat: { index: 1, startTokenId: toks[0].tokenId, endTokenId: toks[toks.length - 1].tokenId, vo: toks.map((t) => t.text).join(" ") },
    background: { color: "bg", pattern: "dots", driftPct: 2 },
    elements: buildPattern(PatternChoiceSchema.parse({ pattern: b.pattern, slots: b.slots }), { tokens: toks, captionMode: "pages" }),
  };
  const r = commitStoryboard({ value, bible, voice, metrics, alignmentSource: "whisper" });
  const sb = structuredClone(r.storyboard) as any;
  const chat = sb.elements.find((e: any) => e.id === "chat");
  chat.resolved.y += 120;
  const issues = lint(sb, bible, voice, { requireResolved: true });
  ok(issues.some((x) => x.level === "error" && /band caption pages/.test(x.message)), "lint menolak konten yang menimpa band");
  const cap = sb.elements.find((e: any) => e.type === "caption");
  cap.resolved.pages = cap.resolved.pages.slice(1);
  const issues2 = lint(sb, bible, voice, { requireResolved: true });
  ok(issues2.some((x) => x.level === "error" && /mencakup semua token/.test(x.message)), "lint menolak halaman yang tidak mencakup semua token");
}

/* ── SRT / VTT ── */
{
  const srt = pagesToSrt(allScenes);
  const vtt = pagesToVtt(allScenes);
  ok(/^1\n\d{2}:\d{2}:\d{2},\d{3} --> \d{2}:\d{2}:\d{2},\d{3}\n/.test(srt), "format SRT");
  ok(vtt.startsWith("WEBVTT\n\n") && /\d{2}:\d{2}:\d{2}\.\d{3} --> /.test(vtt), "format VTT");
  const cueCount = srt.trim().split(/\n\n/).length;
  ok(cueCount === allScenes.reduce((n, s) => n + s.pages.length, 0), "jumlah cue = jumlah halaman", String(cueCount));
}

console.log(failed ? `\n${failed} GAGAL` : "\nsemua lulus");
process.exit(failed ? 1 : 0);
