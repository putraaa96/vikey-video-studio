import { prisma } from "../../../../core/db.js";
import { env } from "../../../../core/env.js";
import { childLogger } from "../../../../core/logger/index.js";
import { logJobEvent } from "../../../../core/studio/job-logs.js";
import {
  createVideoJob,
  defaultEnqueueVideoJob,
  EnqueueVideoJob,
} from "../services/video-job-service.js";

const log = childLogger("batch-queue");

export const BATCH_MAX_TOPICS = 20;

// Job states that free the batch slot. HUMAN_REVIEW_REQUIRED counts as
// finished-from-the-queue's point of view (needs manual attention; retryable).
const TERMINAL_JOB_STATES = ["DONE", "FAILED", "HUMAN_REVIEW_REQUIRED"];

export interface SchedulerOptions {
  /** Injectable enqueue (tests spy on it; production uses the BullMQ queue). */
  enqueue?: EnqueueVideoJob;
  pollMs?: number;
  /**
   * How long a non-terminal job may sit without progress while the daily
   * budget is exhausted before the batch declares STOPPED_BUDGET and yields
   * the slot. The workflow engine leaves WAITING_BUDGET jobs paused forever,
   * so this is the scheduler's way of noticing that happened.
   */
  stallSeconds?: number;
  /** Injectable budget reader (tests stub it; production reads the DB). */
  budget?: typeof budgetSnapshot;
}

// ---- Budget ---------------------------------------------------------------

export async function budgetSnapshot() {
  const now = new Date();
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const rows = await prisma.budgetUsageDaily.findMany({ where: { userId: null, date } });

  const pools = (["economy", "premium"] as const).map((pool) => {
    const limitUsd = pool === "economy" ? env.dailyBudgetEconomyUsd : env.dailyBudgetPremiumUsd;
    const spentUsd = rows.find((r) => r.budgetPool === pool)?.spentUsd ?? 0;
    return { pool, spentUsd, limitUsd, remainingUsd: limitUsd - spentUsd };
  });

  return { date: date.toISOString().slice(0, 10), pools, exhausted: pools.some((p) => p.remainingUsd <= 0) };
}

// ---- Tick (satu langkah scheduler; dipanggil berkala / oleh test) ----------

/**
 * Advances the single active batch by at most one decision. Strictly
 * sequential: at most one item RUNNING across all batches, jobs are created
 * ONLY through createVideoJob (the POST /videos path), never any LLM call.
 */
export async function processActiveBatches(
  opts: { enqueue?: EnqueueVideoJob; stallSeconds?: number; budget?: typeof budgetSnapshot } = {},
): Promise<void> {
  const enqueue = opts.enqueue ?? defaultEnqueueVideoJob;
  const stallSeconds = opts.stallSeconds ?? 900;
  const readBudget = opts.budget ?? budgetSnapshot;

  const batch = await prisma.batchQueue.findFirst({
    where: { status: "RUNNING" },
    orderBy: { createdAt: "asc" },
  });
  if (!batch) return;

  const runningItem = await prisma.batchQueueItem.findFirst({
    where: { batchQueueId: batch.id, status: "RUNNING" },
  });

  // 1. If an item is in flight, check whether its job reached a terminal state.
  if (runningItem?.videoJobId) {
    const job = await prisma.videoJob.findUnique({ where: { id: runningItem.videoJobId } });
    if (job && TERMINAL_JOB_STATES.includes(job.state)) {
      if (job.state === "DONE") {
        await prisma.batchQueueItem.update({
          where: { id: runningItem.id },
          data: { status: "DONE", errorMessage: null },
        });
        await logJobEvent({ videoJobId: job.id, source: "batch", message: "item batch selesai" });
        log.info({ batchId: batch.id, itemId: runningItem.id, videoJobId: job.id }, "batch item done");
      } else {
        const reason = job.state === "HUMAN_REVIEW_REQUIRED"
          ? "perlu review manual (limit perbaikan scene tercapai)"
          : job.errorMessage ?? `job ${job.state}`;
        await prisma.batchQueueItem.update({
          where: { id: runningItem.id },
          data: { status: "FAILED", errorMessage: reason },
        });
        await logJobEvent({ videoJobId: job.id, source: "batch", level: "error", message: `item batch gagal: ${reason}` });
        log.warn({ batchId: batch.id, itemId: runningItem.id, videoJobId: job.id, reason }, "batch item failed");
      }
    } else if (job) {
      // 2. Still in flight: if today's budget ran out and the job shows no
      //    progress for `stallSeconds`, treat it as paused-by-budget.
      const budget = await readBudget();
      if (budget.exhausted) {
        const stalledMs = Date.now() - job.updatedAt.getTime();
        if (stalledMs > stallSeconds * 1000) {
          await prisma.batchQueueItem.update({
            where: { id: runningItem.id },
            data: {
              status: "PENDING",
              errorMessage: "dijeda: budget harian habis (job terakhir dihentikan pipeline); coba ulang untuk lanjut",
            },
          });
          await prisma.batchQueue.update({
            where: { id: batch.id },
            data: { status: "STOPPED_BUDGET", note: "Budget harian habis — lanjutkan besok (reset 00:00 UTC) atau naikkan DAILY_BUDGET_* lalu tekan Lanjutkan." },
          });
          log.warn({ batchId: batch.id }, "batch stopped: daily budget exhausted");
          return;
        }
      }
      return; // give the running job time
    }
  }

  // 3. No item in flight: start the next pending one, or finish the batch.
  const stillRunning = await prisma.batchQueueItem.findFirst({
    where: { batchQueueId: batch.id, status: "RUNNING" },
  });
  if (stillRunning) return;

  const next = await prisma.batchQueueItem.findFirst({
    where: { batchQueueId: batch.id, status: "PENDING" },
    orderBy: { orderIndex: "asc" },
  });

  if (!next) {
    await prisma.batchQueue.update({
      where: { id: batch.id },
      data: { status: "DONE" },
    });
    log.info({ batchId: batch.id }, "batch complete");
    return;
  }

  const budget = await readBudget();
  if (budget.exhausted) {
    await prisma.batchQueue.update({
      where: { id: batch.id },
      data: { status: "STOPPED_BUDGET", note: "Budget harian habis — lanjutkan besok (reset 00:00 UTC) atau naikkan DAILY_BUDGET_* lalu tekan Lanjutkan." },
    });
    log.warn({ batchId: batch.id }, "batch stopped before start: daily budget exhausted");
    return;
  }

  const job = await createVideoJob(
    { title: next.topic, ...(batch.stylePresetKey ? { stylePreset: batch.stylePresetKey } : {}) },
    enqueue,
  );
  await prisma.batchQueueItem.update({
    where: { id: next.id },
    data: { status: "RUNNING", videoJobId: job.id, errorMessage: null },
  });
  await logJobEvent({ videoJobId: job.id, source: "batch", message: `item batch #${next.orderIndex + 1} mulai dari antrean` });
  log.info({ batchId: batch.id, itemId: next.id, videoJobId: job.id }, "batch item started");
}

// ---- Lifecycle controls ----------------------------------------------------

export async function createBatch(topics: string[], name?: string, stylePreset?: string) {
  const cleaned = topics.map((t) => t.trim()).filter((t) => t.length > 0);
  if (cleaned.length === 0) throw Object.assign(new Error("Batch butuh minimal 1 topik"), { statusCode: 400 });
  if (cleaned.length > BATCH_MAX_TOPICS) {
    throw Object.assign(new Error(`Maksimal ${BATCH_MAX_TOPICS} topik per batch`), { statusCode: 400 });
  }

  /* Tahap E: preset gaya batch — key tidak dikenal ditolak SEBELUM baris
     dibuat (400), snapshot config disimpan untuk reproduksibilitas. */
  let presetKey: string | null = null;
  let presetJson: object | null = null;
  if (stylePreset) {
    const { resolveStylePreset } = await import("../../../../core/studio/presets.js");
    const resolved = await resolveStylePreset(stylePreset);
    if (!resolved) {
      throw Object.assign(new Error(`preset gaya tidak dikenal: ${stylePreset}`), { statusCode: 400 });
    }
    presetKey = resolved.key;
    presetJson = resolved.config as object;
  }

  const batch = await prisma.batchQueue.create({
    data: {
      name: name?.trim() || null,
      status: "RUNNING",
      stylePresetKey: presetKey,
      ...(presetJson ? { stylePresetJson: presetJson } : {}),
      items: {
        create: cleaned.map((topic, orderIndex) => ({ topic, orderIndex, status: "PENDING" })),
      },
    },
    include: { items: true },
  });
  log.info({ batchId: batch.id, topics: cleaned.length, stylePresetKey: presetKey }, "batch created");
  return batch;
}

/** Marks RUNNING items whose job already ended (best effort, used by pause/cancel). */
async function settleRunningItems(batchId: string) {
  const items = await prisma.batchQueueItem.findMany({
    where: { batchQueueId: batchId, status: "RUNNING", videoJobId: { not: null } },
  });
  for (const item of items) {
    if (!item.videoJobId) continue;
    const job = await prisma.videoJob.findUnique({ where: { id: item.videoJobId } });
    if (!job) continue;
    if (job.state === "DONE") {
      await prisma.batchQueueItem.update({ where: { id: item.id }, data: { status: "DONE" } });
    } else if (TERMINAL_JOB_STATES.includes(job.state)) {
      await prisma.batchQueueItem.update({
        where: { id: item.id },
        data: { status: "FAILED", errorMessage: job.errorMessage ?? `job ${job.state}` },
      });
    }
  }
}

export async function setBatchStatus(batchId: string, status: "PAUSED" | "RUNNING" | "CANCELLED") {
  const batch = await prisma.batchQueue.findUnique({ where: { id: batchId } });
  if (!batch) throw Object.assign(new Error("batch tidak ditemukan"), { statusCode: 404 });

  if (status === "CANCELLED") {
    await settleRunningItems(batchId);
    await prisma.batchQueueItem.updateMany({
      where: { batchQueueId: batchId, status: "PENDING" },
      data: { status: "CANCELLED", errorMessage: "dibatalkan dari UI" },
    });
  }

  const note =
    status === "RUNNING" ? null : status === "CANCELLED" ? "dibatalkan dari UI" : batch.note;
  return prisma.batchQueue.update({
    where: { id: batchId },
    data: { status, note },
  });
}

/**
 * Retry one item: creates a NEW job through the existing path (agent cache
 * makes the completed stages of the old topic cheap), then the item runs
 * again in queue order. The batch becomes RUNNING again if it had finished.
 */
export async function retryBatchItem(
  batchId: string,
  itemId: string,
  enqueue: EnqueueVideoJob = defaultEnqueueVideoJob,
  budget: typeof budgetSnapshot = budgetSnapshot,
) {
  const batch = await prisma.batchQueue.findUnique({ where: { id: batchId } });
  if (!batch) throw Object.assign(new Error("batch tidak ditemukan"), { statusCode: 404 });
  if (batch.status === "CANCELLED") {
    throw Object.assign(new Error("batch sudah dibatalkan"), { statusCode: 409 });
  }

  const item = await prisma.batchQueueItem.findUnique({ where: { id: itemId } });
  if (!item || item.batchQueueId !== batchId) {
    throw Object.assign(new Error("item tidak ditemukan"), { statusCode: 404 });
  }
  if (!["FAILED", "PENDING", "CANCELLED"].includes(item.status)) {
    throw Object.assign(new Error(`item berstatus ${item.status}, hanya gagal/menunggu yang bisa dicoba ulang`), { statusCode: 409 });
  }

  const running = await prisma.batchQueueItem.findFirst({
    where: { batchQueueId: batchId, status: "RUNNING" },
  });
  if (running) {
    throw Object.assign(new Error("masih ada item yang berjalan di batch ini"), { statusCode: 409 });
  }

  const budgetNow = await budget();
  if (budgetNow.exhausted) {
    throw Object.assign(new Error("budget harian habis — tidak ada job baru dibuat"), { statusCode: 402 });
  }

  const job = await createVideoJob(
    { title: item.topic, ...(batch.stylePresetKey ? { stylePreset: batch.stylePresetKey } : {}) },
    enqueue,
  );
  const [updatedItem, updatedBatch] = await prisma.$transaction([
    prisma.batchQueueItem.update({
      where: { id: item.id },
      data: { status: "RUNNING", videoJobId: job.id, errorMessage: null },
    }),
    prisma.batchQueue.update({
      where: { id: batchId },
      data: { status: "RUNNING", note: null },
    }),
  ]);
  log.info({ batchId, itemId, videoJobId: job.id }, "batch item retried");
  return { item: updatedItem, batch: updatedBatch, videoJobId: job.id };
}

// ---- Long-running loop (production) ----------------------------------------

export function startBatchScheduler(opts: SchedulerOptions = {}) {
  const pollMs = opts.pollMs ?? env.batchPollMs;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;

  async function loop() {
    if (stopped) return;
    try {
      await processActiveBatches(opts);
    } catch (err) {
      log.error({ err: String(err) }, "batch scheduler tick failed");
    }
    if (!stopped) timer = setTimeout(loop, pollMs);
  }

  timer = setTimeout(loop, pollMs);
  log.info({ pollMs }, "batch scheduler started");
  return {
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}
