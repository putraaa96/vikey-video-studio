import assert from "node:assert/strict";
import { ProductionOutputSchema } from "../core/validator/schemas.js";

let passed = 0;
function ok(label: string) {
  passed += 1;
  console.log(`   [PASSED] ${label}`);
}

function main() {
  console.log("=== Uji toleransi null pada ProductionOutputSchema (kasus job gagal) ===");

  // 1. motion: null pada semua scene + shots: [] pada broll (pola error log).
  const raw = {
    duration: 30,
    scenes: [
      {
        startSecond: 0, endSecond: 6, sceneType: "broll",
        visualDirection: "v1", voiceOver: "Hook kalimat", textOverlay: "",
        assetQuery: "city", shots: [], motion: null,
      },
      {
        startSecond: 6, endSecond: 12, sceneType: "broll",
        visualDirection: "v2", voiceOver: "Narasi satu", textOverlay: "",
        assetQuery: "office", shots: [], motion: null,
      },
      {
        startSecond: 12, endSecond: 18, sceneType: "list",
        visualDirection: "v3", voiceOver: "Narasi dua", textOverlay: "",
        assetQuery: "", shots: [], card: null, motion: null,
      },
      {
        startSecond: 18, endSecond: 24, sceneType: "stat",
        visualDirection: "v4", voiceOver: "Narasi tiga", textOverlay: "",
        assetQuery: "", motion: null, card: { big: "5-10%", label: "CTR", bgQuery: "chart" },
      },
      {
        startSecond: 24, endSecond: 30, sceneType: "broll",
        visualDirection: "v5", voiceOver: "CTA kalimat", textOverlay: "",
        assetQuery: "people", shots: [{ visualDirection: "s", assetQuery: "walking" }, null], motion: null,
      },
    ],
  };
  const parsed = ProductionOutputSchema.parse(JSON.parse(JSON.stringify(raw)));
  assert.equal(parsed.scenes.length, 5);
  for (const s of parsed.scenes) assert.equal(s.motion, undefined);
  assert.equal(parsed.scenes[2].shots, undefined);
  assert.equal(parsed.scenes[4].shots!.length, 1); // shot null dibuang
  ok("motion:null / card:null / shots:[] / shot null dibersihkan (5 scene lolos)");

  // 2. shots: null juga diterima sebagai field dihapus.
  const raw2 = { duration: 10, scenes: [{ startSecond: 0, endSecond: 10, visualDirection: "v", voiceOver: "x", shots: null }] };
  const parsed2 = ProductionOutputSchema.parse(JSON.parse(JSON.stringify(raw2)));
  assert.equal(parsed2.scenes[0].shots, undefined);
  ok("shots: null -> dihapus (jalur legacy tetap valid)");

  // 3. sceneType "motion" dengan motion: null TETAP ditolak (refine) — pesan jelas untuk retry.
  const raw3 = { duration: 10, scenes: [{ startSecond: 0, endSecond: 10, visualDirection: "v", voiceOver: "x", sceneType: "motion", motion: null }] };
  assert.throws(
    () => ProductionOutputSchema.parse(JSON.parse(JSON.stringify(raw3))),
    /sceneType \\"motion\\" requires a \\"motion\\" spec/,
  );
  ok("sceneType motion tanpa spec tetap ditolak refine (retry dengan pesan jelas)");

  // 4. Scene broll tanpa shots tetap ditolak guard produksi (bukan zod invalid_type).
  const raw4 = { duration: 10, scenes: [{ startSecond: 0, endSecond: 10, visualDirection: "v", voiceOver: "x", sceneType: "broll", shots: [] }] };
  const parsed4 = ProductionOutputSchema.parse(JSON.parse(JSON.stringify(raw4)));
  assert.equal(parsed4.scenes[0].shots, undefined);
  ok("broll shots:[] lolos zod (ditangkap guard produksi, bukan invalid_type)");

  console.log(`=== Semua ${passed} kelompok uji toleransi null lolos ===`);
}

main();
