/**
 * Fase 1 — perbaikan JSON deterministik tanpa retry LLM.
 *   npx tsx scripts/test-json-repair.ts
 * Murni (tanpa DB/jaringan/LLM): 8 fixture adversarial + clamp skor review.
 */
import assert from "node:assert/strict";
import { parseAndValidate, ReviewOutputSchema, ScriptOutputSchema, type ReviewOutput, type ScriptOutput } from "../core/validator/schemas.js";
import { parseJsonLoose, repairJson } from "../core/validator/json-repair.js";

let passed = 0;
const ok = (label: string) => { passed++; console.log(`   [PASSED] ${label}`); };

const validScript = { hook: "Hook", narration: ["satu", "dua", "tiga"], cta: "Simpan" };

// 1) code fence json
{
  const text = "```json\n" + JSON.stringify(validScript, null, 2) + "\n```";
  const out = parseAndValidate(ScriptOutputSchema, text);
  assert.equal(out.hook, "Hook");
  ok("code fence ```json diterima tanpa retry");
}
// 2) fence tanpa label + prose di sekitar
{
  const text = "Berikut hasilnya:\n```\n" + JSON.stringify(validScript) + "\n```\nSemoga membantu.";
  const out = parseAndValidate(ScriptOutputSchema, text);
  assert.deepEqual(out.narration, ["satu", "dua", "tiga"]);
  ok("fence tanpa label + prose sekitar diterima");
}
// 3) BOM di awal
{
  const text = "\uFEFF" + JSON.stringify(validScript);
  const out = parseAndValidate(ScriptOutputSchema, text);
  assert.equal(out.cta, "Simpan");
  ok("BOM dibuang");
}
// 4) prose sebelum objek (tanpa fence)
{
  const text = "Tentu! Ini JSON-nya: " + JSON.stringify(validScript) + " (selesai)";
  const out = parseAndValidate(ScriptOutputSchema, text);
  assert.equal(out.hook, "Hook");
  ok("prose sebelum/sesudah objek ditangani balanced-scan");
}
// 5) koma menggantung di objek & array
{
  const text = '{"hook":"Hook","narration":["satu","dua","tiga",],"cta":"Simpan",}';
  const out = parseAndValidate(ScriptOutputSchema, text);
  assert.equal(out.hook, "Hook");
  ok("koma menggantung diperbaiki deterministik");
}
// 6) smart quote di kunci/nilai luar string? (smart quote sebagai delimiter string)
{
  const text = '{"hook":"H\u2019k","narration":["a","b","c"],"cta":"S"}';
  const out = parseAndValidate(ScriptOutputSchema, text);
  assert.equal(out.hook, "H'k");
  ok("smart quote dalam string dinormalkan aman");
}
// 7) review skor 11 / -2 di-clamp (dulu: retry LLM penuh)
{
  const raw = {
    hook_strength: 11, pacing: -2, visual_sync: 9.5, factual_accuracy: 10,
    overall_score: 12, decision: "APPROVED",
    scene_reviews: [{ scene_id: 0, pacing: 15, issue: "", action: "keep" }],
  };
  const out = parseAndValidate(ReviewOutputSchema, JSON.stringify(raw)) as ReviewOutput;
  assert.equal(out.hook_strength, 10);
  assert.equal(out.pacing, 0);
  assert.equal(out.overall_score, 10);
  assert.equal(out.scene_reviews[0].pacing, 10);
  ok("skor review di luar 0-10 di-clamp tanpa retry");
}
// 8) truncated -> gagal cepat dengan penanda jelas (feedback retry menyarankan ringkas)
{
  const text = '{"hook":"Hook","narration":["satu","dua';
  const r = parseJsonLoose(text);
  assert.equal(r.ok, false);
  assert.equal(r.ok ? false : r.truncated, true);
  ok("JSON terpotong terdeteksi (truncated=true, tanpa parse berhasil)");
}
try {
  parseAndValidate(ScriptOutputSchema, '{"hook":"Hook","narration":["satu","dua');
  assert.fail("truncated harus throw");
} catch (e) {
  assert.match(String(e), /\[JSON_TRUNCATED\]/);
  ok("JSON terpotong -> [JSON_TRUNCATED] (retry berikutnya diberi saran ringkas)");
}
// 9) kurung seimbang di dalam string tidak menyesatkan scanner
{
  const text = 'prefix {"hook":"pakai { dan } di string","narration":["a","b","c"],"cta":"S"} suffix';
  const out = parseAndValidate(ScriptOutputSchema, text);
  assert.equal(out.hook, "pakai { dan } di string");
  ok("kurung dalam string tidak menyesatkan balanced-scan");
}
// 10) repairJson tidak mengubah JSON valid
{
  const src = '{"a":"b, c}","arr":[1,2]}';
  assert.equal(repairJson(src), src);
  ok("repairJson tidak merusak JSON valid (koma dalam string aman)");
}

console.log(`=== Semua ${passed} fixture perbaikan JSON lolos ===`);
process.exit(0);
