import { rm, stat } from "node:fs/promises";
import path from "node:path";
import { createReadStream } from "node:fs";
import { FastifyInstance, FastifyReply } from "fastify";
import { prisma } from "../../../../core/db.js";
import { env } from "../../../../core/env.js";
import { childLogger } from "../../../../core/logger/index.js";
import { logJobEvent, listJobLogs } from "../../../../core/studio/job-logs.js";

const log = childLogger("api:studio");

const JOB_LIST_DEFAULT_LIMIT = 50;
const JOB_LIST_MAX_LIMIT = 200;

function rendersRoots(): string[] {
  // finalVideoPath is written by the renderer as
  // path.join(env.storageRoot, "renders", jobId, "final.mp4") inside the
  // container. When reading from the host against a container-written DB
  // the value is relative, so also accept <cwd>/storage/renders.
  return [
    path.resolve(env.storageRoot, "renders"),
    path.resolve(process.cwd(), "storage", "renders"),
  ];
}

/**
 * Resolves a job's final.mp4 for serving, with a hard guard: only a file
 * named final.mp4 directly under a renders root is ever served, no matter
 * what the DB row contains (path traversal / tampered rows stay unreadable).
 */
async function resolveFinalVideo(finalVideoPath: string | null): Promise<string | null> {
  if (!finalVideoPath) return null;
  const abs = path.isAbsolute(finalVideoPath)
    ? path.resolve(finalVideoPath)
    : path.resolve(process.cwd(), finalVideoPath);
  if (path.basename(abs) !== "final.mp4") return null;
  const allowed = rendersRoots();
  if (!allowed.some((root) => abs.startsWith(root + path.sep))) return null;
  try {
    const st = await stat(abs);
    if (!st.isFile()) return null;
  } catch {
    return null;
  }
  return abs;
}

async function sendMedia(reply: FastifyReply, filePath: string, download: boolean, jobId: string) {
  const st = await stat(filePath);
  reply.header("Content-Type", "video/mp4");
  reply.header("Content-Length", st.size);
  reply.header("Accept-Ranges", "none");
  reply.header(
    "Content-Disposition",
    download
      ? `attachment; filename="vikey-${jobId}.mp4"`
      : `inline; filename="vikey-${jobId}.mp4"`,
  );
  return reply.send(createReadStream(filePath));
}

export async function studioRoutes(app: FastifyInstance) {
  // ---- Daftar job (ringan, untuk dashboard) ------------------------------
  app.get("/studio/jobs", async (req) => {
    const q = req.query as { limit?: string };
    const limit = Math.min(
      Math.max(parseInt(q.limit ?? "", 10) || JOB_LIST_DEFAULT_LIMIT, 1),
      JOB_LIST_MAX_LIMIT,
    );

    const jobs = await prisma.videoJob.findMany({
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        title: true,
        topic: true,
        state: true,
        durationTarget: true,
        finalVideoPath: true,
        errorMessage: true,
        stylePresetKey: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    const costRows = await prisma.costEvent.groupBy({
      by: ["videoJobId"],
      where: { videoJobId: { in: jobs.map((j) => j.id) } },
      _sum: { costUsd: true },
    });
    const costByJob = new Map(
      costRows.map((r) => [r.videoJobId, Number((r._sum.costUsd ?? 0).toFixed(4))]),
    );

    return {
      jobs: jobs.map((j) => ({
        ...j,
        costUsd: costByJob.get(j.id) ?? 0,
        hasVideo: Boolean(j.finalVideoPath) && j.state === "DONE",
      })),
    };
  });

  // ---- Budget hari ini per pool ------------------------------------------
  app.get("/studio/budget", async () => {
    const now = new Date();
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

    const pools = [
      { pool: "economy", limitUsd: env.dailyBudgetEconomyUsd },
      { pool: "premium", limitUsd: env.dailyBudgetPremiumUsd },
    ] as const;

    const rows = await prisma.budgetUsageDaily.findMany({
      where: { userId: null, date },
    });

    return {
      date: date.toISOString().slice(0, 10),
      pools: pools.map(({ pool, limitUsd }) => {
        const row = rows.find((r) => r.budgetPool === pool);
        const spentUsd = row?.spentUsd ?? 0;
        return {
          pool,
          limitUsd,
          spentUsd: Number(spentUsd.toFixed(4)),
          remainingUsd: Number(Math.max(limitUsd - spentUsd, 0).toFixed(4)),
          status: row?.status ?? "OK",
        };
      }),
    };
  });

  // ---- Hapus job (data + file final.mp4) ----------------------------------
  app.delete("/videos/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const job = await prisma.videoJob.findUnique({ where: { id } });
    if (!job) {
      reply.status(404);
      return { error: "video job not found" };
    }

    // cost_events are detached (videoJobId -> NULL) rather than deleted so
    // daily budget accounting stays intact; everything else cascades.
    await prisma.videoJob.delete({ where: { id } });
    await logJobEvent({ source: "api", message: `job ${id} dihapus dari UI (file ikut dihapus)` });

    let removedFiles = 0;
    for (const root of rendersRoots()) {
      const dir = path.join(root, id);
      try {
        await rm(dir, { recursive: true, force: true });
        removedFiles++;
      } catch {
        // directory may not exist on this root — fine
      }
    }

    log.info({ videoJobId: id, removedFiles }, "video job deleted via studio");
    return { deleted: id };
  });

  // ---- Log per job (tersaring dari kunci; Tahap F) ---------------------------
  // Didaftarkan TANPA prefix supaya path-nya /videos/:id/logs (dipakai UI).
  app.get("/videos/:id/logs", async (req, reply) => {
    const { id } = req.params as { id: string };
    const q = req.query as { limit?: string };
    const job = await prisma.videoJob.findUnique({ where: { id }, select: { id: true } });
    if (!job) {
      reply.status(404);
      return { error: "video job not found" };
    }
    const logs = await listJobLogs(id, Math.min(parseInt(q.limit ?? "", 10) || 100, 300));
    return { logs };
  });

  // ---- Stream / unduh final.mp4 -------------------------------------------
  app.get("/videos/:id/media", async (req, reply) => {
    const { id } = req.params as { id: string };
    const query = req.query as { dl?: string };
    const job = await prisma.videoJob.findUnique({
      where: { id },
      select: { id: true, finalVideoPath: true },
    });
    if (!job) {
      reply.status(404);
      return { error: "video job not found" };
    }
    const filePath = await resolveFinalVideo(job.finalVideoPath);
    if (!filePath) {
      reply.status(404);
      return { error: "video file not available for this job" };
    }
    return sendMedia(reply, filePath, query.dl === "1", id);
  });
}
