/**
 * Scene Composer (pola `scene`): integritas, builder, resolver, lint — tanpa LLM/render.
 *   npx tsx scripts/test-scene.ts
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { StyleBibleSchema, VoiceAssetSchema } from "../core/storyboard/schema.js";
import { commitStoryboard } from "../core/storyboard/commit.js";
import { createFontkitMetrics, loadStoryboardFonts } from "../core/storyboard/font-metrics.js";
import { PatternChoiceSchema, buildPattern, choiceIntegrityIssue, patternCatalogForPrompt } from "../core/storyboard/patterns.js";
import { findPhrase, sceneVocabularyForPrompt, type SceneSlots } from "../core/storyboard/scene.js";
import { PROP_KINDS, SCENE_EVENTS, EVENT_ACTION, displayNumber, withDisplayNumber } from "../core/storyboard/props.js";
import { loadMotionCatalog } from "../core/motion/preset-schema.js";
import { SCENE_CASES } from "./fixtures/scene-cases.js";
import { SCENE_GALLERY } from "./fixtures/scene-gallery.js";
import { enforceArcVariety, forbiddenPatternsFor, patternVariety } from "../core/storyboard/variety.js";
import { renderTemplate } from "../core/orchestrator/run-agent.js";
const ALL_CASES = [...SCENE_CASES, ...SCENE_GALLERY];

let n = 0;
const ok = (cond: unknown, msg: string) => { assert.ok(cond, msg); n++; };

/* angka tampilan */
ok(displayNumber("Rp50 ribu") === 50 && displayNumber("Rp50.000") === 50000 && displayNumber("15 menit") === 15, "displayNumber");
ok(withDisplayNumber("Rp50.000", 76000) === "Rp76.000" && withDisplayNumber("Rp50 ribu", 76.4) === "Rp76 ribu", "withDisplayNumber mempertahankan format");

/* pencocokan frasa VO */
const toks = "Harga produknya Rp50 ribu, tapi pas checkout jadi Rp90 ribu.".split(" ");
ok(findPhrase(toks, "Rp90") === 8 && findPhrase(toks, "50") === 2 && findPhrase(toks, "pas checkout") === 5 && findPhrase(toks, "gratis") === -1, "findPhrase");

/* setiap kejadian (selain appear/replace) punya preset katalog yang berlaku untuk prop */
const catalog = new Map(loadMotionCatalog().presets.map((p) => [p.id, p]));
for (const e of SCENE_EVENTS) {
  if (e === "appear" || e === "replace") continue;
  const p = catalog.get(EVENT_ACTION[e].preset);
  ok(p && (p.targets as string[]).some((t) => t === "prop" || t === "*"), `preset ${EVENT_ACTION[e].preset} untuk ${e} ada & berlaku pada prop`);
}

/* prompt: scene tersembunyi kecuali diminta; kosakata memuat semua benda */
ok(!patternCatalogForPrompt().includes("- scene:") && patternCatalogForPrompt({ scene: true }).includes("- scene:"), "katalog prompt: scene hanya bila diaktifkan");
const vocab = sceneVocabularyForPrompt();
ok(PROP_KINDS.every((k) => vocab.includes(`- ${k}:`)), "kosakata prompt memuat semua benda");

/* integritas: kasus valid lolos, pelanggaran ditolak dengan alasan */
const base = SCENE_CASES[0];
const parse = (slots: unknown) => PatternChoiceSchema.parse({ pattern: "scene", slots });
const reject = (mut: (s: SceneSlots) => void, expect: RegExp, label: string) => {
  const s = structuredClone(base.choice.slots) as unknown as SceneSlots;
  mut(s);
  const issue = choiceIntegrityIssue(parse(s), base.vo);
  ok(issue && expect.test(issue), `${label}: ${issue}`);
};
for (const c of ALL_CASES) ok(choiceIntegrityIssue(PatternChoiceSchema.parse(c.choice), c.vo) === null, `${c.name} lolos integritas`);
reject((s) => { s.objects[1].text = "Rp120 ribu"; }, /tidak diucapkan/, "angka karangan ditolak");
reject((s) => { s.events[0].word = "gratis"; }, /tidak diucapkan di VO/, "kata pemicu di luar VO ditolak");
reject((s) => { s.events[5] = { word: "harga", do: "tick", target: "lama" }; }, /tidak berlaku/, "kejadian tidak cocok dengan benda ditolak");
reject((s) => { s.formation = "pair"; }, /replace hanya untuk formasi swap/, "replace di luar swap ditolak");
reject((s) => { s.events = s.events.filter((e) => e.do !== "replace"); }, /wajib 1 kejadian replace/, "swap tanpa replace ditolak");
reject((s) => { s.events[5] = { word: "harga", do: "stamp", target: "lama" }; }, /stamp wajib/, "stamp tanpa teks ditolak");
reject((s) => { s.events[5] = { word: "Harga", do: "strike", target: "lama" }; }, /dipakai 2×/, "kejadian ganda pada benda ditolak");
{
  const c2 = SCENE_CASES[1];
  const s = structuredClone(c2.choice.slots) as unknown as SceneSlots;
  s.events = s.events.filter((e) => e.do !== "moveTo");
  const issue = choiceIntegrityIssue(parse(s), c2.vo);
  ok(issue && /moveTo/.test(issue), `journey tanpa moveTo ditolak: ${issue}`);
  const s2 = structuredClone(c2.choice.slots) as unknown as SceneSlots;
  s2.events = s2.events.map((e) => (e.do === "tick" ? { ...e, value: undefined } : e));
  ok(/tick pada chat wajib/.test(choiceIntegrityIssue(parse(s2), c2.vo) ?? ""), "tick chat tanpa lama menunggu ditolak");
}

/* builder + resolver + lint: kedua kasus PASS dan geometri masuk akal */
const bible = StyleBibleSchema.parse(JSON.parse(await readFile("core/storyboard/style-bible.example.json", "utf8")));
await loadStoryboardFonts(bible);
const metrics = createFontkitMetrics(bible);
for (const captionMode of ["pages", "bar"] as const) {
  for (const c of ALL_CASES) {
    const words = c.vo.split(" ");
    const tokens = words.map((w, i) => ({ tokenId: `vo0:t${i}`, index: i, text: w, startMs: 250 + i * 340, endMs: 250 + i * 340 + 300 }));
    const voice = VoiceAssetSchema.parse({ voiceAssetId: "vo0", tokens });
    const elements = buildPattern(PatternChoiceSchema.parse(c.choice), { tokens, captionMode });
    const value = { version: "2.0", sceneId: "v-1", voiceAssetId: "vo0", styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas, beat: { index: 1, startTokenId: tokens[0].tokenId, endTokenId: tokens[tokens.length - 1].tokenId, vo: c.vo }, background: { color: "bg", pattern: "dots", driftPct: 2 }, elements };
    const r = commitStoryboard({ value, bible, voice, metrics, alignmentSource: "whisper" });
    ok(r.status === "PASS", `${c.name} (${captionMode}) commit PASS: ${r.issues.filter((i) => i.level === "error").map((i) => `${i.path} ${i.message}`).join("; ")}`);
    if (r.status !== "PASS") continue;
    const props = r.storyboard.elements.filter((e) => e.type === "prop");
    if (c.name.startsWith("kasus1")) {
      const lama = props.find((e) => e.id === "p-lama")!, baru = props.find((e) => e.id === "p-baru")!;
      ok(lama.resolved!.x === baru.resolved!.x && lama.resolved!.y === baru.resolved!.y, "swap: harga baru di tempat harga lama");
      ok(baru.type === "prop" && baru.countFrom === 50 && baru.values.was === "Rp50 ribu", "harga baru menghitung dari 50 dan menampilkan harga coret");
      ok(lama.actions.some((a) => a.preset === "exit") && lama.actions.some((a) => a.target === "strike"), "harga lama dicoret lalu keluar");
    } else if (c.name.startsWith("kasus2")) {
      const buyer = props.find((e) => e.id === "p-pembeli")!, dest = props.find((e) => e.id === "p-sebelah")!;
      const tr = buyer.resolved!.travel!;
      ok(tr && Math.abs(buyer.resolved!.x + buyer.resolved!.width / 2 + tr.dx - (dest.resolved!.x + dest.resolved!.width / 2)) <= 1, "moveTo: pelaku berakhir di tengah tempat tujuan");
      ok(buyer.type === "prop" && buyer.values.mood === "sad" && buyer.values.mood2 === "happy", "mood 2×: kecewa lalu senang");
    }
  }
}
/* T4 live: stack 3 benda tinggi (chat+kalender+pembeli) dipadatkan otomatis agar tidak menimpa band caption */
{
  const vo = "Chat masuk hari Senin, baru dibalas hari Kamis, pembelinya sudah pergi.";
  const slots = { heading: { text: "Respon chat terlalu lama", accent: ["lama"] }, formation: "stack", objects: [{ id: "chat", kind: "chat", text: "Chat Masuk", messages: [{ side: "in", text: "Kak, masih ready?" }] }, { id: "hari", kind: "calendar", text: "Senin" }, { id: "pembeli", kind: "buyer", label: "Pembeli" }], events: [{ word: "Chat", do: "appear", target: "chat" }, { word: "Senin", do: "appear", target: "hari" }, { word: "Kamis", do: "skip", target: "hari", value: "Kamis" }, { word: "dibalas", do: "reply", target: "chat", value: "Iya ready kak" }, { word: "pembelinya", do: "mood", target: "pembeli", value: "kecewa" }, { word: "pergi", do: "disappear", target: "pembeli" }] };
  const choice = parse(slots);
  ok(choiceIntegrityIssue(choice, vo) === null, "stack tinggi lolos integritas setelah pemadatan");
  const words = vo.split(" ");
  const tokens = words.map((w, i) => ({ tokenId: `vo0:t${i}`, index: i, text: w, startMs: 250 + i * 340, endMs: 250 + i * 340 + 300 }));
  const value = { version: "2.0", sceneId: "v-1", voiceAssetId: "vo0", styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas, beat: { index: 1, startTokenId: tokens[0].tokenId, endTokenId: tokens[tokens.length - 1].tokenId, vo }, background: { color: "bg", pattern: "dots", driftPct: 2 }, elements: buildPattern(choice, { tokens, captionMode: "pages" }) };
  const r = commitStoryboard({ value, bible, voice: VoiceAssetSchema.parse({ voiceAssetId: "vo0", tokens }), metrics, alignmentSource: "whisper" });
  ok(r.status === "PASS", `stack dipadatkan → commit PASS: ${r.issues.filter((i) => i.level === "error").map((i) => i.message).join("; ")}`);
  // 4 benda tinggi bertumpuk tidak muat sama sekali → ditolak dengan kritik (bukan gagal di resolver)
  const rows = [1, 2, 3, 4].map(() => ({ label: "x", value: "y" }));
  const tall = { formation: "pair", objects: [{ id: "a", kind: "chat", text: "A", messages: [{ side: "out", text: "p" }, { side: "out", text: "q" }] }, { id: "b", kind: "store", text: "B" }, { id: "c", kind: "receipt", text: "Rp50 ribu", rows }], events: [{ word: "Chat", do: "reply", target: "a", value: "ok" }, { word: "masuk", do: "unread", target: "a" }] };
  ok(/terlalu tinggi/.test(choiceIntegrityIssue(parse(tall), "Chat masuk Rp50 ribu") ?? ""), "adegan yang tidak muat ditolak dengan kritik");
}
// Mode STORYBOARD_SCENE=primary: scene tanpa batas & boleh berturut-turut; bawaan tidak berubah.
{
  const arc = ["scene", "scene", "scene", "scene", "scene", "checklist", "scene", "cta"] as const;
  const prev = process.env.STORYBOARD_SCENE;
  process.env.STORYBOARD_SCENE = "mixed";
  const dflt = enforceArcVariety([...arc]);
  ok(dflt.filter((p) => p === "scene").length <= 3 && dflt.every((p, i) => i === 0 || p !== dflt[i - 1] || p === "cta"), "mixed: scene maks 3 & tidak berturut-turut");
  process.env.STORYBOARD_SCENE = "";
  ok(JSON.stringify(enforceArcVariety([...arc])) === JSON.stringify(arc), "bawaan (kosong) = primary");
  process.env.STORYBOARD_SCENE = "primary";
  ok(JSON.stringify(enforceArcVariety([...arc])) === JSON.stringify(arc), "primary: arc scene beruntun dipertahankan");
  ok(!forbiddenPatternsFor([...arc], 1).includes("scene"), "primary: scene tidak dilarang di beat bertetangga");
  ok(patternVariety([...arc]).warnings.length === 0, "primary: tanpa peringatan variasi untuk scene beruntun");
  process.env.STORYBOARD_SCENE = prev;
  for (const name of ["storyboard-arc-v4", "storyboard-composition-v6"]) {
    const t = await readFile(`config/prompts/production.${name}.txt`, "utf8");
    ok(!renderTemplate(t, {}).includes("MODE UTAMA") && renderTemplate(t, { scenePrimary: true }).includes("MODE UTAMA"), `${name}: blok MODE UTAMA hanya muncul di primary`);
  }
}
console.log(`scene composer: ${n} cek — PASS`);
