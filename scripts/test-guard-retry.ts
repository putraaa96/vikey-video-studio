import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../core/db.js";
import { runAgent } from "../core/orchestrator/run-agent.js";
import { ScriptOutputSchema } from "../core/validator/schemas.js";

/**
 * Offline (mock-provider) verification of the runAgent validate loop:
 *   A) guard always rejects  -> 3 attempts, ALL isValid:false, nothing cached
 *   B) guard rejects once    -> attempt 2 succeeds, exactly 1 isValid:true,
 *      and a follow-up runAgent hits the cache (failed rows never served)
 * Rows live under a dedicated [TEST] VideoJob and are deleted at the end.
 */

const INPUT = {
  topic: "Uji guard retry offline",
  angle: "angle uji",
  hooks: ["hook uji"],
  keyPoints: ["poin uji"],
  durationTarget: "auto",
};

async function main() {
  console.log("=== Uji runAgent validate loop (guard gagal -> tidak cache, retry) ===");
  const jobId = randomUUID();
  let passed = 0;
  const ok = (label: string) => {
    passed++;
    console.log(`   [PASSED] ${label}`);
  };

  try {
    await prisma.videoJob.create({
      data: { id: jobId, title: "[TEST] guard retry", topic: INPUT.topic, state: "CREATED" },
    });

    // ---- A: guard selalu menolak -----------------------------------------
    let threw: unknown = null;
    try {
      await runAgent({
        videoJobId: jobId,
        agentName: "script",
        input: INPUT,
        schema: ScriptOutputSchema,
        promptVersion: "v2",
        validate: () => {
          throw new Error("GUARD_TEST_REJECT");
        },
      });
    } catch (err) {
      threw = err;
    }
    assert.ok(threw, "runAgent harus gagal saat guard selalu menolak");
    assert.match(String(threw), /failed after 3 attempts/);
    assert.match(String(threw), /GUARD_TEST_REJECT/);
    ok("guard selalu menolak -> runAgent gagal setelah 3 attempt dengan pesan guard");

    const tasks = await prisma.agentTask.findMany({ where: { videoJobId: jobId, agentName: "script" } });
    const hash = tasks[0].taskHash;
    const outs = await prisma.agentOutput.findMany({ where: { taskHash: hash } });
    assert.equal(outs.length, 3, `harus 3 attempt tersimpan, dapat ${outs.length}`);
    assert.ok(outs.every((o) => !o.isValid), "semua attempt harus isValid:false");
    assert.ok(outs.every((o) => (o.errorMessage ?? "").includes("GUARD_TEST_REJECT")));
    ok("3 attempt tersimpan isValid:false (tidak ada yang masuk cache), errorMessage berisi alasan guard");

    // ---- B: guard menolak sekali lalu lolos -------------------------------
    let guardCalls = 0;
    const res = await runAgent({
      videoJobId: jobId,
      agentName: "script",
      input: INPUT,
      schema: ScriptOutputSchema,
      promptVersion: "v2",
      validate: () => {
        guardCalls++;
        if (guardCalls === 1) throw new Error("GUARD_TEST_REJECT_PERTAMA");
      },
    });
    assert.equal(res.fromCache, false);
    ok(`percobaan ke-2 (attempt ${res.taskId ? "lanjutan" : "?"}) lolos guard -> output diterima, fromCache=false`);

    const validRows = await prisma.agentOutput.findMany({ where: { taskHash: hash, isValid: true } });
    assert.equal(validRows.length, 1, `harus TEPAT 1 output valid, dapat ${validRows.length}`);
    ok("tepat 1 agentOutput isValid:true tersimpan (attempt gagal tidak ikut ter-cache)");

    // ---- C: cache hit hanya dari output valid -----------------------------
    const cached = await runAgent({
      videoJobId: jobId,
      agentName: "script",
      input: INPUT,
      schema: ScriptOutputSchema,
      promptVersion: "v2",
    });
    assert.equal(cached.fromCache, true);
    ok("pemanggilan berikutnya: cache hit dari output valid (baris isValid:false tidak pernah disajikan)");
  } finally {
    await prisma.videoJob.delete({ where: { id: jobId } }).catch(() => undefined);
    console.log("   (fixture [TEST] dihapus, baris cascade ikut bersih)");
  }

  console.log(`=== Semua ${passed} kelompok uji validate loop lolos ===`);
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error("Uji validate loop GAGAL:", err);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
