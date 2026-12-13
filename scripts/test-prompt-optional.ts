import assert from "node:assert/strict";
import { loadPromptTemplate, renderTemplate } from "../core/orchestrator/run-agent.js";
import { defaultCtaFromTopic } from "../core/validator/schemas.js";

/**
 * v1.9 — uji offline blok opsional prompt (TANPA DB/LLM):
 *  "kosong = prompt sama persis" (blok {{#audience}}/{{#singleMessage}} hilang
 *  total, tanpa label mentah), dan "diisi = blok masuk".
 */
let passed = 0;
const ok = (l: string) => { passed++; console.log(`   [PASSED] ${l}`); };

function renderScript(extra: Record<string, unknown>): string {
  const tpl = loadPromptTemplate("script", "v5");
  return renderTemplate(tpl, {
    topic: "3 kesalahan iklan TikTok",
    angle: "angle",
    hooks: ["h"],
    keyPoints: ["k"],
    durationTarget: "auto",
    cta: defaultCtaFromTopic("3 kesalahan iklan TikTok"),
    ...extra,
  });
}

async function main() {
  console.log("=== Uji offline: blok opsional prompt v1.9 ===");

  // 1. Script v5 tanpa audiens/pesan -> tidak ada sisa sintaks blok dan tidak
  //    ada aturan 8/9. Prompt harus bersih.
  const bare = renderScript({});
  assert.ok(!bare.includes("{{"), "tidak ada placeholder tersisa");
  assert.ok(!bare.includes("{{/"), "tidak ada penutup blok tersisa");
  assert.ok(!bare.includes("Audiens:"), "tanpa audiens -> tidak ada blok audiens");
  assert.ok(!bare.includes("Pesan utama:"), "tanpa pesan -> tidak ada blok pesan utama");
  assert.ok(bare.includes("ctaInstruction:"), "placeholder wajib tetap terender");
  ok("script.v5 kosong: blok opsional hilang, tanpa sisa {{...}}");

  // 2. Hanya audiens diisi -> blok audiens masuk, blok pesan tetap hilang.
  const withAud = renderScript({ audience: "pemilik UMKM" });
  assert.ok(withAud.includes("Audiens: pemilik UMKM"), "audiens terender saat diisi");
  assert.ok(!withAud.includes("Pesan utama:"), "pesan tetap hilang bila tidak diisi");
  ok("script.v5 audiens saja: hanya blok audiens muncul");

  // 3. Hanya pesan utama diisi -> blok pesan masuk.
  const withMsg = renderScript({ singleMessage: "Fokus cek landing page dulu" });
  assert.ok(withMsg.includes("Pesan utama: Fokus cek landing page dulu"), "pesan utama terender saat diisi");
  assert.ok(!withMsg.includes("Audiens:"), "audiens tetap hilang bila tidak diisi");
  ok("script.v5 pesan saja: hanya blok pesan utama muncul");

  // 4. Nilai blank dianggap kosong (spasi).
  const blank = renderScript({ audience: "   ", singleMessage: "" });
  assert.ok(!blank.includes("Audiens:"), "audiens blank -> blok hilang");
  assert.ok(!blank.includes("Pesan utama:"), "pesan blank -> blok hilang");
  ok("script.v5 nilai blank/spasi diperlakukan kosong");

  // 5. Research v2 & planner v2: tanpa audiens bersih, dengan audiens masuk.
  const researchTpl = loadPromptTemplate("research", "v2");
  const rBare = renderTemplate(researchTpl, { topic: "t", contentGoal: "g" });
  assert.ok(!rBare.includes("{{") && !rBare.includes("Target audiens"), "research v2 kosong -> bersih");
  const rAud = renderTemplate(researchTpl, { topic: "t", contentGoal: "g", audience: "pemula" });
  assert.ok(rAud.includes("Target audiens: pemula"), "research v2 audiens terender");
  ok("research.v2: kosong bersih, terisi muncul");

  const plannerTpl = loadPromptTemplate("planner", "v2");
  const pBare = renderTemplate(plannerTpl, { topic: "t", durationTarget: "auto" });
  assert.ok(!pBare.includes("{{") && !pBare.includes("Target audiens"), "planner v2 kosong -> bersih");
  const pAud = renderTemplate(plannerTpl, { topic: "t", durationTarget: "auto", audience: "UMKM" });
  assert.ok(pAud.includes("Target audiens: UMKM"), "planner v2 audiens terender");
  ok("planner.v2: kosong bersih, terisi muncul");

  console.log(`\n=== Semua ${passed} kelompok uji blok opsional lolos ===`);
}

main().catch((err) => {
  console.error("Uji blok opsional prompt GAGAL:", err);
  process.exit(1);
});
