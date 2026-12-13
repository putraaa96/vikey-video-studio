import assert from "node:assert/strict";
import { loadPromptTemplate, renderTemplate } from "../core/orchestrator/run-agent.js";
import { mockGenerate } from "../providers/common/mock-generator.js";
import { defaultCtaFromTopic } from "../core/validator/schemas.js";

/**
 * Fase 1 — verifikasi offline alur CTA berbasis data TANPA DB/LLM:
 *  1. prompt script.v4 ada dan {{cta}} dirender sebagai instruksi keras;
 *  2. mock generator menuruti ctaInstruction (jalur offline konsisten);
 *  3. parseJobBrief: brief valid diterima, rusak -> null + alasan.
 */
import { parseJobBrief } from "../core/orchestrator/workflow-engine.js";

let passed = 0;
const ok = (l: string) => { passed++; console.log(`   [PASSED] ${l}`); };

async function main() {
  console.log("=== Uji offline: prompt v4 + mock CTA + parseJobBrief ===");

  // 1. Prompt v4 merender {{cta}}.
  const tpl = loadPromptTemplate("script", "v4");
  const cta = defaultCtaFromTopic("3 kesalahan iklan TikTok");
  const prompt = renderTemplate(tpl, {
    topic: "3 kesalahan iklan TikTok",
    angle: "angle", hooks: ["h"], keyPoints: ["k"], durationTarget: "auto", cta,
  });
  assert.ok(prompt.includes('"type":"save"') || prompt.includes('"type": "save"'), "ctaInstruction terender di prompt v4");
  assert.ok(prompt.includes("DILARANG KERAS menyebut promo"), "larangan promo/harga/ongkir/kode eksplisit");
  ok("script.v4: instruksi CTA keras terender (tanpa promo/harga/ongkir/kode)");

  // 2. Mock generator menuruti ctaInstruction.
  const mock = mockGenerate({ task: "script", prompt, jsonMode: true } as any);
  const mockOut = JSON.parse(mock.text);
  assert.equal(mockOut.cta, cta.text, "mock cta == instruksi CTA");
  ok(`mock generator menuruti CTA brief: "${mockOut.cta}"`);

  // 3. parseJobBrief.
  const good = parseJobBrief({ audience: "umum", singleMessage: "x", cta: { type: "save", text: "Simpan" } });
  assert.equal(good.brief?.cta.type, "save");
  const bad = parseJobBrief({ audience: 123 });
  assert.equal(bad.brief, null);
  assert.ok(bad.reason, "alasan tersedia untuk log");
  assert.equal(parseJobBrief(null).brief, null);
  ok("parseJobBrief: valid diterima; rusak/kosong -> null + alasan (job tidak gagal)");

  console.log(`\n=== Semua ${passed} kelompok uji offline lolos ===`);
}

main().catch((err) => {
  console.error("Uji offline CTA GAGAL:", err);
  process.exit(1);
});
