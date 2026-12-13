import "./helpers/mock-guard.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../core/db.js";
import { runAgent } from "../core/orchestrator/run-agent.js";
import { ScriptOutputSchema } from "../core/validator/schemas.js";
import { summarizeCost, type CostEventLite, type AgentOutputLite } from "../core/cost/attribution.js";

/**
 * Fase 0 — atribusi biaya.
 *   A) murni: summarizeCost memisahkan wajib/QA/retry + per tahap + per beat.
 *   B) DB+mock: runAgent mencatat cost_events.metadata (stage/promptVersion/
 *      attemptNumber/taskHash) dan biaya attempt gagal terbaca sebagai retry.
 * Fixture [TEST] dihapus di finally.
 */

function pureChecks(passed: { n: number }) {
  const events: CostEventLite[] = [
    { type: "LLM_GENERATION", unitsUsed: 100, costUsd: 0.02, metadata: { stage: "script", promptVersion: "v5", taskHash: "T1", attemptNumber: 1 } },
    { type: "LLM_GENERATION", unitsUsed: 100, costUsd: 0.01, metadata: { stage: "script", promptVersion: "v5", taskHash: "T2", attemptNumber: 1 } },
    { type: "LLM_GENERATION", unitsUsed: 50, costUsd: 0.005, metadata: { stage: "storyboard", promptVersion: "storyboard-concept-v1", taskHash: "T2", attemptNumber: 2, sceneIndex: 3 } },
    { type: "LLM_GENERATION", unitsUsed: 50, costUsd: 0.004, metadata: { stage: "review", promptVersion: "v1" } },
    { type: "LLM_GENERATION", unitsUsed: 50, costUsd: 0.003, metadata: { stage: "repair", promptVersion: "v1" } },
  ];
  const outputs: AgentOutputLite[] = [
    { taskHash: "T1", attemptNumber: 1, isValid: false },
    { taskHash: "T2", attemptNumber: 1, isValid: true },
    { taskHash: "T2", attemptNumber: 2, isValid: true },
  ];
  const s = summarizeCost(events, outputs);
  assert.equal(s.events, 5);
  assert.equal(s.byClass.retry, 0.02, "attempt gagal T1 harus dihitung retry");
  assert.equal(s.retry.count, 1);
  assert.equal(s.byClass.qa, 0.004, "review = QA");
  assert.equal(s.byClass.revision, 0.003, "repair = revisi");
  assert.equal(s.byBeat["3"], 0.005, "biaya storyboard beat 3");
  assert.equal(s.byStage["storyboard"], 0.005);
  assert.ok(Math.abs(s.totalUsd - 0.042) < 1e-9);
  passed.n += 6;
  console.log("   [PASSED] murni: retry/QA/revisi/wajib + per tahap + per beat benar");
}

async function dbChecks(passed: { n: number }) {
  const jobId = randomUUID();
  await prisma.videoJob.create({ data: { id: jobId, title: "[TEST] cost attribution", topic: `topik ${jobId}`, state: "CREATED" } });
  try {
    let guardCalls = 0;
    const input = { topic: `topik uji ${jobId}`, angle: "angle", hooks: ["h"], keyPoints: ["k"], durationTarget: "auto" };
    await runAgent({
      videoJobId: jobId,
      agentName: "script",
      input,
      schema: ScriptOutputSchema,
      promptVersion: "v2",
      validate: () => { guardCalls++; if (guardCalls === 1) throw new Error("COST_TEST_REJECT"); },
    });

    const events = await prisma.costEvent.findMany({ where: { videoJobId: jobId } });
    assert.ok(events.length >= 2, `harus >=2 cost event (2 attempt), dapat ${events.length}`);
    const metas = events.map((e) => (e.metadata ?? {}) as Record<string, unknown>);
    assert.ok(metas.every((m) => m.promptVersion === "v2"), "setiap cost event harus membawa promptVersion");
    assert.ok(metas.every((m) => m.stage === "script"), "stage harus script (bukan 'production')");
    const attempts = metas.map((m) => m.attemptNumber).sort();
    assert.deepEqual(attempts, [1, 2], `attemptNumber harus [1,2], dapat ${JSON.stringify(attempts)}`);
    passed.n += 1;
    console.log("   [PASSED] DB: cost_events membawa stage/promptVersion/attemptNumber/taskHash");

    const outputs = await prisma.agentOutput.findMany({ where: { agentTask: { videoJobId: jobId } }, select: { taskHash: true, attemptNumber: true, isValid: true } });
    const s = summarizeCost(
      events.map((e) => ({ type: e.type, unitsUsed: e.unitsUsed, costUsd: e.costUsd, metadata: (e.metadata ?? null) as CostEventLite["metadata"] })),
      outputs,
    );
    assert.ok(s.byClass.retry > 0, "attempt gagal harus terbaca sebagai biaya retry (terbuang)");
    assert.equal(s.retry.count, 1, "tepat 1 event retry terbuang");
    passed.n += 2;
    console.log("   [PASSED] DB: biaya attempt gagal terpisah sebagai retry (terbuang)");
  } finally {
    await prisma.videoJob.delete({ where: { id: jobId } }).catch(() => undefined);
    console.log("   (fixture [TEST] dihapus, cascade bersih)");
  }
}

async function main() {
  console.log("=== Uji Fase 0: atribusi biaya ===");
  const passed = { n: 0 };
  pureChecks(passed);
  await dbChecks(passed);
  console.log(`=== Semua ${passed.n} asersi atribusi biaya lolos ===`);
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error("Uji atribusi biaya GAGAL:", err);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
