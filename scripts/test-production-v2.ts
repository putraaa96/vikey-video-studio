import assert from "node:assert/strict";
import { assertProductionV2, assertAlignedProduction } from "../agents/production/index.js";
import { mockGenerate } from "../providers/common/mock-generator.js";
import { ProductionOutputSchema, ScriptOutputSchema } from "../core/validator/schemas.js";

let passed = 0;
function ok(label: string) {
  passed++;
  console.log(`   [PASSED] ${label}`);
}

const SCRIPT = ScriptOutputSchema.parse({
  hook: "CTR iklan tembus 5%, tapi yang checkout nol besar?",
  narration: [
    "CTR 5 persen tapi konversi nol, ada yang bocor di funnel.",
    "Landing page beda dengan janji iklan bikin pembeli kabur.",
    "Audit funnel iklanmu supaya klik berubah jadi penjualan.",
  ],
  cta: "Ikuti untuk pembahasan lain seperti ini.",
});

function mockProduction(): any {
  const prompt =
    "You are the Production JSON Agent\n  script: " +
    JSON.stringify(SCRIPT) +
    '\n  durationTarget: auto\nReturn ONLY JSON matching this shape:\n{ "duration": number, "scenes": [ { "startSecond": number, "endSecond": number, "sceneType": string, "visualDirection": string, "voiceOver": string, "textOverlay": string, "assetQuery": string, "shots": [], "card": {} } ] }';
  return ProductionOutputSchema.parse(JSON.parse(mockGenerate({ model: "x", prompt, jsonMode: true } as any).text));
}

async function main() {
  console.log("=== Uji Production v2 (sceneType/shots/card + guard ringan) ===");

  // 1. Mock production v2: bentuk valid + lolos guard + alignment.
  const out = mockProduction();
  assertAlignedProduction(out, SCRIPT);
  assertProductionV2(out);
  ok(`mock production v2 lolos alignment + guard (${out.scenes.map((s: any) => s.sceneType).join(", ")})`);

  // 2. stat dengan angka yang TIDAK ada di voiceOver -> ditolak.
  const invented = ProductionOutputSchema.parse({
    duration: 30,
    scenes: [
      { ...out.scenes[1], sceneType: "stat", card: { big: "97%", label: "angka karangan" } },
    ],
  });
  assert.throws(() => assertProductionV2(invented), /does not appear in this scene's voiceOver/);
  ok("stat.big dengan angka karangan ditolak (angka wajib ada di voiceOver scene)");

  // 2b. stat label bukan 2-4 kata -> ditolak.
  const badLabel = ProductionOutputSchema.parse({
    duration: 30,
    scenes: [
      { ...out.scenes[1], sceneType: "stat", card: { big: "5%", label: "jauh terlalu panjang untuk label" } },
    ],
  });
  assert.throws(() => assertProductionV2(badLabel), /label must be 2-4 words/);
  ok("stat label di luar 2-4 kata ditolak");

  // 2c. dua kartu tanpa bgQuery -> ditolak (maks 1 kartu gradien polos).
  const twoPlain = ProductionOutputSchema.parse({
    duration: 30,
    scenes: [
      { ...out.scenes[1], sceneType: "textcard", card: { text: "satu", } },
      { ...out.scenes[2], sceneType: "textcard", card: { text: "dua", } },
    ],
  });
  assert.throws(() => assertProductionV2(twoPlain), /more than one card without bgQuery/);
  ok("dua kartu tanpa bgQuery ditolak (maks 1 kartu gradien polos)");

  // 3. shot assetQuery identik antar scene -> ditolak.
  const dup = ProductionOutputSchema.parse({
    duration: 30,
    scenes: [
      {
        ...out.scenes[0],
        shots: [
          { visualDirection: "a", assetQuery: "hand counting cash" },
          { visualDirection: "b", assetQuery: "hand counting cash" },
        ],
      },
    ],
  });
  assert.throws(() => assertProductionV2(dup), /duplicate assetQuery/);
  ok("assetQuery identik antar shot dalam satu video ditolak");

  // 4. list item > 4 kata -> ditolak; textcard > 8 kata -> ditolak.
  const longList = ProductionOutputSchema.parse({
    duration: 30,
    scenes: [{ ...out.scenes[1], sceneType: "list", card: { items: ["satu dua tiga empat lima", "dua"] } }],
  });
  assert.throws(() => assertProductionV2(longList), /at most 4 words/);
  const longText = ProductionOutputSchema.parse({
    duration: 30,
    scenes: [{ ...out.scenes[1], sceneType: "textcard", card: { text: "satu dua tiga empat lima enam tujuh delapan sembilan" } }],
  });
  assert.throws(() => assertProductionV2(longText), /at most 8 words/);
  ok("list item >4 kata dan textcard >8 kata ditolak");

  // 5. broll tanpa shots / shots > 3 -> ditolak (lewat guard, bukan zod).
  const noShots = { duration: 30, scenes: [{ ...out.scenes[0], shots: undefined }] };
  assert.throws(() => assertProductionV2(noShots as any), /broll shots must be 1-3/);
  const fourShots = {
    duration: 30,
    scenes: [
      {
        ...out.scenes[0],
        shots: [
          { visualDirection: "a", assetQuery: "person walking street" },
          { visualDirection: "b", assetQuery: "person typing keyboard" },
          { visualDirection: "c", assetQuery: "coffee cup on desk" },
          { visualDirection: "d", assetQuery: "city crowd crossing" },
        ],
      },
    ],
  };
  assert.throws(() => assertProductionV2(fourShots as any), /broll shots must be 1-3/);
  ok("broll wajib 1-3 shot (kosong atau 4 ditolak)");

  console.log(`\n=== Semua ${passed} kelompok uji production v2 lolos ===`);
}

main().catch((err) => {
  console.error("Uji production v2 GAGAL:", err);
  process.exit(1);
});
