import { FastifyInstance } from "fastify";
import { prisma } from "../../../../core/db.js";
import {
  IDEA_DEFAULT_COUNT,
  IDEA_MAX_COUNT,
  IDEA_MIN_COUNT,
  flagDuplicates,
  normalizeIdeaTopic,
} from "../../../../core/studio/ideas.js";

/**
 * Tahap D lapisan Studio: endpoint pembuat ide topik.
 * API HANYA membuat baris permintaan + enqueue — LLM dipanggil agent-worker.
 * `enqueueIdea` injectable supaya test offline memakai spy (Redis produksi
 * tidak pernah disentuh dari test).
 */

export type EnqueueIdeaRequest = (requestId: string) => Promise<unknown>;

export const defaultEnqueueIdeaRequest: EnqueueIdeaRequest = async (requestId) => {
  const { ideasQueue } = await import("../../../../core/queue.js");
  return ideasQueue.add("generate-ideas", { requestId }, { jobId: requestId });
};

const LIST_LIMIT_DEFAULT = 10;
const LIST_LIMIT_MAX = 50;

/** Topik job existing (normalisasi sama seperti sisi UI) untuk penanda duplikat. */
async function existingTopicsForDupCheck(): Promise<string[]> {
  const rows = await prisma.videoJob.findMany({
    orderBy: { createdAt: "desc" },
    take: 500,
    select: { title: true, topic: true },
  });
  return rows.flatMap((r) => [r.topic, r.title]).filter((t): t is string => Boolean(t));
}

export async function ideasRoutes(
  app: FastifyInstance,
  opts: { enqueueIdea?: EnqueueIdeaRequest } = {},
) {
  const enqueueIdea = opts.enqueueIdea ?? defaultEnqueueIdeaRequest;

  // ---- Buat permintaan ide -------------------------------------------------
  app.post("/ideas", async (req, reply) => {
    const body = (req.body ?? {}) as { niche?: unknown; audience?: unknown; count?: unknown };
    const niche = typeof body.niche === "string" ? body.niche.trim() : "";
    if (niche.length < 3 || niche.length > 200) {
      reply.status(400);
      return { error: "niche wajib diisi (3-200 karakter)" };
    }
    const audience = typeof body.audience === "string" && body.audience.trim() ? body.audience.trim() : null;
    if (audience && audience.length > 200) {
      reply.status(400);
      return { error: "audiens maksimal 200 karakter" };
    }
    let count = IDEA_DEFAULT_COUNT;
    if (body.count !== undefined && body.count !== null && body.count !== "") {
      count = Number(body.count);
      if (!Number.isInteger(count) || count < IDEA_MIN_COUNT || count > IDEA_MAX_COUNT) {
        reply.status(400);
        return { error: `count harus bilangan bulat ${IDEA_MIN_COUNT}-${IDEA_MAX_COUNT}` };
      }
    }

    const row = await prisma.studioIdeaRequest.create({
      data: { niche, audience, requestedCount: count, status: "PENDING" },
    });
    await enqueueIdea(row.id);
    reply.status(202);
    return { id: row.id, status: row.status, requestedCount: row.requestedCount };
  });

  // ---- Daftar permintaan terakhir ------------------------------------------
  app.get("/ideas", async (req) => {
    const q = req.query as { limit?: string };
    const limit = Math.min(Math.max(parseInt(q.limit ?? "", 10) || LIST_LIMIT_DEFAULT, 1), LIST_LIMIT_MAX);
    const rows = await prisma.studioIdeaRequest.findMany({
      orderBy: { createdAt: "desc" },
      take: limit,
    });
    return {
      requests: rows.map((r) => ({
        id: r.id,
        niche: r.niche,
        audience: r.audience,
        status: r.status,
        requestedCount: r.requestedCount,
        ideasCount: Array.isArray((r.ideasJson as { topics?: unknown[] } | null)?.topics)
          ? (r.ideasJson as { topics: unknown[] }).topics.length
          : null,
        errorMessage: r.errorMessage,
        createdAt: r.createdAt,
      })),
    };
  });

  // ---- Detail permintaan + penanda duplikat --------------------------------
  app.get("/ideas/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const row = await prisma.studioIdeaRequest.findUnique({ where: { id } });
    if (!row) {
      reply.status(404);
      return { error: "permintaan ide tidak ditemukan" };
    }
    const topics = Array.isArray((row.ideasJson as { topics?: unknown } | null)?.topics)
      ? ((row.ideasJson as { topics: string[] }).topics as string[])
      : [];
    const dupFlags = topics.length ? flagDuplicates(topics, await existingTopicsForDupCheck()) : [];
    return {
      id: row.id,
      niche: row.niche,
      audience: row.audience,
      status: row.status,
      requestedCount: row.requestedCount,
      model: row.modelUsed,
      errorMessage: row.errorMessage,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      ideas: topics.map((topic, i) => ({ topic, duplicate: dupFlags[i] ?? false })),
    };
  });

  // ---- Hapus permintaan (riwayat UI) ----------------------------------------
  app.delete("/ideas/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const row = await prisma.studioIdeaRequest.findUnique({ where: { id } });
    if (!row) {
      reply.status(404);
      return { error: "permintaan ide tidak ditemukan" };
    }
    await prisma.studioIdeaRequest.delete({ where: { id } });
    return { deleted: id };
  });
}

/* normalisasi diekspor via modul core; dipakai ulang test sisi API */
export { normalizeIdeaTopic };
