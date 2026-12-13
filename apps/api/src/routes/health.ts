import { FastifyInstance } from "fastify";
import { prisma } from "../../../../core/db.js";

export async function healthRoutes(app: FastifyInstance) {
  app.get("/health", async () => {
    return { status: "ok", service: "vikey-video-studio", buildId: process.env.BUILD_ID ?? "dev", time: new Date().toISOString() };
  });

  app.get("/health/db", async (_req, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return { status: "ok", db: "connected" };
    } catch (err) {
      reply.status(503);
      return { status: "error", db: "unreachable", error: String(err) };
    }
  });
}
