import { FastifyInstance } from "fastify";
import { prisma } from "../../../../core/db.js";
import { env } from "../../../../core/env.js";
import { childLogger } from "../../../../core/logger/index.js";
import { logJobEvent } from "../../../../core/studio/job-logs.js";
import { checkGateway, readHeartbeat } from "../../../../core/studio/health.js";
import { diskStats } from "../../../../core/studio/maintenance.js";
import {
  backupDir,
  deleteBackup,
  isSafeBackupName,
  listBackups,
  pruneBackups,
  runBackup,
} from "../../../../core/studio/backup.js";
import { dryRunCleanup, executeCleanup, planSignature, type CleanupPlan } from "../../../../core/studio/maintenance.js";
import { Redis } from "ioredis";

const log = childLogger("api:system");

/** Koneksi Redis sesaat (health check tanpa memengaruhi queue produksi). */
async function pingRedis(): Promise<{ ok: boolean; detail: string }> {
  const redis = new Redis(env.redisUrl, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
    retryStrategy: () => null,
  });
  const t0 = Date.now();
  try {
    await redis.connect();
    const pong = await redis.ping();
    return { ok: pong === "PONG", detail: `pong ${Date.now() - t0}ms` };
  } catch (err) {
    return { ok: false, detail: String(err).slice(0, 120) };
  } finally {
    redis.disconnect();
  }
}

export async function systemRoutes(app: FastifyInstance) {
  // ---- Health komponen -------------------------------------------------------
  app.get("/system/health", async () => {
    const [dbT0] = [Date.now()];
    let db: { ok: boolean; detail: string };
    try {
      await prisma.$queryRaw`SELECT 1`;
      db = { ok: true, detail: `connected ${Date.now() - dbT0}ms` };
    } catch (err) {
      db = { ok: false, detail: String(err).slice(0, 120) };
    }

    const redis = await pingRedis();

    let agentWorker: { alive: boolean; ageSeconds: number | null };
    let renderWorker: { alive: boolean; ageSeconds: number | null };
    let gateway: { ok: boolean; status: string; httpStatus?: number };
    let disk: { path: string; totalGb: number; freeGb: number; alert: boolean };
    try {
      [agentWorker, renderWorker, gateway, disk] = await Promise.all([
        readHeartbeat("agent-worker"),
        readHeartbeat("render-worker"),
        checkGateway(),
        diskStats(),
      ]);
    } catch (err) {
      log.warn({ err: String(err) }, "health check parsial gagal");
      agentWorker = { alive: false, ageSeconds: null };
      renderWorker = { alive: false, ageSeconds: null };
      gateway = { ok: false, status: "tidak diperiksa" };
      disk = { path: env.storageRoot, totalGb: 0, freeGb: 0, alert: false };
    }

    return {
      time: new Date().toISOString(),
      components: {
        api: { ok: true, detail: "berjalan" },
        database: db,
        redis,
        // worker tanpa heartbeat (mis. image lama) -> "unknown", bukan gagal keras
        agentWorker: agentWorker.ageSeconds === null
          ? { ok: null, detail: "heartbeat tidak ditemukan (worker mungkin image lama)" }
          : { ok: agentWorker.alive, detail: `heartbeat ${agentWorker.ageSeconds}s lalu` },
        renderWorker: renderWorker.ageSeconds === null
          ? { ok: null, detail: "heartbeat tidak ditemukan (worker mungkin image lama)" }
          : { ok: renderWorker.alive, detail: `heartbeat ${renderWorker.ageSeconds}s lalu` },
        gateway,
        disk: { ok: !disk.alert, detail: `${disk.freeGb} GB bebas dari ${disk.totalGb} GB (${disk.path})`, ...disk },
      },
    };
  });

  // ---- Backup ------------------------------------------------------------------
  app.get("/system/backups", async () => {
    const backups = await listBackups();
    return {
      dir: backupDir(),
      keep: env.studioBackupKeep,
      scheduleHour: env.studioBackupHour,
      backups,
    };
  });

  app.post("/system/backups/run", async (_req, reply) => {
    try {
      const result = await runBackup();
      const pruned = await pruneBackups(env.studioBackupKeep);
      await logJobEvent({ source: "system", message: `backup DB dibuat (${result.file}, ${(result.bytes / 1024).toFixed(0)} KB)` });
      return { backup: result, pruned: pruned.removed };
    } catch (err) {
      reply.status(500);
      return { error: `backup gagal: ${String(err).slice(0, 200)}` };
    }
  });

  app.delete("/system/backups/:name", async (req, reply) => {
    const { name } = req.params as { name: string };
    if (!isSafeBackupName(name)) {
      reply.status(400);
      return { error: "nama file backup tidak valid" };
    }
    await deleteBackup(name);
    return { deleted: name };
  });

  // ---- Pembersihan (dry-run WAJIB dulu; eksekusi hanya dengan confirm) ---------
  app.get("/system/cleanup", async (req) => {
    const q = req.query as { olderThanDays?: string; maxStorageGb?: string };
    const plan = await dryRunCleanup({
      olderThanDays: q.olderThanDays !== undefined ? Number(q.olderThanDays) : undefined,
      maxStorageGb: q.maxStorageGb !== undefined ? Number(q.maxStorageGb) : undefined,
    });
    return plan;
  });

  app.post("/system/cleanup", async (req, reply) => {
    const body = (req.body ?? {}) as {
      olderThanDays?: number;
      maxStorageGb?: number;
      confirm?: boolean;
      signature?: string;
    };
    if (body.confirm !== true) {
      reply.status(400);
      return { error: "wajib confirm: true (lihat pratinjau dry-run lebih dulu)" };
    }
    if (typeof body.signature !== "string" || !body.signature) {
      reply.status(400);
      return { error: "wajib signature dari dry-run GET terakhir (pratinjau dulu, lalu kirim signature-nya)" };
    }
    // Rencana dihitung ULANG di server dari parameter yang dikirim; bila
    // isinya berbeda dari pratinjau yang dilihat pengguna (signature tidak
    // cocok), jangan hapus apa pun — kembalikan rencana terbaru (409).
    const plan = await dryRunCleanup({ olderThanDays: body.olderThanDays, maxStorageGb: body.maxStorageGb });
    if (plan.signature !== body.signature) {
      reply.status(409);
      return {
        error: "rencana pembersihan sudah berubah sejak pratinjau — periksa pratinjau baru lalu konfirmasi lagi",
        plan,
      };
    }
    const result = await executeCleanup(plan);
    await logJobEvent({
      source: "system",
      level: result.errors.length ? "warn" : "info",
      message: `pembersihan: ${result.removedFiles} item dihapus, ${(result.freedBytes / 1024 / 1024).toFixed(1)} MB dibebaskan${result.errors.length ? `, ${result.errors.length} error` : ""}`,
    });
    return { dryRun: plan, result };
  });
}
