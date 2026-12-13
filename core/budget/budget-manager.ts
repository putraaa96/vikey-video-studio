import { prisma } from "../db.js";
import { env } from "../env.js";
import { childLogger } from "../logger/index.js";

const log = childLogger("budget-manager");

export type BudgetPool = "economy" | "premium";

function todayUtcDateOnly(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function limitFor(pool: BudgetPool): number {
  return pool === "economy" ? env.dailyBudgetEconomyUsd : env.dailyBudgetPremiumUsd;
}

/**
 * Budget pools reset at 00:00 UTC daily (a fresh budget_usage_daily row per
 * user+pool+date). There is NO silent downgrade: if a caller requests the
 * premium pool and it's exhausted, the gateway does not quietly substitute
 * an economy model — it surfaces WAITING_BUDGET so the orchestrator can
 * decide (queue, notify, or fail the job) explicitly.
 */
async function getOrCreateUsageRow(pool: BudgetPool, userId?: string) {
  const date = todayUtcDateOnly();
  const key = { userId: userId ?? null, date, budgetPool: pool } as const;

  let row = await prisma.budgetUsageDaily.findFirst({
    where: { userId: userId ?? null, date, budgetPool: pool },
  });

  if (!row) {
    row = await prisma.budgetUsageDaily.create({
      data: {
        userId: userId ?? undefined,
        date,
        budgetPool: pool,
        limitUsd: limitFor(pool),
        spentUsd: 0,
        status: "OK",
      },
    });
  }
  return row;
}

export async function checkAndReserveBudget(
  pool: BudgetPool,
  userId?: string,
): Promise<{ allowed: boolean; remainingUsd: number }> {
  const row = await getOrCreateUsageRow(pool, userId);
  const remaining = row.limitUsd - row.spentUsd;

  if (remaining <= 0) {
    if (row.status !== "WAITING_BUDGET") {
      await prisma.budgetUsageDaily.update({ where: { id: row.id }, data: { status: "WAITING_BUDGET" } });
    }
    return { allowed: false, remainingUsd: 0 };
  }

  return { allowed: true, remainingUsd: remaining };
}

export async function applySpend(pool: BudgetPool, amountUsd: number, userId?: string) {
  const row = await getOrCreateUsageRow(pool, userId);
  const newSpent = row.spentUsd + amountUsd;
  const status = newSpent >= row.limitUsd ? "WAITING_BUDGET" : "OK";

  await prisma.budgetUsageDaily.update({
    where: { id: row.id },
    data: { spentUsd: newSpent, status },
  });

  if (status === "WAITING_BUDGET") {
    log.warn({ pool, userId, spentUsd: newSpent, limitUsd: row.limitUsd }, "budget pool now exhausted for today");
  }
}
