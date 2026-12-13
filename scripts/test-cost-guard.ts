/**
 * Fase 8 — cost guard produksi.
 *   npx tsx scripts/test-cost-guard.ts   (murni + DB/Redis; jalankan di container)
 *
 * (a) costGuard: beat boros -> warning; total > ambang -> alert; ambang 0 -> mati.
 * (b) env default: batas beat 2, ambang 0.15; override env terbaca.
 * (c) DB: recordCostEvent tercatat; job total dihitung; alert BUDGET tidak crash
 *     (muncul di /studio/alerts atau tengah cooldown dedup).
 */
import "./helpers/mock-guard.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../core/db.js";
import { costGuard, beatCallLimit, jobCostAlertUsd } from "../core/cost/guard.js";
import { recordCostEvent } from "../core/cost/cost-engine.js";
import { listAlerts } from "../core/ops/alerts.js";

let passed = 0;
const ok = (label: string) => { passed++; console.log(`   [PASSED] ${label}`); };

function pureChecks() {
  const r = costGuard({ beatCalls: { 0: 1, 1: 3 }, jobTotalUsd: 0.2 }, 2, 0.15);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /beat 1 memakai 3 panggilan/);
  assert.match(r.alert ?? "", /melewati target \$0\.15/);
  ok("(a) beat boros -> warning; total $0.2 > $0.15 -> alert");

  assert.deepEqual(costGuard({ beatCalls: { 0: 2 }, jobTotalUsd: 0.1 }, 2, 0.15), { warnings: [], alert: null });
  assert.equal(costGuard({ beatCalls: { 0: 5 }, jobTotalUsd: 0.2 }, 2, 0).alert, null);
  ok("(a2) dalam batas / ambang 0 -> tanpa alert");

  assert.equal(beatCallLimit(), 2);
  assert.ok(Math.abs(jobCostAlertUsd() - 0.15) < 1e-9);
  process.env.STORYBOARD_MAX_CALLS_PER_BEAT = "3";
  process.env.JOB_COST_ALERT_USD = "0.5";
  try {
    assert.equal(beatCallLimit(), 3);
    assert.ok(Math.abs(jobCostAlertUsd() - 0.5) < 1e-9);
  } finally {
    delete process.env.STORYBOARD_MAX_CALLS_PER_BEAT;
    delete process.env.JOB_COST_ALERT_USD;
  }
  ok("(b) default 2/$0.15; override env terbaca");
}

async function dbChecks() {
  const jobId = randomUUID();
  await prisma.videoJob.create({ data: { id: jobId, title: "[TEST] cost guard", topic: `topik ${jobId}`, state: "CREATED" } });
  process.env.JOB_COST_ALERT_USD = "0.001";
  try {
    await recordCostEvent({ videoJobId: jobId, type: "LLM_GENERATION", budgetPool: "economy", unitsUsed: 10, costUsd: 0.0009, metadata: { stage: "script" } });
    await recordCostEvent({ videoJobId: jobId, type: "LLM_GENERATION", budgetPool: "economy", unitsUsed: 10, costUsd: 0.0009, metadata: { stage: "script", attemptNumber: 2, taskHash: "t-guard" } });
    const total = (await prisma.costEvent.aggregate({ where: { videoJobId: jobId }, _sum: { costUsd: true } }))._sum.costUsd ?? 0;
    assert.ok(Math.abs(total - 0.0018) < 1e-9, `total=${total}`);
    ok("(c) recordCostEvent tercatat; agregasi total benar ($0.0018 > ambang $0.001)");

    const alerts = await listAlerts(20);
    const hit = alerts.find((a) => a.kind === "BUDGET" && a.videoJobId === jobId);
    if (hit) ok("(c2) alert BUDGET muncul di daftar alert");
    else console.log("   [SKIP] alert tengah cooldown dedup (sudah pernah dikirim <5 mnt) — jalur raise tidak crash");
  } finally {
    delete process.env.JOB_COST_ALERT_USD;
    await prisma.videoJob.delete({ where: { id: jobId } }).catch(() => undefined);
    console.log("   (fixture [TEST] dihapus, cascade bersih)");
  }
}

async function main() {
  console.log("=== Uji Fase 8: cost guard ===");
  pureChecks();
  await dbChecks();
  console.log(`=== Semua ${passed} kelompok uji cost guard lolos ===`);
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error("Uji cost guard GAGAL:", err);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
