import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { StyleBibleSchema, VoiceAssetSchema } from "../core/storyboard/schema.js";
import { commitStoryboard } from "../core/storyboard/commit.js";
import { createFontkitMetrics, loadStoryboardFonts } from "../core/storyboard/font-metrics.js";
import { existsSync } from "node:fs";
import { heroLoopTransform } from "../remotion/src/storyboard/Hero.js";
import { HERO_ICONS, HERO_ICON_VIEWBOX } from "../core/storyboard/hero-icons.js";
import { sanitizeIconBody, HERO_ICON_NAMES } from "./vendor-hero-icons.js";
import { PatternChoiceSchema, buildPattern, choiceIntegrityIssue, type PatternChoice } from "../core/storyboard/patterns.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const json = async (p: string) => JSON.parse(await readFile(path.join(root, p), "utf8"));
const bible = StyleBibleSchema.parse(await json("core/storyboard/style-bible.example.json"));
const voice = VoiceAssetSchema.parse(await json("core/storyboard/voice-tokens.example.json"));
await loadStoryboardFonts(bible);
const metrics = createFontkitMetrics(bible);

const cases: Array<{ name: string; range: [number, number]; choice: PatternChoice; hero?: { icon: string; sizePx?: number } }> = [
  { name: "chat-demo", range: [0, 5], choice: { pattern: "chat-demo", slots: { heading: { text: "Bongkar Video Bot", accent: ["Video Bot"] }, chat: { title: "Bongkar Video Bot", subtitle: "bot" }, messages: [{ side: "out", text: "/start", time: "12.01" }, { side: "in", text: "Halo! Kirim video referensi, nanti aku bongkar jadi prompt per segmen." }], button: "MULAI" } } },
  { name: "chat-demo-video", range: [14, 18], choice: { pattern: "chat-demo", slots: { heading: { text: "Kirim video referensi", accent: ["video"] }, chat: { title: "Bongkar Video Bot" }, messages: [{ side: "out", video: "0:28", time: "12.03" }] } } },
  { name: "compare-cards", range: [6, 13], choice: { pattern: "compare-cards", slots: { heading: { text: "sering meleset?", accent: ["meleset?"] }, left: { title: "Referensi", mono: [], bars: 5 }, right: { title: "Hasil AI", mono: [], bars: 5, emphasis: true }, link: false, stamp: { text: "nebak-nebak", tone: "note" } } } },
  { name: "compare-ok", range: [43, 48], choice: { pattern: "compare-cards", slots: { heading: { text: "Hasilnya lebih dekat", accent: ["dekat"] }, left: { title: "Referensi", mono: [], bars: 5 }, right: { title: "Hasil", mono: [], bars: 5, emphasis: false }, link: false, stamp: { text: "lebih dekat ✓", subtext: "bukan hasil identik", tone: "ok" } } } },
  { name: "step-strip", range: [19, 22], choice: { pattern: "step-strip", slots: { heading: { text: "jadi segmen", accent: ["segmen"] }, steps: ["01", "02", "03", "04"], result: { title: "SEG 01", mono: ["prompt per segmen"] } } } },
  { name: "flow-cards", range: [23, 30], choice: { pattern: "flow-cards", slots: { heading: { text: "Pilih replikasi", accent: ["replikasi"] }, nodes: [{ title: "Segmen", mono: ["SEG 01-04"] }, { title: "Replikasi", mono: [] }, { title: "prompts.json", mono: ["\"prompt\": \"...\""] }] } } },
  { name: "handoff", range: [31, 36], choice: { pattern: "handoff", slots: { heading: { text: "Tips: bawa ke Google Flow", accent: ["Google Flow"] }, tip: "tip: pindahin prompt", target: { title: "Google Flow", mono: ["tempel prompt di sini|"] }, source: { title: "prompts.json", mono: ["tempel (Ctrl+V)"] } } } },
  { name: "compare-link", range: [37, 42], choice: { pattern: "compare-cards", slots: { heading: { text: "Screenshot frame terakhir", accent: ["Screenshot"] }, left: { title: "Klip 1", mono: [], bars: 4 }, right: { title: "Klip 2", mono: ["frame awal = SS"], bars: 0, emphasis: false }, link: true, stamp: { text: "SS", tone: "note" } } } },
  { name: "cta", range: [49, 53], choice: { pattern: "cta", slots: { heading: { text: "Coba sekarang", accent: ["sekarang"] }, handle: "@BongkarVideoBot", button: "Coba sekarang →", disclaimer: "Hasil lebih dekat ke pola referensi, tidak dijamin identik." } } },
  { name: "statement", range: [6, 13], choice: { pattern: "statement", slots: { heading: { text: "Jangan salah paham", accent: [] }, card: { title: "Asumsi keliru", mono: ["input ≠ output"] }, sticker: { text: "BONGKAR", variant: "stamp" } } } },
  { name: "statement-hero", hero: { icon: "ph:magnet" }, range: [6, 13], choice: { pattern: "statement", slots: { heading: { text: "Bikin pelanggan balik lagi", accent: ["balik"] }, card: { title: "Tarik pelanggan", mono: ["chat hari ke-5"] }, sticker: { text: "BALIK", variant: "stamp" } } } },
  { name: "statement-hero-stat", hero: { icon: "ph:coins" }, range: [6, 13], choice: { pattern: "statement", slots: { heading: { text: "Prompt per segmen", accent: ["segmen"] }, card: { title: "Hasil", mono: [] }, stat: "939 token" } } },
  { name: "statement-stat", range: [6, 13], choice: { pattern: "statement", slots: { heading: { text: "Prompt per segmen", accent: ["segmen"] }, card: { title: "Hasil", mono: [] }, stat: "939 token" } } },
];

let failed = 0;
for (const c of cases) {
  const choice = PatternChoiceSchema.parse(c.choice);
  const toks = voice.tokens.filter((t) => t.index >= c.range[0] && t.index <= c.range[1]);
  const elements = buildPattern(choice, { tokens: toks, tagText: "BOT TELEGRAM", ...(c.hero ? { hero: c.hero } : {}) });
  const value = {
    version: "2.0", sceneId: `pattern-${c.name}`, voiceAssetId: "vo1", styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas,
    beat: { index: 1, startTokenId: toks[0].tokenId, endTokenId: toks[toks.length - 1].tokenId, vo: toks.map((t) => t.text).join(" ") },
    background: { color: "bg", pattern: "dots", driftPct: 2 }, elements,
  };
  const r = commitStoryboard({ value, bible, voice, metrics, alignmentSource: "heuristic" });
  const errs = r.issues.filter((i) => i.level === "error");
  console.log(`${r.status === "PASS" ? "ok  " : "FAIL"} ${c.name}${errs.length ? " — " + errs.map((e) => `${e.path}: ${e.message}`).join("; ") : ""}${r.reason ? " [" + r.reason + "]" : ""}`);
  if (r.status !== "PASS") failed++;
}
assert.equal(failed, 0, `${failed} pola gagal lint/resolver`);
// LLM tidak boleh menyelundupkan field di luar slot
assert.throws(() => PatternChoiceSchema.parse({ pattern: "cta", slots: { heading: { text: "x", accent: [] }, handle: "@a", button: "b", x: 100 } }));
console.log("patterns: PASS");

// ── hero (ikon SVG besar): skema tertutup + lint 1 hero/beat ──
{
  const toks = voice.tokens.filter((t) => t.index >= 6 && t.index <= 13);
  const choice = PatternChoiceSchema.parse(cases.find((c) => c.name === "statement-hero")!.choice);
  const wrap = (elements: unknown[]) => ({
    version: "2.0", sceneId: "hero-neg", voiceAssetId: "vo1", styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas,
    beat: { index: 1, startTokenId: toks[0].tokenId, endTokenId: toks[toks.length - 1].tokenId, vo: toks.map((t) => t.text).join(" ") },
    background: { color: "bg", pattern: "dots", driftPct: 2 }, elements,
  });
  const run = (elements: unknown[]) => commitStoryboard({ value: wrap(elements), bible, voice, metrics, alignmentSource: "heuristic" });
  const els = buildPattern(choice, { tokens: toks, hero: { icon: "ph:magnet" } }) as Array<Record<string, any>>;
  const ok1 = run(els);
  assert.equal(ok1.status, "PASS", "statement + hero harus PASS");
  const hero = (ok1 as any).storyboard?.elements?.find((e: any) => e.type === "hero") ?? null;
  if (hero) {
    assert.equal(hero.resolved.width, 260, "hero 260 px persegi (ada stiker)");
    assert.equal(hero.resolved.width, hero.resolved.height);
    assert.ok(hero.resolved.y + hero.resolved.height <= bible.canvas.height, "hero di dalam kanvas");
  }
  const unknown = structuredClone(els); unknown.find((e) => e.type === "hero")!.icon = "ph:tidak-ada";
  assert.notEqual(run(unknown).status, "PASS", "ikon di luar daftar tertutup harus ditolak");
  const four = structuredClone(els); for (let i = 0; i < 3; i++) four.push({ ...structuredClone(four.find((e) => e.type === "hero")!), id: `hero-x${i}` });
  assert.notEqual(run(four).status, "PASS", "empat hero per beat harus ditolak (HERO_GANDA)");
  const huge = structuredClone(els); huge.find((e) => e.type === "hero")!.sizePx = 1200;
  assert.notEqual(run(huge).status, "PASS", "hero > 760 px harus ditolak");
  // ikon vendor: lengkap, lolos allowlist SVG, LICENSE ikut tersimpan
  assert.equal(Object.keys(HERO_ICONS).length, HERO_ICON_NAMES.length, "semua ikon katalog tervendor");
  for (const [id, body] of Object.entries(HERO_ICONS)) {
    sanitizeIconBody(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${HERO_ICON_VIEWBOX}" fill="currentColor">${body}</svg>`);
    assert.ok(id.startsWith("ph:"), id);
  }
  assert.ok(existsSync(path.join(root, "assets/icons/phosphor/LICENSE")), "LICENSE phosphor ikut disimpan");
  assert.throws(() => sanitizeIconBody('<svg viewBox="0 0 256 256"><script>x</script></svg>'), /tag tak diizinkan/);
  assert.throws(() => sanitizeIconBody('<svg viewBox="0 0 256 256"><path onclick="x" d="M0 0"/></svg>'), /atribut/);
  console.log("hero: PASS");

  // ── icon-scene: adegan ikon bertahap (1-3 lapisan) + kata kunci kecil ──
  {
    const w = (i: number) => toks[Math.min(i, toks.length - 1)].text ?? "";
    const mk = (n: number) => PatternChoiceSchema.parse({ pattern: "icon-scene", slots: { layers: [
      { icon: "magnet", word: w(1), label: w(1), loop: "bob" },
      { icon: "heart-break", word: w(3), label: w(3), problem: true },
      { icon: "clock", word: w(5), loop: "spin" },
    ].slice(0, n) } });
    for (const n of [1, 2, 3]) {
      const choice = mk(n);
      const els = buildPattern(choice, { tokens: toks, captionMode: "pages" }) as Array<Record<string, any>>;
      const r = run(els);
      assert.equal(r.status, "PASS", `icon-scene ${n} lapisan harus PASS: ${r.issues.filter((i) => i.level === "error").map((i) => i.message).join("; ")}`);
      assert.equal(els.filter((e) => e.type === "hero").length, n);
      assert.ok(els.every((e) => e.type !== "heading" && e.type !== "card"), "tanpa judul dan kartu");
      const heroes = els.filter((e) => e.type === "hero");
      assert.equal(heroes[0].enter.at.tokenId, toks[0].tokenId, "lapisan pertama muncul di awal beat");
      if (n > 1) assert.notEqual(heroes[1].enter.at.tokenId, toks[0].tokenId, "lapisan berikutnya mengikuti kata pemicunya");
      if (n === 2) assert.equal(heroes[1].color, "accent", "ikon masalah berwarna aksen");
    }
    assert.throws(() => PatternChoiceSchema.parse({ pattern: "icon-scene", slots: { layers: [{ icon: "ikon-karangan", word: "x" }] } }), /daftar tertutup/);
    assert.throws(() => PatternChoiceSchema.parse({ pattern: "icon-scene", slots: { layers: [] } }));
    // kurasi: ikon harus dari kandidat metafora beat (katalog config/visual-metaphors.json)
    const VO = "Pelanggan laundry ramai awal bulan terus menghilang ke laundry sebelah";
    const sc = (layers: unknown[]) => PatternChoiceSchema.parse({ pattern: "icon-scene", slots: { layers } });
    assert.equal(choiceIntegrityIssue(sc([{ icon: "users", word: "Pelanggan" }, { icon: "heart-break", word: "menghilang", problem: true }, { icon: "storefront", word: "laundry" }]), VO), null, "ikon kandidat + kata ada di VO lolos");
    assert.match(String(choiceIntegrityIssue(sc([{ icon: "rocket-launch", word: "Pelanggan" }]), VO)), /bukan kandidat metafora/);
    assert.match(String(choiceIntegrityIssue(sc([{ icon: "users", word: "Pelanggan" }]), "Penting bagi masa depan bisnis kita bersama")), /tidak ada kandidat|tidak ada di VO/);
    assert.match(String(choiceIntegrityIssue(sc([{ icon: "users", word: "kata-yang-tidak-ada" }]), VO)), /tidak ada di VO/);
    assert.match(String(choiceIntegrityIssue(sc([{ icon: "users", word: "Pelanggan" }, { icon: "users", word: "laundry" }]), VO)), /ganda/);
    // gerak berulang: fungsi murni dari frame (deterministik), diam saat settled, hanya transform
    for (const loop of ["spin", "bob", "pulse"] as const) {
      assert.equal(heroLoopTransform(loop, 37, 30, false), heroLoopTransform(loop, 37, 30, false), `${loop} deterministik`);
      assert.notEqual(heroLoopTransform(loop, 10, 30, false), heroLoopTransform(loop, 25, 30, false), `${loop} bergerak antar frame`);
      assert.equal(heroLoopTransform(loop, 37, 30, true), undefined, `${loop} diam saat settled`);
      assert.match(String(heroLoopTransform(loop, 37, 30, false)), /^(?:rotate|translateY|scale)[(]/, "hanya transform");
    }
    assert.equal(heroLoopTransform("none", 37, 30, false), undefined);
    console.log("icon-scene: PASS");
  }
}

// ── gerbang gerak (G11): lint harus menolak pemakaian preset yang salah ──
{
  const toks = voice.tokens.filter((t) => t.index >= 49 && t.index <= 53);
  const base = buildPattern(PatternChoiceSchema.parse(cases.find((c) => c.name === "cta")!.choice), { tokens: toks });
  const wrap = (elements: unknown[]) => ({
    version: "2.0", sceneId: "motion-neg", voiceAssetId: "vo1", styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas,
    beat: { index: 1, startTokenId: toks[0].tokenId, endTokenId: toks[toks.length - 1].tokenId, vo: toks.map((t) => t.text).join(" ") },
    background: { color: "bg", pattern: "dots", driftPct: 2 }, elements,
  });
  const run = (elements: unknown[]) => commitStoryboard({ value: wrap(elements), bible, voice, metrics, alignmentSource: "heuristic" });
  assert.equal(run(base).status, "PASS", "baseline CTA harus PASS");
  const clone = () => structuredClone(base) as Array<Record<string, any>>;
  const wrongTarget = clone();
  wrongTarget.find((e) => e.type === "card")!.enter = { preset: "wordStagger", durationMs: 620, at: { tokenId: toks[0].tokenId } };
  assert.notEqual(run(wrongTarget).status, "PASS", "wordStagger pada card harus ditolak");
  const twoSweeps = clone();
  const btn = twoSweeps.find((e) => e.type === "button")!;
  btn.actions = [...(btn.actions ?? []), { preset: "lightSweep", durationMs: 1500, at: { tokenId: toks[1].tokenId } }];
  assert.notEqual(run(twoSweeps).status, "PASS", "lightSweep ×2 harus ditolak");
  const countNoDigit = clone();
  const disc = countNoDigit.find((e) => e.id === "disclaimer")!;
  disc.enter = { preset: "countUp", durationMs: 1650, at: { tokenId: toks[0].tokenId } };
  assert.notEqual(run(countNoDigit).status, "PASS", "countUp tanpa angka harus ditolak");
  console.log("lint gerak: PASS");
}
