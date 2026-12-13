import Fastify, { FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import { env } from "../../../core/env.js";
import { childLogger } from "../../../core/logger/index.js";
import { videosRoutes } from "./routes/videos.js";
import { deliveryRoutes } from "./routes/delivery.js";
import { opsRoutes } from "./routes/ops.js";
import { assetsRoutes } from "./routes/assets.js";
import { healthRoutes } from "./routes/health.js";
import { studioRoutes } from "./routes/studio.js";
import { batchRoutes } from "./routes/batches.js";
import { ideasRoutes, EnqueueIdeaRequest } from "./routes/ideas.js";
import { presetsRoutes } from "./routes/presets.js";
import { qualityRoutes } from "./routes/quality.js";
import { systemRoutes } from "./routes/system.js";
import { skitRoutes } from "./routes/skit.js";
import { staticRoutes } from "./static.js";
import { EnqueueVideoJob, defaultEnqueueVideoJob } from "./services/video-job-service.js";

const log = childLogger("api");

export interface BuildAppOptions {
  /**
   * How created jobs are enqueued. Defaults to the production BullMQ queue.
   * Offline tests inject a spy here so no job ever reaches the production
   * Redis queue (where live workers would pick it up and spend money).
   */
  enqueue?: EnqueueVideoJob;
  /** Same contract for studio idea requests (Tahap D). */
  enqueueIdea?: EnqueueIdeaRequest;
}

export function buildApp(opts: BuildAppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: false, bodyLimit: 5 * 1024 * 1024 });

  const enqueue = opts.enqueue ?? defaultEnqueueVideoJob;

  app.setErrorHandler((err, _req, reply) => {
    log.error({ err: String(err) }, "unhandled route error");
    const status = (err as any).statusCode ?? 500;
    reply.status(status).send({ error: err.message ?? "Internal Server Error" });
  });

  // CORS hanya untuk origin lokal (UI dilayani dari origin yang sama).
  // `origin: true` dulu mengizinkan SITUS APAPUN di internet memanggil API
  // lokal ini via JS browser (CSRF: hapus video, pembersihan, job berbayar).
  app.register(cors, {
    origin: (origin, cb) => {
      const allowed =
        !origin || // curl / fetch same-origin / health check tanpa header Origin
        /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(origin);
      cb(null, allowed);
    },
  });
  app.register(healthRoutes);
  app.register(staticRoutes);
  app.register(videosRoutes, { prefix: "/videos", enqueue });
  app.register(deliveryRoutes, { prefix: "/videos" });
  app.register(opsRoutes);
  app.register(assetsRoutes);
  app.register(studioRoutes);
  app.register(batchRoutes, { prefix: "/studio" });
  app.register(ideasRoutes, { prefix: "/studio", enqueueIdea: opts.enqueueIdea });
  app.register(presetsRoutes, { prefix: "/studio" });
  // Tahap G: endpoint rating (GET/PUT /videos/:id/rating) + ringkasan
  // /studio/quality — didaftarkan TANPA prefix seperti studio.ts.
  app.register(qualityRoutes);
  app.register(systemRoutes, { prefix: "/studio" });
  app.register(skitRoutes, { prefix: "/studio" });

  return app;
}
