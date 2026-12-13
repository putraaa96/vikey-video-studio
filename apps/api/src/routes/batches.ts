import { FastifyInstance } from "fastify";
import { prisma } from "../../../../core/db.js";
import {
  BATCH_MAX_TOPICS,
  budgetSnapshot,
  createBatch,
  retryBatchItem,
  setBatchStatus,
} from "../batch/queue-manager.js";

function badRequest(reply: any, msg: string) {
  reply.status(400);
  return { error: msg };
}

export async function batchRoutes(app: FastifyInstance) {
  // ---- Buat batch (1..20 topik) -------------------------------------------
  app.post("/batches", async (req, reply) => {
    const body = (req.body ?? {}) as { topics?: unknown; name?: unknown; stylePreset?: unknown };
    if (!Array.isArray(body.topics)) return badRequest(reply, "body harus { topics: string[] }");

    const topics = body.topics.map((t) => String(t)).filter((t) => t.trim().length > 0);
    if (topics.length === 0) return badRequest(reply, "minimal 1 topik");
    if (topics.length > BATCH_MAX_TOPICS) {
      return badRequest(reply, `maksimal ${BATCH_MAX_TOPICS} topik per batch`);
    }
    if (topics.some((t) => t.length > 300)) return badRequest(reply, "topik maksimal 300 karakter");

    const stylePreset = typeof body.stylePreset === "string" && body.stylePreset.trim() ? body.stylePreset.trim() : undefined;

    const batch = await createBatch(topics, typeof body.name === "string" ? body.name : undefined, stylePreset);
    reply.status(201);
    return {
      id: batch.id,
      status: batch.status,
      itemCount: batch.items.length,
      stylePresetKey: batch.stylePresetKey,
    };
  });

  // ---- Daftar batch (ringkas) ----------------------------------------------
  app.get("/batches", async () => {
    const batches = await prisma.batchQueue.findMany({
      orderBy: { createdAt: "desc" },
      take: 20,
      include: { items: { orderBy: { orderIndex: "asc" } } },
    });
    const budget = await budgetSnapshot();

    return {
      budget: { exhausted: budget.exhausted, pools: budget.pools },
      batches: batches.map((b) => ({
        id: b.id,
        name: b.name,
        status: b.status,
        note: b.note,
        stylePresetKey: b.stylePresetKey,
        createdAt: b.createdAt,
        counts: {
          total: b.items.length,
          pending: b.items.filter((i) => i.status === "PENDING").length,
          running: b.items.filter((i) => i.status === "RUNNING").length,
          done: b.items.filter((i) => i.status === "DONE").length,
          failed: b.items.filter((i) => i.status === "FAILED").length,
          cancelled: b.items.filter((i) => i.status === "CANCELLED").length,
        },
        items: b.items.map((i) => ({
          id: i.id,
          batchQueueId: i.batchQueueId,
          orderIndex: i.orderIndex,
          topic: i.topic,
          status: i.status,
          videoJobId: i.videoJobId,
          errorMessage: i.errorMessage,
        })),
      })),
    };
  });

  // ---- Kendali batch ---------------------------------------------------------
  app.post("/batches/:id/pause", async (req, reply) => {
    const { id } = req.params as { id: string };
    try {
      return await setBatchStatus(id, "PAUSED");
    } catch (err: any) {
      reply.status(err.statusCode ?? 500);
      return { error: err.message };
    }
  });

  app.post("/batches/:id/resume", async (req, reply) => {
    const { id } = req.params as { id: string };
    try {
      return await setBatchStatus(id, "RUNNING");
    } catch (err: any) {
      reply.status(err.statusCode ?? 500);
      return { error: err.message };
    }
  });

  app.post("/batches/:id/cancel", async (req, reply) => {
    const { id } = req.params as { id: string };
    try {
      return await setBatchStatus(id, "CANCELLED");
    } catch (err: any) {
      reply.status(err.statusCode ?? 500);
      return { error: err.message };
    }
  });

  app.post("/batches/:id/items/:itemId/retry", async (req, reply) => {
    const { id, itemId } = req.params as { id: string; itemId: string };
    try {
      return await retryBatchItem(id, itemId);
    } catch (err: any) {
      reply.status(err.statusCode ?? 500);
      return { error: err.message };
    }
  });
}
