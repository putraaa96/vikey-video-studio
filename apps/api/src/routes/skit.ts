import { FastifyInstance } from "fastify";
import { SKIT_PATTERNS } from "../../../../agents/skit/patterns.js";
import { skitStudioEnabled } from "../../../../core/skit/input.js";
import { prisma } from "../../../../core/db.js";

/** Pola dari job skit terbaru (terbaru dulu), agar opsi "Acak" menghindari yang baru dipakai. */
async function recentPatternIds(limit = 10): Promise<number[]> {
  try {
    const jobs = await prisma.videoJob.findMany({ where: { jobType: "SKIT" }, orderBy: { createdAt: "desc" }, take: limit, select: { skit: true } });
    return jobs.map((j) => (j.skit as { patternId?: number } | null)?.patternId).filter((id): id is number => typeof id === "number");
  } catch {
    return [];
  }
}

/**
 * Skit Studio: data form "Buat" (daftar pola dari bank pola + status saklar).
 * Bank pola statis di agents/skit/patterns.ts; DB hanya untuk `recent` (tanpa LLM).
 */
export async function skitRoutes(app: FastifyInstance) {
  app.get("/skit/patterns", async () => ({
    enabled: skitStudioEnabled(),
    patterns: SKIT_PATTERNS.map(({ id, group, name, example }) => ({ id, group, name, example })),
    recent: await recentPatternIds(),
  }));
}
