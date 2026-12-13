import assert from "node:assert/strict";
import { loadPromptTemplate, renderTemplate } from "../core/orchestrator/run-agent.js";
import { mockGenerate } from "../providers/common/mock-generator.js";
import {
  ProductionOutputSchema,
  SceneSchema,
  CreateVideoRequestSchema,
  parseAndValidate,
} from "../core/validator/schemas.js";

// ---------------------------------------------------------------------------
// Gerbang production v4 (footage-first hybrid) offline TANPA DB/LLM:
//  1. prompt v4 ada + brandName + instruksi maskot terender;
//  2. mock generator menghasilkan rencana FOOTAGE-FIRST (>=3 broll, <=1 motion)
//     yang LOLOS skema zod + guard footage-first/motion;
//  3. props liar / template asing / motion tanpa sceneType DITOLAK;
//  4. guard angka: bigNumber berisi angka yang tidak ada di voiceOver ditolak;
//  5. guard footage-first: <3 broll (video >=4 scene) / >1 motion DITOLAK;
//  6. opsi maskot: useMascot=false memaksa mascot:false di SEMUA scene motion;
//  7. flag PRODUCTION_PROMPT_VERSION memilih jalur v4.
// ---------------------------------------------------------------------------

let passed = 0;
const ok = (l: string) => { passed++; console.log(`   [PASSED] ${l}`); };

const SCRIPT = {
  hook: "Kebanyakan pemilik toko online salah baca angka iklannya.",
  narration: [
    "Klik yang banyak tidak otomatis jadi penjualan kalau halamannya lambat.",
    "Tiga hal ini menentukan apakah iklanmu untung atau cuma buang budget.",
  ],
  cta: "Simpan video ini biar nggak lupa saat pasang iklan.",
};

async function main() {
  console.log("=== Prompt production.v4 ada & brandName + instruksi maskot terender ===");

  const tpl = loadPromptTemplate("production", "v4");
  const prompt = renderTemplate(tpl, {
    script: SCRIPT,
    durationTarget: "auto",
    brandName: "Toko Kita",
    useMascot: "Maskot AKTIF: scene motion boleh menampilkan maskot.",
  });
  assert.ok(prompt.includes("Toko Kita"), "brandName masuk prompt");
  assert.ok(prompt.includes("kinetic_text") && prompt.includes("cta_card"), "panduan 5 template motion ada");
  assert.ok(prompt.includes("Maskot AKTIF"), "instruksi maskot masuk prompt");
  assert.ok(prompt.includes("MINIMAL 3 scene"), "aturan footage-first masuk prompt");
  ok("production.v4: brandName + panduan template + instruksi maskot + footage-first terender");

  console.log("\n=== Mock generator (offline) menghasilkan rencana footage-first yang lolos guard ===");

  const mock = mockGenerate({ task: "production", prompt, jsonMode: true } as any);
  const production = parseAndValidate(ProductionOutputSchema, mock.text);
  assert.ok(production.scenes.length >= 3, ">=3 scene");
  const brollScenes = production.scenes.filter((s) => s.sceneType === "broll");
  const motionScenes = production.scenes.filter((s) => s.sceneType === "motion");
  assert.ok(brollScenes.length >= 3, `mayoritas scene broll (dapat ${brollScenes.length})`);
  assert.ok(motionScenes.length <= 1, `maksimal 1 scene motion (dapat ${motionScenes.length})`);
  // CTA dari naskah, bukan karangan.
  const ctaScene = motionScenes[motionScenes.length - 1];
  assert.equal(ctaScene.motion!.template, "cta_card");
  assert.equal((ctaScene.motion!.props as { ctaText: string }).ctaText, SCRIPT.cta, "ctaText persis script.cta");
  // Guard produksi (aligned + v2 + footage-first + motion) lolos pada mock.
  const { assertAlignedProduction, assertProductionV2, assertProductionFootageFirst, assertProductionMotion } = await import("../agents/production/index.js");
  assertAlignedProduction(production, SCRIPT);
  assertProductionV2(production);
  assertProductionFootageFirst(production);
  assertProductionMotion(production);
  ok(`mock v4: ${brollScenes.length} broll + ${motionScenes.length} motion; CTA dari naskah; aligned + v2 + footage-first + motion hijau`);

  console.log("\n=== Guard footage-first: broll kurang / motion lebih dari 1 DITOLAK ===");

  const scene = (i: number, type: string, extra: Record<string, unknown> = {}) => ({
    startSecond: i, endSecond: i + 1, visualDirection: "x",
    voiceOver: SCRIPT.narration[0], textOverlay: "", assetQuery: "",
    sceneType: type, ...extra,
  });
  const shots = [
    { visualDirection: "a", assetQuery: "person working office" },
    { visualDirection: "b", assetQuery: "city street walking" },
  ];
  const tooFewBroll = parseAndValidate(ProductionOutputSchema, JSON.stringify({
    duration: 5,
    scenes: [
      scene(0, "broll", { shots }),
      scene(1, "textcard", { card: { text: "kartu" } }),
      scene(2, "textcard", { card: { text: "kartu" } }),
      scene(3, "textcard", { card: { text: "kartu" } }),
    ],
  }));

  const twoMotion = parseAndValidate(ProductionOutputSchema, JSON.stringify({
    duration: 5,
    scenes: [
      scene(0, "broll", { shots }),
      scene(1, "broll", { shots: [{ visualDirection: "c", assetQuery: "hands typing keyboard" }] }),
      scene(2, "broll", { shots: [{ visualDirection: "d", assetQuery: "woman packing order" }] }),
      scene(3, "motion", { motion: { template: "kinetic_text", props: { text: "x" } } }),
      scene(4, "motion", { motion: { template: "cta_card", props: { brandName: "B", ctaText: "Simpan" } } }),
    ],
  }));

  // Guard footage-first HANYA aktif pada mode legacy (bukan "motion"): di mode
  // motion visual ditentukan storyboard pipeline, jadi guard sengaja no-op.
  const { env } = await import("../core/env.js");
  if (env.productionVisualMode === "motion") {
    assertProductionFootageFirst(tooFewBroll);
    assertProductionFootageFirst(twoMotion);
    ok("mode motion: guard footage-first no-op (visual diatur storyboard)");
  } else {
    assert.throws(() => assertProductionFootageFirst(tooFewBroll), /MINIMAL 3 scene broll/, "4 scene dengan 1 broll ditolak");
    assert.throws(() => assertProductionFootageFirst(twoMotion), /maksimal 1 scene motion/, "2 scene motion ditolak");
    ok("1 broll dari 4 scene DITOLAK; 2 scene motion DITOLAK");
  }

  console.log("\n=== Props liar / bentuk salah DITOLAK ===");

  // 1. sceneType motion tanpa spec -> ditolak (refine).
  const noSpec = SceneSchema.safeParse({
    startSecond: 0, endSecond: 3, visualDirection: "x", voiceOver: SCRIPT.hook,
    textOverlay: "", assetQuery: "", sceneType: "motion",
  });
  assert.ok(!noSpec.success, "motion tanpa spec ditolak");
  // 2. Spec di scene non-motion -> ditolak.
  const straySpec = SceneSchema.safeParse({
    startSecond: 0, endSecond: 3, visualDirection: "x", voiceOver: SCRIPT.hook,
    textOverlay: "", assetQuery: "", sceneType: "broll",
    motion: { template: "kinetic_text", props: { text: "x" } },
  });
  assert.ok(!straySpec.success, "spec motion di scene broll ditolak");
  // 3. Template asing.
  const badTpl = ProductionOutputSchema.safeParse({
    duration: 3,
    scenes: [{
      startSecond: 0, endSecond: 3, visualDirection: "x", voiceOver: SCRIPT.hook,
      textOverlay: "", assetQuery: "", sceneType: "motion",
      motion: { template: "hologram", props: {} },
    }],
  });
  assert.ok(!badTpl.success, "template asing ditolak");
  // 4. Props key asing (strict).
  const wildProps = ProductionOutputSchema.safeParse({
    duration: 3,
    scenes: [{
      startSecond: 0, endSecond: 3, visualDirection: "x", voiceOver: SCRIPT.hook,
      textOverlay: "", assetQuery: "", sceneType: "motion",
      motion: { template: "kinetic_text", props: { text: "x", gradient: "rainbow" } },
    }],
  });
  assert.ok(!wildProps.success, "props liar ditolak");
  ok("motion tanpa spec / spec di scene salah / template asing / props liar -> semua ditolak zod");

  console.log("\n=== Guard angka karangan di props motion ===");

  const prod = (bigNumber: string | undefined) => ({
    duration: 3,
    scenes: [{
      startSecond: 0, endSecond: 3, visualDirection: "x", voiceOver: SCRIPT.narration[0],
      textOverlay: "", assetQuery: "", sceneType: "motion",
      motion: { template: "ui_cards", props: { cards: [{ title: "Manfaat", items: [], ...(bigNumber ? { bigNumber } : {}) }] } },
    }],
  });
  const good = parseAndValidate(ProductionOutputSchema, JSON.stringify(prod("lambat")));
  assertProductionMotion(good); // tanpa angka -> lolos
  const invented = parseAndValidate(ProductionOutputSchema, JSON.stringify(prod("37%")));
  assert.throws(() => assertProductionMotion(invented), /tidak ada di voiceOver/, "37% tidak ada di voiceOver -> ditolak");
  ok("bigNumber '37%' (tidak di voiceOver) DITOLAK; teks tanpa angka lolos");

  console.log("\n=== Opsi maskot: useMascot=false memaksa mascot:false di scene motion ===");

  // Mock dengan instruksi maskot NONAKTIF -> cta_card memakai mascot:false.
  const promptOff = renderTemplate(tpl, {
    script: SCRIPT,
    durationTarget: "auto",
    brandName: "Toko Kita",
    useMascot: "Maskot NONAKTIF (pengguna mematikan): WAJIB set \"mascot\": false di SETIAP scene motion.",
  });
  const mockOff = parseAndValidate(ProductionOutputSchema, mockGenerate({ task: "production", prompt: promptOff, jsonMode: true } as any).text);
  const motionOff = mockOff.scenes.filter((s) => s.sceneType === "motion");
  assert.ok(motionOff.length >= 1, "ada scene motion");
  assert.ok(motionOff.every((s) => s.motion!.mascot === false), "semua scene motion mascot:false");
  ok("prompt NONAKTIF -> mock menghasilkan scene motion dengan mascot:false");

  // Skema request: useMascot default true, eksplisit false diterima.
  const reqDefault = CreateVideoRequestSchema.parse({ title: "x" });
  assert.equal(reqDefault.useMascot, true, "useMascot default true");
  const reqOff = CreateVideoRequestSchema.parse({ title: "x", useMascot: false });
  assert.equal(reqOff.useMascot, false, "useMascot=false diterima");
  ok("CreateVideoRequestSchema: useMascot default true; false diterima");

  console.log("\n=== Flag PRODUCTION_PROMPT_VERSION memilih jalur ===");

  process.env.PRODUCTION_PROMPT_VERSION = "v4";
  const mod = await import("../agents/production/index.js");
  assert.equal(mod.useProductionV4(), true, "env v4 -> jalur v4");
  ok("PRODUCTION_PROMPT_VERSION=v4 -> useProductionV4() true (default v3 tetap aman)");

  console.log(`\n=== Semua ${passed} kelompok uji production-v4 lolos ===`);
}

main().catch((err) => {
  console.error("Uji production-v4 GAGAL:", err);
  process.exit(1);
});
