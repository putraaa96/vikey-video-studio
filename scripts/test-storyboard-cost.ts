/**
 * Fase 4 — concept+composition gabungan + judge bersyarat.
 *   npx tsx scripts/test-storyboard-cost.ts   (murni, LLM palsu)
 *
 * Memastikan panggilan LLM per beat turun: path aman = 1 panggilan (tanpa
 * juri); pola berisiko (statement/screen-demo) = 2; retry = juri ikut;
 * mode always/off dapat diubah via env untuk A/B.
 */
import assert from "node:assert/strict";
import { directBeatCombined, judgeMode, storyboardCombinedEnabled, ArcSchema, JudgeSchema, CombinedChoiceSchema, type Llm } from "../core/storyboard/direct.js";
import type { CombinedChoice } from "../core/storyboard/direct.js";
import { loadPromptTemplate, renderTemplate } from "../core/orchestrator/run-agent.js";
import { mockGenerate } from "../providers/common/mock-generator.js";

let passed = 0;
const ok = (label: string) => { passed++; console.log(`   [PASSED] ${label}`); };

const tokens = Array.from({ length: 5 }, (_, i) => ({ tokenId: `vo1:t${i}`, text: `kata${i}` }));

const concept = {
  noun: "konten", verb: "lewat", metaphor: "pengunjung lewat tanpa membeli",
  keywordTokenId: "vo1:t2", stickerMoment: null,
};
const checklist: CombinedChoice = { concept, choice: { pattern: "checklist", slots: { heading: { text: "Tiga langkah jelas", accent: ["langkah"] }, items: ["langkah satu", "langkah dua", "langkah tiga"] } } };
const statement: CombinedChoice = { concept, choice: { pattern: "statement", slots: { heading: { text: "Angka utama", accent: ["Angka"] }, card: { title: "Konten ramai", mono: ["trafik"] } } } };
const chat: CombinedChoice = { concept, choice: { pattern: "chat-demo", slots: { heading: { text: "Kirim video", accent: ["video"] }, chat: { title: "Bot" }, messages: [{ side: "out", text: "ini videonya", time: "10:00" }], button: "MULAI" } } };

function fakeLlm(responses: Array<"checklist" | "statement" | "chat">, judge: { score: number } | null, calls: { n: number; judge: number }) {
  let i = 0;
  const llm: Llm = async (promptName) => {
    calls.n++;
    if (promptName === "storyboard-judge-v1") {
      calls.judge++;
      return { score: judge?.score ?? 5, understandableWithoutAudio: true, issues: [], fix: "" } as never;
    }
    const pick = responses[Math.min(i, responses.length - 1)];
    i++;
    const body = pick === "statement" ? statement : pick === "chat" ? chat : checklist;
    return JSON.parse(JSON.stringify(body)) as never;
  };
  return llm;
}

const input = { beat: "Konten ramai tapi yang beli cuma dua.", summary: "uji", beatNumber: 2, beatTotal: 5, tokens, previousPatterns: [] } as const;

function withEnv<T>(env: Record<string, string | undefined>, fn: () => T): T {
  const saved: Record<string, string | undefined> = {};
  for (const k of Object.keys(env)) { saved[k] = process.env[k]; if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]!; }
  try { return fn(); } finally { for (const k of Object.keys(env)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]!; } }
}

// 1) default: combined ON, judge conditional
assert.equal(storyboardCombinedEnabled(), true);
assert.equal(judgeMode(), "conditional");
ok("default env: combined=on, judge=conditional");

// 2) path aman (checklist) -> 1 panggilan, tanpa juri, accepted
{
  const calls = { n: 0, judge: 0 };
  const r = await directBeatCombined(fakeLlm(["checklist"], null, calls), { ...input });
  assert.equal(calls.n, 1, `calls=${calls.n}`);
  assert.equal(calls.judge, 0);
  assert.equal(r.accepted, true);
  assert.equal(r.choice.pattern, "checklist");
  assert.equal(r.concept.noun, "konten");
  assert.ok(r.elements.length >= 2);
  ok("path aman: 1 panggilan/beat tanpa juri");
}
// 3) statement (pola berisiko) -> juri dipanggil (2 panggilan)
{
  const calls = { n: 0, judge: 0 };
  const r = await directBeatCombined(fakeLlm(["statement"], { score: 5 }, calls), { ...input });
  assert.equal(calls.n, 2);
  assert.equal(calls.judge, 1);
  assert.equal(r.accepted, true);
  ok("statement -> juri bersyarat dipanggil (2 panggilan)");
}
// 4) STORYBOARD_JUDGE=off -> statement tanpa juri
{
  const calls = { n: 0, judge: 0 };
  const r = withEnv({ STORYBOARD_JUDGE: "off" }, () => null) as never;
  void r;
  process.env.STORYBOARD_JUDGE = "off";
  try {
    const res = await directBeatCombined(fakeLlm(["statement"], { score: 5 }, calls), { ...input });
    assert.equal(calls.n, 1);
    assert.equal(calls.judge, 0);
    assert.equal(res.accepted, true);
  } finally { delete process.env.STORYBOARD_JUDGE; }
  ok("judge=off: statement tanpa juri (1 panggilan)");
}
// 5) STORYBOARD_JUDGE=always -> checklist pun dinilai
{
  const calls = { n: 0, judge: 0 };
  process.env.STORYBOARD_JUDGE = "always";
  try {
    const res = await directBeatCombined(fakeLlm(["checklist"], { score: 5 }, calls), { ...input });
    assert.equal(calls.n, 2);
    assert.equal(calls.judge, 1);
    assert.equal(res.accepted, true);
  } finally { delete process.env.STORYBOARD_JUDGE; }
  ok("judge=always: checklist dinilai (perilaku lama utk A/B)");
}
// 6) pola dilarang -> retry percobaan 2 + juri ikut (3 panggilan)
{
  const calls = { n: 0, judge: 0 };
  const r = await directBeatCombined(fakeLlm(["statement", "chat"], { score: 5 }, calls), { ...input, forbidPatterns: ["statement"] });
  assert.equal(calls.n, 3, `calls=${calls.n}`);
  assert.equal(calls.judge, 1, "juri hanya di percobaan ke-2");
  assert.equal(r.choice.pattern, "chat-demo");
  ok("forbidPatterns: retry 1x + juri percobaan kedua (3 panggilan)");
}
// 7) juri memberi skor rendah -> rejected (accepted=false) meski sudah 2 attempt
{
  const calls = { n: 0, judge: 0 };
  const r = await directBeatCombined(fakeLlm(["statement"], { score: 2 }, calls), { ...input });
  assert.equal(r.accepted, false);
  assert.equal(r.attempts, 2);
  ok("juri skor rendah dua kali -> accepted=false (tanpa crash)");
}

// 8) mock generator nyata: prompt v3/arc/judge -> JSON valid sesuai skema
{
  const v3 = loadPromptTemplate("production", "storyboard-composition-v5");
  const prompt = renderTemplate(v3, {
    beat: "Konten ramai tapi yang beli cuma dua orang.", tokens, summary: "uji",
    catalog: "(katalog)", assets: "", beatNumber: 2, beatTotal: 5, role: "step", show: "-",
    suggestedPattern: "chat-demo", previousPatterns: "chat-demo", critique: "",
  });
  const gen = mockGenerate({ model: "mock", prompt, jsonMode: true });
  const parsed = CombinedChoiceSchema.parse(JSON.parse(gen.text));
  assert.ok(parsed.choice.pattern.length > 0);
  assert.ok(tokens.some((t) => t.tokenId === parsed.concept.keywordTokenId), "keywordTokenId harus dari daftar token");
  ok("mock generator: output composition-v3 valid (concept+choice)");

  const arcPrompt = renderTemplate(loadPromptTemplate("production", "storyboard-arc-v3"), {
    beats: "1. Hook kalimat.\n2. Narasi satu.\n3. Narasi dua.\n4. Narasi tiga.\n5. Cta ajakan.", total: 5, catalog: "(katalog)", assets: "",
  });
  const arc = ArcSchema.parse(JSON.parse(mockGenerate({ model: "mock", prompt: arcPrompt, jsonMode: true }).text));
  assert.equal(arc.beats.length, 5);
  assert.equal(arc.beats[4].pattern, "cta");
  ok("mock generator: output arc valid (5 beat, terakhir cta)");

  const judgePrompt = renderTemplate(loadPromptTemplate("production", "storyboard-judge-v1"), { beat: "b", role: "step", show: "s", pattern: "chat-demo", screen: "-x-" });
  const judge = JudgeSchema.parse(JSON.parse(mockGenerate({ model: "mock", prompt: judgePrompt, jsonMode: true }).text));
  assert.ok(judge.score >= 1 && judge.score <= 5);
  ok("mock generator: output judge valid");
}

// 9) coerse deterministik: accent/mono string tunggal -> array (tanpa retry LLM)
{
  const raw = {
    concept: { ...concept, keywordTokenId: "vo1:t1" },
    choice: { pattern: "chat-demo", slots: { heading: { text: "Kirim video", accent: "video" }, chat: { title: "Bot" }, messages: [{ side: "out", text: "ini videonya", time: "10:00" }] } },
  };
  const parsed = CombinedChoiceSchema.parse(JSON.parse(JSON.stringify(raw)));
  assert.deepEqual(parsed.choice.slots.heading.accent, ["video"]);
  ok("accent string tunggal -> coerse jadi array (schema tetap lolos)");
}

console.log(`=== Semua ${passed} kelompok uji storyboard gabungan lolos ===`);
process.exit(0);
