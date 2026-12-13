/**
 * T4 Scene Composer — uji LIVE pemilihan pola (tanpa DB, tanpa render video):
 * apakah AI memilih `scene` di beat perubahan-keadaan dan TIDAK memakainya di beat lain?
 *   npx tsx --env-file=.env.local scripts/live-scene.ts [--stills]
 * Memakai rute produksi storyboard (production_json, config/models.json) + prompt composition v6.
 * --stills: render still akhir untuk beat yang memilih `scene` (storage/verification/scene-live).
 */
// bawaan = scene pola utama; STORYBOARD_SCENE=mixed (campuran lama) atau 0 (tanpa scene) untuk pembanding
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { z } from "zod";
import { StyleBibleSchema, VoiceAssetSchema } from "../core/storyboard/schema.js";
import { commitStoryboard } from "../core/storyboard/commit.js";
import { createFontkitMetrics, loadStoryboardFonts } from "../core/storyboard/font-metrics.js";
import { directBeatCombined, planArc, type Llm } from "../core/storyboard/direct.js";
import { forbiddenPatternsFor } from "../core/storyboard/variety.js";
import { renderTemplate } from "../core/orchestrator/run-agent.js";
import { OpenAiProvider } from "../providers/openai/index.js";
import { renderCompositionStill } from "../video/renderer/remotion-api.js";

type Case = { vo: string; expect: "scene" | "other" | "any" };
// Diselang-seling seperti video nyata (beat perubahan tidak bertetangga), CTA di akhir.
const CASES: Case[] = [
  { vo: "Harga produknya Rp50 ribu, tapi pas checkout jadi Rp90 ribu.", expect: "scene" },
  { vo: "Ada tiga hal yang wajib kamu siapkan: foto produk, deskripsi, dan harga.", expect: "other" },
  { vo: "Nunggu 15 menit tanpa balasan, pembeli langsung checkout di toko sebelah.", expect: "scene" },
  { vo: "Klik tombol Mulai di bot Telegram, lalu kirim video kamu.", expect: "other" },
  { vo: "Ongkirnya Rp20 ribu, total belanja membengkak jadi Rp120 ribu.", expect: "scene" },
  { vo: "Iklan yang bagus itu bukan yang mahal, tapi yang tepat sasaran.", expect: "other" },
  { vo: "Pembeli sudah masukin keranjang, tapi batal karena admin keburu offline.", expect: "scene" },
  { vo: "Penjualan naik dari 20 persen jadi 60 persen dalam sebulan.", expect: "any" },
  { vo: "Chat masuk hari Senin, baru dibalas hari Kamis, pembelinya sudah pergi.", expect: "scene" },
  { vo: "Follow akun ini supaya nggak ketinggalan tips jualan berikutnya.", expect: "other" },
];

// --set=2: satu video realistis 8 beat dengan kalimat yang TIDAK ada di contoh prompt (uji generalisasi)
const SET2: Case[] = [
  { vo: "Banyak seller nggak sadar, pembeli kabur bukan karena produknya jelek.", expect: "other" },
  { vo: "Pembeli tanya stok jam delapan malam, admin baru bales besok siang.", expect: "scene" },
  { vo: "Kuncinya ada di kecepatan balas chat, bukan di harga paling murah.", expect: "other" },
  { vo: "Diskon lima puluh persen bikin harga Rp200 ribu turun jadi Rp100 ribu.", expect: "scene" },
  { vo: "Pasang balasan otomatis, lalu tulis template jawaban untuk pertanyaan stok.", expect: "other" },
  { vo: "Keranjang yang tadinya ditinggal, sekarang langsung checkout.", expect: "scene" },
  { vo: "Hasilnya, chat yang terbalas naik dari 40 persen jadi 90 persen.", expect: "any" },
  { vo: "Simpan video ini, biar kamu nggak lupa pasang balasan otomatis.", expect: "other" },
];
// --set=3: T5 — beat iklan & uang (pack P5–P6), kalimat baru
const SET3: Case[] = [
  { vo: "Kamu bakar uang di iklan tapi nggak tahu iklan mana yang jalan.", expect: "any" },
  { vo: "Saldo iklan Rp300 ribu habis dalam dua hari, orderan tetap sepi.", expect: "scene" },
  { vo: "Buka menu laporan, lalu urutkan iklan berdasarkan biaya per hasil.", expect: "other" },
  { vo: "Setelah iklan jelek dimatikan, biaya per order turun dari Rp25 ribu jadi Rp9 ribu.", expect: "scene" },
  { vo: "Ingat, iklan bagus itu yang bikin orang chat, bukan cuma like.", expect: "other" },
  { vo: "Pesanan masuk terus ke HP padahal kamu lagi tidur.", expect: "scene" },
  { vo: "Komen kata IKLAN, nanti aku kirim template laporannya.", expect: "other" },
];
if (process.argv.includes("--set=2")) CASES.splice(0, CASES.length, ...SET2);
if (process.argv.includes("--set=3")) CASES.splice(0, CASES.length, ...SET3);

const root = process.cwd();
const models = JSON.parse(await readFile("config/models.json", "utf8"));
const model = process.env.LIVE_MODEL ?? models.routing.production_json.model;
const provider = new OpenAiProvider();
const FENCE = /^\s*```(?:json)?\s*|\s*```\s*$/g;
let calls = 0;
// T6: token asli per prompt (arc/composition/judge) untuk menghitung biaya pola scene.
const usage: Record<string, { calls: number; input: number; output: number }> = {};
const llm: Llm = async <T,>(name: string, vars: Record<string, unknown>, schema: z.ZodType<T, z.ZodTypeDef, unknown>, maxOutputTokens: number) => {
  const template = await readFile(path.join(root, `config/prompts/production.${name}.txt`), "utf8");
  const prompt = renderTemplate(template, { ...vars, tokens: Array.isArray(vars.tokens) ? JSON.stringify(vars.tokens) : vars.tokens });
  let lastError: unknown;
  for (let i = 0; i < 2; i++) {
    calls++;
    const res = await provider.generate({ model, prompt, jsonMode: true, maxOutputTokens, temperature: 0.4 });
    const u = (usage[name] ??= { calls: 0, input: 0, output: 0 });
    u.calls++;
    u.input += res.inputTokens;
    u.output += res.outputTokens;
    try { return schema.parse(JSON.parse(res.text.replace(FENCE, ""))); } catch (e) { lastError = e; }
  }
  throw lastError;
};

const stills = process.argv.includes("--stills");
const bible = StyleBibleSchema.parse(JSON.parse(await readFile("core/storyboard/style-bible.example.json", "utf8")));
await loadStoryboardFonts(bible);
const metrics = createFontkitMetrics(bible);
// --tag=x: beat disimpan di subfolder x (bisa dirender jadi video utuh: scripts/render-scene-live.ts)
const runTag = process.argv.find((a) => a.startsWith("--tag="))?.slice(6);
const outDir = path.join(root, "storage/verification/scene-live", runTag ?? "");
await mkdir(outDir, { recursive: true });

console.log(`model ${model}`);
const arc = await planArc(llm, CASES.map((c) => c.vo));
const used: string[] = [];
const rows: Array<{ i: number; expect: string; got: string; arc: string; lint: string; judge: string; attempts: number; note: string }> = [];
for (const [i, c] of CASES.entries()) {
  const words = c.vo.split(" ");
  const vid = `vo${i}`;
  const tokens = words.map((w, k) => ({ tokenId: `${vid}:t${k}`, index: k, text: w, startMs: 250 + k * 340, endMs: 250 + k * 340 + 300 }));
  const voice = VoiceAssetSchema.parse({ voiceAssetId: vid, tokens });
  let got = "ERROR", lint = "-", judge = "-", attempts = 0, note = "";
  try {
    const d = await directBeatCombined(llm, { beat: c.vo, summary: CASES.map((x) => x.vo).join(" "), beatNumber: i + 1, beatTotal: CASES.length, arc: arc.beats[i], previousPatterns: used, tokens: tokens.map((t) => ({ tokenId: t.tokenId, text: t.text })), captionMode: "pages", forbidPatterns: forbiddenPatternsFor(arc.beats.map((b) => b.pattern), i) });
    got = d.choice.pattern; attempts = d.attempts; judge = d.judge ? `${d.judge.score}/5` : "n/a";
    used.push(got);
    const value = { version: "2.0", sceneId: `live-${i + 1}`, voiceAssetId: vid, styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas, beat: { index: 1, startTokenId: tokens[0].tokenId, endTokenId: tokens[tokens.length - 1].tokenId, vo: c.vo }, background: { color: "bg", pattern: "dots", driftPct: 2 }, elements: d.elements };
    const r = commitStoryboard({ value, bible, voice, metrics, alignmentSource: "whisper" });
    lint = r.status;
    if (r.status !== "PASS") note = r.issues.filter((x) => x.level === "error").map((x) => `${x.path}: ${x.message}`).join("; ").slice(0, 160);
    await writeFile(path.join(outDir, `beat-${String(i + 1).padStart(2, "0")}.json`), JSON.stringify({ vo: c.vo, choice: d.choice, judge: d.judge, storyboard: r.storyboard }, null, 2));
    if (got === "scene") note ||= JSON.stringify(d.choice.slots).slice(0, 220);
    if (stills && got === "scene" && r.status === "PASS") {
      const durationInFrames = Math.ceil(((250 + words.length * 340 + 1600) / 1000) * 30);
      await renderCompositionStill({ compositionId: "StoryboardScene", inputProps: { storyboard: r.storyboard, wordTimings: tokens.map((t) => ({ word: t.text, startMs: t.startMs, endMs: t.endMs })), brandAccent: null, durationInFrames }, output: path.join(outDir, `beat-${String(i + 1).padStart(2, "0")}.png`), frame: durationInFrames - 2 });
    }
  } catch (e) { note = (e instanceof Error ? e.message : String(e)).slice(0, 200); used.push("statement"); }
  rows.push({ i: i + 1, expect: c.expect, got, arc: arc.beats[i]?.pattern ?? "-", lint, judge, attempts, note });
  console.log(`beat ${i + 1} [harap ${c.expect}] arc=${arc.beats[i]?.pattern} → ${got} | lint ${lint} | juri ${judge} | coba ${attempts}${note ? `\n   ${note}` : ""}`);
}
const hit = rows.filter((r) => r.expect === "scene" && r.got === "scene").length;
const falsePos = rows.filter((r) => r.expect === "other" && r.got === "scene").length;
const pass = rows.filter((r) => r.lint === "PASS").length;
console.log(`\nscene dipilih di beat perubahan: ${hit}/${rows.filter((r) => r.expect === "scene").length} | scene salah pakai di kontrol: ${falsePos}/${rows.filter((r) => r.expect === "other").length} | lint PASS ${pass}/${rows.length} | panggilan LLM ${calls}`);
console.log("token per prompt:", JSON.stringify(usage));
// --tag=x: simpan ringkasan terpisah (uji variasi antar-run tanpa saling menimpa)
await writeFile(path.join(outDir, "summary.json"), JSON.stringify({ model, scene: process.env.STORYBOARD_SCENE, rows, hit, falsePos, pass, calls, usage }, null, 2));
