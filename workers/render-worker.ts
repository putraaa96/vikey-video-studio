import { installGracefulShutdown } from "../core/ops/shutdown.js";
import { UnrecoverableError, Worker } from "bullmq";
import { renderPreview } from "../core/delivery/preview.js";
import { runCanary } from "../core/ops/canary.js";
import { incMetric } from "../core/ops/metrics.js";
import { classifyError } from "../core/ops/errors.js";
import { alertFromError } from "../core/ops/alerts.js";
import { DELIVERY_STAMP, checkSnapshotFresh, rendersDir } from "../core/delivery/index.js";
import { MOODBOARD_QUEUE_NAME, MoodboardJobData, RENDER_QUEUE_NAME, RenderJobData, redisConnection } from "../core/queue.js";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { renderMoodboardJpg } from "../core/storyboard/moodboard-jpg.js";
import { parsePresetSnapshot } from "../core/studio/presets.js";
import { getServeUrl } from "../video/renderer/remotion-api.js";
import { buildTimeline } from "../video/timeline/index.js";
import { renderVideo } from "../video/renderer/index.js";
import { prisma } from "../core/db.js";
import { writeHeartbeat } from "../core/studio/health.js";
import { childLogger } from "../core/logger/index.js";

const log = childLogger("render-worker");

/**
 * Dedicated render queue/worker, separate from the agent pipeline worker.
 * The main workflow calls buildTimeline/renderVideo inline for simplicity,
 * but exposing render as its own queue lets us re-render a job (e.g. after
 * a human reviewer manually edits scene text) without re-running the full
 * agent pipeline, and lets render work (CPU/FFmpeg-heavy) scale
 * independently from LLM-call-heavy agent work.
 */
const worker = new Worker<RenderJobData>(
  RENDER_QUEUE_NAME,
  async (job) => {
    // Fase 8: canary berjalan di antrian render (butuh Chromium + bundle), bukan di API.
    if (job.data.canary) return runCanary({ rebaseline: job.data.rebaseline });
    const { videoJobId, snapshotId, preview } = job.data;
    log.info({ jobId: job.id, videoJobId, snapshotId, preview }, "picked up render job");

    // Fase 7: preview dari storyboard saat ini (bukan deliverable; final.mp4 tidak disentuh).
    if (preview) { const r = await renderPreview(videoJobId); void incMetric("preview_jobs_ok"); return r; }

    // Fase 7: render dari snapshot LOCKED harus segar; basi -> gagal tanpa retry.
    let stamp: { snapshotId: string; snapshotHash: string; storyboardHash: string } | null = null;
    if (snapshotId) {
      const check = await checkSnapshotFresh(videoJobId, snapshotId);
      if (!check.ok) throw new UnrecoverableError(`${check.code}: ${check.reason}`);
      stamp = { snapshotId: check.snapshot.id, snapshotHash: check.snapshot.snapshotHash, storyboardHash: check.snapshot.storyboardHash };
    }

    const timeline = await buildTimeline(videoJobId);
    const result = await renderVideo(timeline);

    await prisma.videoJob.update({
      where: { id: videoJobId },
      data: { finalVideoPath: result.outputPath },
    });
    if (stamp) {
      // Tanda asal-usul render: video ini berasal dari snapshot mana.
      await writeFile(path.join(rendersDir(videoJobId), DELIVERY_STAMP), JSON.stringify({ ...stamp, renderedAt: new Date().toISOString() }, null, 2));
    }

    return result;
  },
  {
    connection: redisConnection,
    concurrency: parseInt(process.env.RENDER_WORKER_CONCURRENCY || "1", 10),
  },
);

const moodboardWorker = new Worker<MoodboardJobData>(
  MOODBOARD_QUEUE_NAME,
  async (job) => {
    const { videoJobId } = job.data;
    const scenes = await prisma.scene.findMany({ where: { videoJobId }, orderBy: { sceneIndex: "asc" } });
    const missing = scenes.filter((s) => !s.storyboardJson).map((s) => s.sceneIndex);
    if (!scenes.length || missing.length) throw new Error(`storyboard belum lengkap: scene ${missing.join(",")}`);
    const jobRow = await prisma.videoJob.findUnique({ where: { id: videoJobId }, select: { title: true, stylePresetJson: true } });
    const jpg = await renderMoodboardJpg(
      scenes.map((s) => ({ sceneIndex: s.sceneIndex, startSecond: s.startSecond, endSecond: s.endSecond, voiceOver: s.voiceOver, storyboard: s.storyboardJson })),
      { title: jobRow?.title ?? undefined, theme: parsePresetSnapshot(jobRow?.stylePresetJson).theme },
    );
    const dir = path.resolve("storage", "moodboards");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, `${videoJobId}.jpg`), jpg);
    return { bytes: jpg.length };
  },
  { connection: redisConnection, concurrency: 1 },
);
moodboardWorker.on("failed", (job, err) => log.error({ jobId: job?.id, err: String(err) }, "moodboard job failed"));

worker.on("completed", (job) => {
  log.info({ jobId: job.id }, "render job completed");
  if (!job.data.canary && !job.data.preview) void incMetric("render_jobs_ok");
});
worker.on("failed", (job, err) => {
  log.error({ jobId: job?.id, err: String(err) }, "render job failed");
  if (!job || job.data.canary) return; // canary punya alert sendiri
  void incMetric("render_jobs_failed");
  const c = classifyError(err, "render");
  void alertFromError(c, { kind: "RENDER_FAILED", title: `${job.data.preview ? "Preview" : "Render"} ${job.data.videoJobId.slice(0, 8)} gagal`, videoJobId: job.data.videoJobId, detail: String(err) });
});

// Tahap F: heartbeat untuk health check halaman Sistem (TTL 90s, tiap 30s).
writeHeartbeat("render-worker");
const heartbeatTimer = setInterval(() => writeHeartbeat("render-worker"), 30_000);
heartbeatTimer.unref();

// Pemanasan bundle Remotion di latar (webpack di container bisa ~3 menit); job pertama tidak menanggungnya.
getServeUrl().then(() => log.info("remotion bundle siap"), (err) => log.warn({ err: String(err) }, "pemanasan bundle remotion gagal (akan dicoba lagi saat render)"));

// Fase 8: canary terjadwal (CANARY_INTERVAL_MIN menit; 0 = mati). Run pertama merekam baseline.
const canaryEveryMin = Math.max(0, parseInt(process.env.CANARY_INTERVAL_MIN ?? "360", 10));
if (canaryEveryMin > 0) {
  const tick = () => { runCanary().catch((err) => log.warn({ err: String(err) }, "canary terjadwal gagal dijalankan")); };
  setTimeout(tick, 90_000).unref();
  setInterval(tick, canaryEveryMin * 60_000).unref();
}

log.info("render-worker started, waiting for jobs...");

installGracefulShutdown([
  () => clearInterval(heartbeatTimer),
  () => worker.close(),
  () => moodboardWorker.close(),
], { name: "render-worker" });
