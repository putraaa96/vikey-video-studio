/**
 * Fase 5 — scaffold scene deterministik (PRODUCTION_MINIMAL=on).
 *   npx tsx scripts/test-scaffold.ts   (DB; jalankan di container)
 *
 * (a) estimasi durasi: minimal 2 dtk, proporsional panjang kalimat.
 * (b) skala ke durasi sasaran angka.
 * (c) createSceneScaffold: 5 baris Scene (hook+n0+n1+n2+cta), urut waktu,
 *     tanpa assetQuery/aset, visualDirection penanda scaffold.
 * (d) nol cost_events & nol asset rows untuk job scaffold.
 * Fixture [TEST] dihapus di finally.
 */
import "./helpers/mock-guard.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../core/db.js";
import { estimateBeatSeconds, scaleToTargetInPlace, createSceneScaffold } from "../core/storyboard/scaffold.js";
import type { ScriptOutput } from "../core/validator/schemas.js";

let passed = 0;
const ok = (label: string) => { passed++; console.log(`   [PASSED] ${label}`); };

const script: ScriptOutput = {
  hook: "Konten kamu ramai tapi yang beli cuma dua orang.",
  narration: [
    "Masalahnya bukan trafik, tapi penawaran yang tidak jelas.",
    "Bayangkan toko penuh pengunjung dengan etalase kosong.",
    "Tulis satu penawaran jelas di halaman utamamu.",
  ],
  cta: "Simpan video ini biar ingat sebelum ganti desain.",
};

function pureChecks() {
  const short = estimateBeatSeconds("Simpan.");
  const long = estimateBeatSeconds("Kalimat ini jauh lebih panjang daripada kalimat pendek tadi sehingga durasinya lebih besar.");
  assert.ok(short >= 2);
  assert.ok(long > short);
  ok("(a) estimasi durasi: minimal 2 dtk, naik dengan panjang kalimat");

  const scaled = scaleToTargetInPlace([2, 4, 6], "12");
  assert.ok(Math.abs(scaled.reduce((a, b) => a + b, 0) - 12) < 0.6, `total=${scaled.reduce((a, b) => a + b, 0)}`);
  ok("(b) skala ke durasi sasaran 12 dtk");
}

async function dbChecks() {
  const jobId = randomUUID();
  await prisma.videoJob.create({ data: { id: jobId, title: "[TEST] scaffold", topic: `topik ${jobId}`, state: "CREATED", durationTarget: "auto" } });
  try {
    const beats = await createSceneScaffold({ videoJobId: jobId, script });
    assert.equal(beats, 5);
    const scenes = await prisma.scene.findMany({ where: { videoJobId: jobId }, orderBy: { sceneIndex: "asc" } });
    assert.equal(scenes.length, 5);
    assert.equal(scenes[0].voiceOver, script.hook);
    assert.equal(scenes[4].voiceOver, script.cta);
    assert.equal(scenes[2].voiceOver, script.narration[1]);
    for (let i = 0; i < scenes.length; i++) {
      assert.ok(scenes[i].endSecond > scenes[i].startSecond, `scene ${i} durasi`);
      if (i > 0) assert.equal(scenes[i].startSecond, scenes[i - 1].endSecond, `scene ${i} menyambung`);
      assert.equal(scenes[i].assetQuery, "");
      assert.equal(scenes[i].assetId, null);
      assert.match(scenes[i].visualDirection, /scaffold/);
    }
    ok("(c) 5 baris Scene: hook/n0..n2/cta, waktu menyambung, tanpa aset");

    const costs = await prisma.costEvent.count({ where: { videoJobId: jobId } });
    const assets = await prisma.asset.count({ where: { query: { contains: jobId } } });
    assert.equal(costs, 0);
    assert.equal(assets, 0);
    ok("(d) nol cost_events & nol asset rows (scaffold tanpa LLM/API)");
  } finally {
    await prisma.videoJob.delete({ where: { id: jobId } }).catch(() => undefined);
    console.log("   (fixture [TEST] dihapus, cascade bersih)");
  }
}

async function main() {
  console.log("=== Uji Fase 5: scaffold scene deterministik ===");
  pureChecks();
  await dbChecks();
  console.log(`=== Semua ${passed} kelompok uji scaffold lolos ===`);
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error("Uji scaffold GAGAL:", err);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
