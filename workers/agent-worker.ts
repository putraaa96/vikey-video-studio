import { Worker } from "bullmq";
import { AGENT_QUEUE_NAME, AgentPipelineJobData, IDEAS_QUEUE_NAME, StudioIdeasJobData, redisConnection } from "../core/queue.js";
import { runWorkflow } from "../core/orchestrator/workflow-engine.js";
import { processIdeaRequest } from "../core/studio/ideas.js";
import { writeHeartbeat } from "../core/studio/health.js";
import { childLogger } from "../core/logger/index.js";
import { getServeUrl } from "../video/renderer/remotion-api.js";
import { REVISE_QUEUE_NAME, ReviseJobData } from "../core/queue.js";
import { installGracefulShutdown } from "../core/ops/shutdown.js";
import { reviseSceneVoice } from "../core/revision/voice-revision.js";
import { editSceneStoryboard, EditsSchema } from "../core/revision/storyboard-edit.js";
import { prisma } from "../core/db.js";
import { classifyError } from "../core/ops/errors.js";
import { alertFromError } from "../core/ops/alerts.js";
import { incMetric } from "../core/ops/metrics.js";

const log = childLogger("agent-worker");

// This worker owns the "brains" of the pipeline: planning, research,
// script, production JSON, asset resolution, review, and repair. It calls
// into the workflow engine which itself invokes the renderer synchronously
// for simplicity (see render-worker.ts for the alternative pattern of a
// dedicated render queue, wired up but not required for the default flow).
const worker = new Worker<AgentPipelineJobData>(
  AGENT_QUEUE_NAME,
  async (job) => {
    log.info({ jobId: job.id, videoJobId: job.data.videoJobId }, "picked up agent pipeline job");
    await runWorkflow(job.data.videoJobId);
  },
  {
    connection: redisConnection,
    concurrency: parseInt(process.env.AGENT_WORKER_CONCURRENCY || "2", 10),
  },
);

worker.on("completed", (job) => log.info({ jobId: job.id }, "agent pipeline job completed"));
worker.on("failed", (job, err) => log.error({ jobId: job?.id, err: String(err) }, "agent pipeline job failed"));

// Tahap D lapisan Studio: pembuat ide topik. Additive worker instance pada
// proses yang SAMA — panggilan LLM tetap hanya terjadi di agent-worker,
// tidak pernah di API. Tanpa retry otomatis (attempts: 1 di queue) agar
// tidak pernah dobel-spending; pengguna bisa mencoba lagi dari UI.
const ideasWorker = new Worker<StudioIdeasJobData>(
  IDEAS_QUEUE_NAME,
  async (job) => {
    log.info({ jobId: job.id, requestId: job.data.requestId }, "picked up studio idea request");
    await processIdeaRequest(job.data.requestId);
  },
  {
    connection: redisConnection,
    concurrency: 1,
  },
);
ideasWorker.on("completed", (job) => log.info({ jobId: job.id }, "studio idea request completed"));
ideasWorker.on("failed", (job, err) => log.error({ jobId: job?.id, err: String(err) }, "studio idea request failed"));

// Fase 7: revisi VO satu beat (TTS ulang + storyboard beat dibangun ulang).
const reviseWorker = new Worker<ReviseJobData>(
  REVISE_QUEUE_NAME,
  async (job) => {
    const { videoJobId, sceneIndex, voiceOver, requestId, kind, edits } = job.data;
    log.info({ jobId: job.id, videoJobId, sceneIndex, kind: kind ?? "voice" }, "picked up revision");
    try {
      if (kind === "edit") {
        const r = await editSceneStoryboard({ videoJobId, sceneIndex, edits: EditsSchema.parse(edits), requestId });
        void incMetric("revision_jobs_ok");
        return r;
      }
      const r = await reviseSceneVoice({ videoJobId, sceneIndex, voiceOver: voiceOver ?? "", requestId });
      void incMetric("revision_jobs_ok");
      return r;
    } catch (err) {
      await prisma.storyboardEvent.updateMany({ where: { videoJobId, requestId }, data: { result: "FAILED", reason: String(err).slice(0, 400) } }).catch(() => undefined);
      void incMetric("revision_jobs_failed");
      await alertFromError(classifyError(err), { kind: "REVISION_FAILED", title: `Revisi VO beat ${sceneIndex} gagal`, videoJobId, detail: String(err) }).catch(() => undefined);
      throw err;
    }
  },
  { connection: redisConnection, concurrency: 1 },
);
reviseWorker.on("failed", (job, err) => log.error({ jobId: job?.id, err: String(err) }, "voice revision failed"));

// Tahap F: heartbeat untuk health check halaman Sistem (TTL 90s, tiap 30s).
writeHeartbeat("agent-worker");
const heartbeatTimer = setInterval(() => writeHeartbeat("agent-worker"), 30_000);
heartbeatTimer.unref();

// Pemanasan bundle Remotion di latar: render inline pada job pertama tidak menanggung ~3 menit webpack.
if (process.env.REMOTION_PREWARM !== "0") {
  getServeUrl().then(() => log.info("remotion bundle siap"), (err) => log.warn({ err: String(err) }, "pemanasan bundle remotion gagal (dicoba lagi saat render)"));
}

log.info("agent-worker started, waiting for jobs...");

installGracefulShutdown([
  () => clearInterval(heartbeatTimer),
  () => worker.close(),
  () => ideasWorker.close(),
  () => reviseWorker.close(),
], { name: "agent-worker" });
