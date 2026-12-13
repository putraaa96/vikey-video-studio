/**
 * Elemen data (barChart/checklist) + integritas angka + transisi batas — tes offline.
 *   npx tsx scripts/test-data-transitions.ts
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { StyleBibleSchema, VoiceAssetSchema } from "../core/storyboard/schema.js";
import { commitStoryboard } from "../core/storyboard/commit.js";
import { createFontkitMetrics, loadStoryboardFonts } from "../core/storyboard/font-metrics.js";
import { PatternChoiceSchema, buildPattern, choiceIntegrityIssue } from "../core/storyboard/patterns.js";
import { integerToWords, spokenForms, voiceMentionsNumber, digitNumbersIn } from "../core/storyboard/number-words.js";
import { boundariesForScene, planBoundaries } from "../core/storyboard/transitions.js";
import { storyboardCacheKey } from "../video/renderer/index.js";

let failed = 0;
const ok = (c: boolean, n: string, x = "") => { console.log(`${c ? "ok  " : "FAIL"} ${n}${x ? " — " + x : ""}`); if (!c) failed++; };

/* ── angka ↔ kata ── */
ok(integerToWords(50) === "lima puluh" && integerToWords(85) === "delapan puluh lima" && integerToWords(11) === "sebelas" && integerToWords(15) === "lima belas", "kata bilangan dasar");
ok(integerToWords(100) === "seratus" && integerToWords(250) === "dua ratus lima puluh" && integerToWords(1000) === "seribu" && integerToWords(2500) === "dua ribu lima ratus", "ratusan & ribuan");
ok(integerToWords(1_500_000) === "satu juta lima ratus ribu" || integerToWords(1_500_000).startsWith("satu juta"), "jutaan", integerToWords(1_500_000));
ok(spokenForms(3.5)[0] === "tiga koma lima", "desimal");
ok(voiceMentionsNumber("naik jadi lima puluh persen", 50) && voiceMentionsNumber("sekitar 50 persen", 50) && voiceMentionsNumber("harganya 1.000 rupiah", 1000) && voiceMentionsNumber("seribu video", 1000), "VO menyebut angka (kata & digit)");
ok(!voiceMentionsNumber("naik jadi lima puluh persen", 85) && !voiceMentionsNumber("lima belas", 50), "angka yang tidak disebut ditolak");
ok(digitNumbersIn("3,5 dan 1.250 serta 12").join() === "3.5,1250,12", "ekstraksi digit");

/* ── elemen data lewat commit ── */
const root = process.cwd();
const bible = StyleBibleSchema.parse(JSON.parse(await readFile(path.join(root, "core/storyboard/style-bible.example.json"), "utf8")));
await loadStoryboardFonts(bible);
const metrics = createFontkitMetrics(bible);
const words = (s: string) => s.split(" ");
const mkVoice = (text: string) => VoiceAssetSchema.parse({ voiceAssetId: "vo0", tokens: words(text).map((w, i) => ({ tokenId: `vo0:t${i}`, index: i, text: w, startMs: i * 350, endMs: i * 350 + 300 })) });
const commit = (vo: string, choice: unknown, captionMode?: "bar" | "pages") => {
  const voice = mkVoice(vo);
  const toks = voice.tokens;
  const value = {
    version: "2.0", sceneId: "d-1", voiceAssetId: "vo0", styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas,
    beat: { index: 1, startTokenId: toks[0].tokenId, endTokenId: toks[toks.length - 1].tokenId, vo },
    background: { color: "bg", pattern: "dots", driftPct: 2 },
    elements: buildPattern(PatternChoiceSchema.parse(choice), { tokens: toks.map((t) => ({ tokenId: t.tokenId, text: t.text })), captionMode }),
  };
  return { r: commitStoryboard({ value, bible, voice, metrics, alignmentSource: "whisper" }), voice };
};

const vo1 = "Sebelum dipakai hanya 40 persen video lolos, sesudah naik jadi delapan puluh lima persen dalam seminggu.";
const bars = { pattern: "data-bars", slots: { heading: { text: "Naik drastis", accent: ["drastis"] }, unit: "%", bars: [{ label: "Sebelum", value: 40 }, { label: "Sesudah", value: 85 }] } };
{
  const { r } = commit(vo1, bars);
  ok(r.status === "PASS", "data-bars lolos (angka diucapkan: digit & kata)", r.issues.filter((i) => i.level === "error").map((i) => i.message).join("; "));
  const chart = (r.storyboard as any).elements.find((e: any) => e.type === "barChart");
  ok(chart?.resolved?.height > 200 && chart.items[0].at !== chart.items[1].at, "grafik punya tinggi + cue berbeda per batang", `h=${chart?.resolved?.height} cue=${chart?.items.map((i: any) => i.at).join(",")}`);
  ok(chart.items[0].at === "vo0:t0", "cue batang 'Sebelum' jatuh pada kata 'Sebelum'");
  const { r: p } = commit(vo1, bars, "pages");
  ok(p.status === "PASS", "data-bars + caption pages lolos");
}
{
  const fake = { pattern: "data-bars", slots: { heading: { text: "Naik drastis", accent: [] }, bars: [{ label: "Sebelum", value: 40 }, { label: "Sesudah", value: 99 }] } };
  const { r } = commit(vo1, fake);
  ok(r.status === "NEEDS_REVISION" && r.issues.some((i) => /tidak diucapkan di VO/.test(i.message)), "lint menolak angka karangan (99)");
  ok(choiceIntegrityIssue(PatternChoiceSchema.parse(fake), vo1) !== null, "integritas pola mendeteksi angka karangan sebelum commit");
  ok(choiceIntegrityIssue(PatternChoiceSchema.parse(bars), vo1) === null, "integritas pola lolos untuk angka benar");
  const stat = PatternChoiceSchema.parse({ pattern: "statement", slots: { heading: { text: "Hasil", accent: [] }, card: { title: "Ringkas", mono: [] }, stat: "939 token" } });
  ok(choiceIntegrityIssue(stat, "kita hitung 939 token saja") === null && choiceIntegrityIssue(stat, "kita hitung banyak token") !== null, "stat countUp wajib ada di VO");
}
{
  const vo = "Kamu butuh akun Telegram, kuota kredit, dan satu video referensi.";
  const { r } = commit(vo, { pattern: "checklist", slots: { heading: { text: "Yang kamu butuhkan", accent: ["butuhkan"] }, items: ["Akun Telegram", "Kuota kredit", "Video referensi"] } });
  ok(r.status === "PASS", "checklist lolos", r.issues.filter((i) => i.level === "error").map((i) => i.message).join("; "));
  const list = (r.storyboard as any).elements.find((e: any) => e.type === "checklist");
  const idx = list.items.map((i: any) => Number(i.at.split(":t")[1]));
  ok(idx[0] <= idx[1] && idx[1] <= idx[2], "centang berurutan sesuai kata yang disebut", idx.join(","));
}

/* ── transisi ── */
{
  const sb = (types: string[]) => ({ elements: types.map((t) => ({ type: t, role: "content" })) });
  const seq = [sb(["chatWindow", "chatBubble"]), sb(["card", "card"]), sb(["card"]), sb(["card"]), sb(["card"]), sb(["sticker", "card"]), sb(["button"])];
  const dur = seq.map(() => 4000);
  const b = planBoundaries(seq, dur);
  ok(b.length === seq.length - 1, "satu batas per pasangan beat");
  ok(b[0].type === "wipe" && b[1].type === "fade", "wipe untuk pergantian struktur, fade untuk kelanjutan", b.map((x) => x.type).join(","));
  let run = 1, maxRun = 1;
  for (let i = 1; i < b.length; i++) { run = b[i].type === b[i - 1].type ? run + 1 : 1; maxRun = Math.max(maxRun, run); }
  ok(maxRun <= 2, "tidak lebih dari 2 transisi sama berturut-turut", b.map((x) => x.type).join(","));
  ok(JSON.stringify(b) === JSON.stringify(planBoundaries(seq, dur)), "deterministik");
  const short = planBoundaries(seq, seq.map(() => 400));
  ok(short.every((x) => x.durationMs <= 100), "durasi transisi ≤ 25% scene terpendek");
  const legacy = planBoundaries([sb(["card"]), undefined, sb(["card"])], [3000, 3000, 3000]);
  ok(legacy.every((x) => x.type === "cut"), "scene non-storyboard → cut");
  const s1 = boundariesForScene(b, 1);
  ok(s1.boundaryIn?.type === b[0].type && s1.boundaryOut?.type === b[1].type, "pasangan exit/enter dipetakan ke klip bertetangga");
  const scene = { sceneIndex: 1, storyboard: { version: "2.0", elements: [] }, wordTimings: [], startSecond: 0, endSecond: 4 } as never;
  const k0 = storyboardCacheKey(scene, null, 1);
  const k1 = storyboardCacheKey(scene, null, 1, { boundaryOut: { type: "wipe", durationMs: 420 } });
  const k2 = storyboardCacheKey(scene, null, 1, { boundaryOut: { type: "fade", durationMs: 240 } });
  ok(k0 !== k1 && k1 !== k2, "jenis transisi masuk ke cache key klip");
}

console.log(failed ? `\n${failed} GAGAL` : "\nsemua lulus");
process.exit(failed ? 1 : 0);
