/**
 * Katalog metafora visual kurasi + pencocokan kata -> ikon kandidat.
 *   npx tsx scripts/test-metaphors.ts
 * Murni (tanpa DB/LLM).
 */
import assert from "node:assert/strict";
import { loadMetaphorCatalog, metaphorCandidates, candidateIconNames, metaphorsForPrompt, metaphorHint, triggerMatches, MetaphorSchema } from "../core/storyboard/metaphors.js";
import { planArc, ArcSchema, type Llm } from "../core/storyboard/direct.js";
import { patternCatalogForPrompt } from "../core/storyboard/patterns.js";

let passed = 0;
const ok = (l: string) => { passed++; console.log(`   [PASSED] ${l}`); };

// 1) katalog valid: >=45 entri, id unik, setiap ikon ada di modul vendor, tiap metafora >=2 pemicu
{
  const c = loadMetaphorCatalog();
  assert.ok(c.metaphors.length >= 45, `entri ${c.metaphors.length}`);
  assert.equal(new Set(c.metaphors.map((m) => m.id)).size, c.metaphors.length);
  assert.throws(() => MetaphorSchema.parse({ ...c.metaphors[0], heroes: ["ikon-karangan"] }), /tidak ada di hero-icons/);
  assert.throws(() => MetaphorSchema.parse({ ...c.metaphors[0], triggers: ["satu"] }));
  ok(`katalog valid (${c.metaphors.length} metafora)`);
}

// 2) aturan pencocokan: frasa utuh, awalan (>=4 huruf), pemicu pendek hanya persis
{
  const vo = "iklannya habis, chat wa pelanggan tidak dibalas";
  const words = vo.split(" ").map((w) => w.replace(/[^\p{L}]/gu, ""));
  assert.ok(triggerMatches(vo, words, "iklan"), "iklannya ~ iklan (awalan)");
  assert.ok(triggerMatches(vo, words, "tidak dibalas"), "frasa utuh");
  assert.ok(triggerMatches(vo, words, "wa"), "pemicu pendek persis");
  assert.equal(triggerMatches("kawat dawai", ["kawat", "dawai"], "wa"), false, "pemicu pendek tak cocok di dalam kata lain");
  assert.equal(triggerMatches("hpku rusak", ["hpku", "rusak"], "hp"), false, "hp tak cocok 'hpku'");
  ok("aturan pencocokan pemicu");
}

// 3) kalimat UMKM nyata -> metafora yang masuk akal
{
  const top = (vo: string) => metaphorCandidates(vo).map((c) => c.metaphor.id);
  assert.ok(top("Pelanggan laundry ramai awal bulan, terus menghilang ke laundry sebelah?").includes("emberBocor"), "menghilang -> pelanggan pergi");
  assert.ok(top("Pelanggan laundry ramai awal bulan, terus menghilang ke laundry sebelah?").includes("pelanggan"));
  assert.ok(top("Udah habis Rp50 ribu sehari buat iklan IG, warkop tetap sepi? Ini bikin boncos.").includes("uangTerbang"), "boncos -> uang bocor");
  assert.ok(top("Udah habis Rp50 ribu sehari buat iklan IG, warkop tetap sepi?").includes("sepi"));
  assert.ok(top("Chat pembeli tidak dibalas sampai besok").includes("tidakDibalas"));
  assert.ok(top("Chat pembeli tidak dibalas sampai besok").includes("obrolan"));
  assert.deepEqual(top("Penting bagi masa depan bisnis kita bersama."), [], "kalimat abstrak tanpa objek -> tanpa kandidat");
  assert.ok(candidateIconNames("Chat pembeli tidak dibalas").includes("x-circle"));
  assert.deepEqual(candidateIconNames("Penting bagi masa depan"), []);
  ok("kalimat UMKM nyata -> metafora");
}

// 4) prompt & penanda untuk perencana busur
{
  assert.match(metaphorsForPrompt("Pelanggan menghilang"), /emberBocor .*ikon heart-break/);
  assert.match(metaphorsForPrompt("Penting bagi masa depan"), /tidak ada kandidat/);
  assert.deepEqual(metaphorHint("Penting bagi masa depan"), []);
  assert.ok(metaphorHint("Pelanggan menghilang").length > 0);
  assert.match(patternCatalogForPrompt(), /icon-scene[\s\S]*KANDIDAT METAFORA/);
  ok("prompt kandidat + penanda busur");
}

// 5) perencana busur: icon-scene pada beat tanpa kandidat jatuh ke statement (tipografi/kartu)
{
  const beats = ["Pelanggan laundry menghilang ke laundry sebelah?", "Penting bagi masa depan bisnis kita bersama.", "Simpan videonya sekarang."];
  const llm: Llm = async (_name, vars, schema) => {
    assert.match(String(vars.beats), /\[metafora: /, "beat dengan kandidat diberi penanda");
    assert.equal(/Penting bagi masa depan bisnis kita bersama\. \[metafora/.test(String(vars.beats)), false, "beat abstrak tanpa penanda");
    return schema.parse(ArcSchema.parse({ beats: [
      { index: 1, role: "hook", show: "ikon pelanggan pergi", pattern: "icon-scene" },
      { index: 2, role: "problem", show: "abstrak", pattern: "icon-scene" },
      { index: 3, role: "cta", show: "ajakan", pattern: "cta" },
    ] }));
  };
  const arc = await planArc(llm, beats);
  assert.equal(arc.beats[0].pattern, "icon-scene", "beat berkandidat tetap icon-scene");
  assert.notEqual(arc.beats[1].pattern, "icon-scene", "beat tanpa kandidat tidak boleh icon-scene");
  ok("busur: icon-scene hanya untuk beat berkandidat");
}

console.log(`=== Semua ${passed} kelompok uji metafora lolos ===`);
process.exit(0);
