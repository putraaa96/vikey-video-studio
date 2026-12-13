import { prisma } from "../db.js";
import { childLogger } from "../logger/index.js";
import { applySpend } from "../budget/budget-manager.js";
import type { CostMetadata } from "./attribution.js";
import { costGuard, beatCallLimit, jobCostAlertUsd } from "./guard.js";

const log = childLogger("cost-engine");

export type CostEventType =
  | "LLM_GENERATION"
  | "QA_REVIEW"
  | "ASSET_SEARCH"
  | "ASSET_QA"
  | "CONTINUITY_CHECK"
  | "VOICE_GENERATION"
  | "RENDER"
  | "STORAGE"
  | "BANDWIDTH"
  | "FALLBACK_COST";

export interface RecordCostEventInput {
  videoJobId?: string;
  userId?: string;
  type: CostEventType;
  provider?: string;
  model?: string;
  budgetPool: "economy" | "premium";
  unitsUsed: number;
  costUsd: number;
  /**
   * Fase 0: metadata atribusi (agent/stage/promptVersion/attemptNumber/
   * taskHash/sceneIndex) supaya biaya bisa dipecah per tahap, per beat, dan
   * memisahkan biaya retry yang terbuang. Lihat core/cost/attribution.ts.
   */
  metadata?: CostMetadata;
}

/**
 * Every single external operation in the pipeline (LLM call, asset search,
 * voice synthesis, render, storage write, ...) must create a cost_events
 * row. This is what lets the Budget Manager, billing, and post-hoc
 * profitability analysis all work off one ledger instead of guesswork.
 */
export async function recordCostEvent(input: RecordCostEventInput) {
  const event = await prisma.costEvent.create({
    data: {
      videoJobId: input.videoJobId,
      userId: input.userId,
      type: input.type,
      provider: input.provider,
      model: input.model,
      budgetPool: input.budgetPool,
      unitsUsed: input.unitsUsed,
      costUsd: input.costUsd,
      metadata: input.metadata as any,
    },
  });

  await applySpend(input.budgetPool, input.costUsd, input.userId);

  // Fase 8: alert sekali per job bila total biaya melewati target
  // (JOB_COST_ALERT_USD; 0 = mati). Query total murah (indeks video_job_id).
  if (input.videoJobId) {
    const alertUsd = jobCostAlertUsd();
    if (alertUsd > 0) {
      const agg = await prisma.costEvent.aggregate({ where: { videoJobId: input.videoJobId }, _sum: { costUsd: true } });
      const total = agg._sum.costUsd ?? 0;
      const guard = costGuard({ beatCalls: {}, jobTotalUsd: total }, beatCallLimit(), alertUsd);
      if (guard.alert) {
        const { raiseAlert } = await import("../ops/alerts.js");
        await raiseAlert({ kind: "BUDGET", severity: "warn", title: `Biaya job melewati target`, detail: guard.alert, videoJobId: input.videoJobId }).catch(() => undefined);
      }
    }
  }

  log.debug({ type: input.type, costUsd: input.costUsd, budgetPool: input.budgetPool }, "cost event recorded");
  return event;
}
