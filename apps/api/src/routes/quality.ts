import { FastifyInstance } from "fastify";
import {
  RatingError,
  getRatingInfo,
  qualitySummary,
  rateJob,
} from "../../../../core/studio/quality.js";
import { isValidRating, sanitizeNote } from "../../../../core/studio/quality-stats.js";

/**
 * Tahap G lapisan Studio: umpan balik kualitas.
 * Didaftarkan TANPA prefix (seperti studio.ts):
 *   GET /videos/:id/rating  - rating tersimpan + versi yang akan dicatat
 *   PUT /videos/:id/rating  - simpan/ubah rating (1-5) + catatan opsional
 *   GET /studio/quality     - ringkasan statistik per versi & per preset
 */
export async function qualityRoutes(app: FastifyInstance) {
  app.get("/videos/:id/rating", async (req, reply) => {
    const { id } = req.params as { id: string };
    try {
      return await getRatingInfo(id);
    } catch (err) {
      if (err instanceof RatingError) {
        reply.status(err.statusCode);
        return { error: err.message };
      }
      throw err;
    }
  });

  app.put("/videos/:id/rating", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { rating?: unknown; note?: unknown };

    if (!isValidRating(body.rating)) {
      reply.status(400);
      return { error: "rating wajib bilangan bulat 1-5" };
    }
    const note = sanitizeNote(body.note);
    if (typeof body.note === "string" && body.note.trim().length > 500) {
      reply.status(400);
      return { error: "catatan maksimal 500 karakter" };
    }

    try {
      const result = await rateJob(id, body.rating, note);
      return {
        saved: true,
        created: result.created,
        rating: result.rating,
        note: result.note,
        versions: {
          workflowVersion: result.workflowVersion,
          promptVersion: result.promptVersion,
          schemaVersion: result.schemaVersion,
        },
        presetKey: result.presetKey,
      };
    } catch (err) {
      if (err instanceof RatingError) {
        reply.status(err.statusCode);
        return { error: err.message };
      }
      throw err;
    }
  });

  app.get("/studio/quality", async () => qualitySummary());
}
