import { FastifyInstance } from "fastify";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "../../../../core/db.js";
import { CreateVideoRequestSchema, StoryboardSchema } from "../../../../core/validator/schemas.js";
import { renderMoodboardJpg } from "../../../../core/storyboard/moodboard-jpg.js";
import { commitStoryboardVersion } from "../../../../core/storyboard/commit.js";
import { checkVideoLockVersions } from "../../../../core/storyboard/lock-gate.js";
import { claimIdempotency, completeIdempotency, releaseIdempotency } from "../../../../core/ops/idempotency.js";
import { collectProvenance } from "../../../../core/ops/provenance.js";
import { summarizeCost, type CostEventLite, type AgentOutputLite } from "../../../../core/cost/attribution.js";
import { staleScenes } from "../../../../core/storyboard/freshness.js";
import {
  createVideoJob,
  EnqueueVideoJob,
  defaultEnqueueVideoJob,
} from "../services/video-job-service.js";

/**
 * Implements the four endpoints required by the spec:
 *   POST   /videos             - create a job, enqueue the pipeline
 *   GET    /videos/:id         - fetch full job record
 *   GET    /videos/:id/status  - lightweight polling endpoint
 *   GET    /videos/:id/report  - quality review + cost report
 */
export async function videosRoutes(
  app: FastifyInstance,
  opts: { enqueue?: EnqueueVideoJob } = {},
) {
  const enqueue = opts.enqueue ?? defaultEnqueueVideoJob;
  const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const migrationStoryboard = (scene: { sceneIndex: number; voiceOver: string; textOverlay: string | null }) => {
    const words = scene.voiceOver.trim().split(/\s+/);
    const heading = scene.textOverlay?.trim() || words.slice(0, 4).join(" ");
    return StoryboardSchema.parse({
      version: "1.0", canvas: { width: 1080, height: 1920 }, layout: "explainer-cards", background: "#EFEDE8",
      elements: [
        { id: `s${scene.sceneIndex}-heading`, type: "heading", position: { x: 66, y: 250 }, size: { width: 948, height: 190 }, text: heading, color: "#111111", animation: "slideFromBottom" },
        { id: `s${scene.sceneIndex}-card`, type: "card", position: { x: 126, y: 580 }, size: { width: 828, height: 430 }, text: scene.voiceOver, color: "#FFFFFF", animation: "tiltSettle" },
        { id: `s${scene.sceneIndex}-sticker`, type: "sticker", position: { x: 300, y: 1080 }, size: { width: 480, height: 150 }, text: scene.sceneIndex === 0 ? "PERHATIKAN" : scene.sceneIndex === 3 ? "SIMPAN" : "LANJUT", color: "#FFD84A", animation: "stampHit" },
        { id: `s${scene.sceneIndex}-caption`, type: "caption", position: { x: 66, y: 1360 }, size: { width: 948, height: 150 }, text: scene.voiceOver, color: "#111111", animation: "fade" }
      ]
    });
  };

  app.post("/", async (req, reply) => {
    const parsed = CreateVideoRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      reply.status(400);
      return { error: "Invalid request body", details: parsed.error.flatten() };
    }
    /* Tahap E: key preset gaya dibaca langsung dari body (di luar skema inti,
       divalidasi di video-job-service -> 400 bila tidak dikenal). */
    const stylePresetRaw = (req.body as { stylePreset?: unknown } | null)?.stylePreset;
    const stylePreset = typeof stylePresetRaw === "string" && stylePresetRaw.trim() ? stylePresetRaw.trim() : undefined;
    /* Opsi maskot: default true bila tidak dikirim (job lama/perilaku lama). */
    const useMascotRaw = (req.body as { useMascot?: unknown } | null)?.useMascot;
    const useMascot = useMascotRaw === undefined ? undefined : useMascotRaw !== false;

    /* Gaya caption per video (opsional): bar | pages. Nilai lain diabaikan (= bawaan). */
    const captionStyleRaw = (req.body as { captionStyle?: unknown } | null)?.captionStyle;
    const captionStyle = captionStyleRaw === "pages" || captionStyleRaw === "bar" ? captionStyleRaw : undefined;

    /* Tema warna (opsional): id tema; nilai tak dikenal diabaikan oleh service. */
    const themeRaw = (req.body as { theme?: unknown } | null)?.theme;
    const theme = typeof themeRaw === "string" ? themeRaw : undefined;

    // Fase 8: Idempotency-Key — permintaan ulang tidak membuat job (dan biaya) ganda.
    const idemRaw = req.headers["idempotency-key"];
    const idem = typeof idemRaw === "string" && idemRaw.trim() ? idemRaw.trim().slice(0, 200) : null;
    if (idem) {
      const claim = await claimIdempotency("videos", idem);
      if (claim.status === "done") { reply.status(200); return { id: claim.value, idempotent: true }; }
      if (claim.status === "pending") { reply.status(409); return { error: "permintaan dengan Idempotency-Key ini sedang diproses" }; }
    }
    let job: Awaited<ReturnType<typeof createVideoJob>>;
    try {
      job = await createVideoJob({ ...parsed.data, stylePreset, useMascot, captionStyle, theme }, enqueue);
    } catch (err) {
      if (idem) await releaseIdempotency("videos", idem);
      throw err;
    }
    if (idem) await completeIdempotency("videos", idem, job.id);

    // Peringatan dini: provider baru saja menolak karena saldo/kuota habis → job ini kemungkinan gagal.
    const { getProviderStatus } = await import("../../../../core/ops/provider-status.js");
    const ps = await getProviderStatus();
    const warnings = ps.state === "quota" ? [`Saldo/kuota provider LLM terakhir ditolak${ps.availableText ? ` (tersedia ${ps.availableText})` : ""}; job ini kemungkinan gagal sampai saldo diisi. Setelah diisi, gunakan "Lanjutkan".`] : [];

    reply.status(202);
    return { id: job.id, state: job.state, createdAt: job.createdAt, ...(warnings.length ? { warnings } : {}) };
  });

  app.get("/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const job = await prisma.videoJob.findUnique({
      where: { id },
      include: { scenes: true, reviews: true, executionPlans: true },
    });
    if (!job) {
      reply.status(404);
      return { error: "video job not found" };
    }
    return job;
  });

  app.get("/:id/status", async (req, reply) => {
    const { id } = req.params as { id: string };
    const job = await prisma.videoJob.findUnique({
      where: { id },
      select: { id: true, state: true, errorMessage: true, updatedAt: true, finalVideoPath: true },
    });
    if (!job) {
      reply.status(404);
      return { error: "video job not found" };
    }
    return job;
  });

  app.get("/:id/report", async (req, reply) => {
    const { id } = req.params as { id: string };
    const job = await prisma.videoJob.findUnique({ where: { id } });
    if (!job) {
      reply.status(404);
      return { error: "video job not found" };
    }

    const [latestReview, scenes, costEvents, humanReviews, agentOutputs] = await Promise.all([
      prisma.review.findFirst({ where: { videoJobId: id }, orderBy: { createdAt: "desc" } }),
      prisma.scene.findMany({ where: { videoJobId: id }, orderBy: { sceneIndex: "asc" }, include: { repairAttempts: true } }),
      prisma.costEvent.findMany({ where: { videoJobId: id } }),
      prisma.humanReview.findMany({ where: { videoJobId: id } }),
      prisma.agentOutput.findMany({ where: { agentTask: { videoJobId: id } }, select: { taskHash: true, attemptNumber: true, isValid: true } }),
    ]);

    type CostEventRow = { type: string; costUsd: number };
    const totalCostUsd = (costEvents as CostEventRow[]).reduce((sum: number, e: CostEventRow) => sum + e.costUsd, 0);
    const costByType = (costEvents as CostEventRow[]).reduce((acc: Record<string, number>, e: CostEventRow) => {
      acc[e.type] = (acc[e.type] ?? 0) + e.costUsd;
      return acc;
    }, {} as Record<string, number>);

    // Fase 0: pecahan biaya per tahap/prompt/beat + retry terbuang (bukan tebakan).
    const breakdown = summarizeCost(
      costEvents.map((e) => ({
        type: e.type,
        provider: e.provider,
        model: e.model,
        unitsUsed: e.unitsUsed,
        costUsd: e.costUsd,
        metadata: (e.metadata ?? null) as CostEventLite["metadata"],
      })),
      agentOutputs as AgentOutputLite[],
    );

    return {
      videoJobId: id,
      state: job.state,
      finalVideoPath: job.finalVideoPath,
      quality: latestReview,
      scenes: scenes.map((s: { sceneIndex: number; status: string; repairAttempts: unknown[] }) => ({
        sceneIndex: s.sceneIndex,
        status: s.status,
        repairAttempts: s.repairAttempts.length,
      })),
      cost: { totalUsd: Number(totalCostUsd.toFixed(4)), byType: costByType, breakdown },
      humanReviewRequired: humanReviews.length > 0,
    };
  });

  // -----------------------------------------------------------------------
  // Canonical storyboard approval API. The approval UI and Remotion consume
  // the same storyboardJson snapshot; edits are blocked after LOCKED.
  // -----------------------------------------------------------------------
  app.get("/:id/storyboard", async (req, reply) => {
    const { id } = req.params as { id: string };
    const job = await prisma.videoJob.findUnique({
      where: { id },
      select: { id: true, state: true, scenes: { orderBy: { sceneIndex: "asc" } } },
    });
    if (!job) {
      reply.status(404);
      return { error: "video job not found" };
    }
    return {
      videoJobId: job.id,
      state: job.state,
      scenes: job.scenes.map((scene) => ({
        sceneIndex: scene.sceneIndex,
        storyboard: scene.storyboardJson,
        approvalStatus: scene.approvalStatus,
        approvedAt: scene.approvedAt,
        sceneType: scene.sceneType,
        startSecond: scene.startSecond,
        endSecond: scene.endSecond,
        voiceOver: scene.voiceOver,
        textOverlay: scene.textOverlay,
      })),
    };
  });

  app.patch("/:id/scenes/:sceneIndex/storyboard", async (req, reply) => {
    const { id, sceneIndex: rawIndex } = req.params as { id: string; sceneIndex: string };
    const sceneIndex = Number(rawIndex);
    if (!Number.isInteger(sceneIndex) || sceneIndex < 0) {
      reply.status(400);
      return { error: "sceneIndex must be a non-negative integer" };
    }
    const body = (req.body as { storyboard?: unknown; baseVersion?: number; requestId?: string } | null) ?? {};
    const candidate = body.storyboard ?? req.body;
    const scene = await prisma.scene.findFirst({ where: { videoJobId: id, sceneIndex } });
    if (!scene) {
      reply.status(404);
      return { error: "scene not found" };
    }
    if (scene.approvalStatus === "LOCKED") {
      reply.status(409);
      return { error: "scene storyboard is locked; unlock it before editing" };
    }
    const requestId = body.requestId ?? `edit-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const latest = await prisma.storyboardVersion.findFirst({ where: { sceneId: scene.id }, orderBy: { version: "desc" } });
    const currentVersion = latest?.version ?? 0;
    if (body.baseVersion !== undefined && body.baseVersion !== currentVersion) { reply.status(409); return { error: "stale storyboard version", currentVersion }; }
    const created = await prisma.$transaction(async (tx) => {
      const existingEvent = await tx.storyboardEvent.findUnique({ where: { videoJobId_requestId: { videoJobId: id, requestId } } });
      if (existingEvent) return { scene, version: latest, event: existingEvent };
      const committed = await commitStoryboardVersion({ db: tx, videoJobId: id, sceneId: scene.id, version: currentVersion + 1, value: candidate, freshness: { scriptBeatHash: scene.scriptBeatHash, pattern: null, prev: null } });
      const updatedScene = await tx.scene.findUniqueOrThrow({ where: { id: scene.id }, select: { sceneIndex: true, storyboardJson: true, approvalStatus: true, approvedAt: true } });
      const event = await tx.storyboardEvent.create({ data: { videoJobId: id, sceneId: scene.id, storyboardVersionId: committed.version.id, requestId, baseVersion: currentVersion, action: "EDIT_STORYBOARD", oldStoryboardHash: latest?.storyboardHash, newStoryboardHash: committed.result.storyboardHash, result: committed.result.status, reason: committed.result.reason } });
      const version = committed.version;
      return { scene: updatedScene, version, event };
    });
    return { ...created.scene, version: created.version?.version };
  });

  app.post("/:id/scenes/:sceneIndex/approve", async (req, reply) => {
    const { id, sceneIndex: rawIndex } = req.params as { id: string; sceneIndex: string };
    const sceneIndex = Number(rawIndex);
    const scene = await prisma.scene.findFirst({ where: { videoJobId: id, sceneIndex } });
    if (!scene) {
      reply.status(404);
      return { error: "scene not found" };
    }
    if (!scene.storyboardJson) {
      reply.status(409);
      return { error: "scene has no storyboard snapshot to approve" };
    }
    // Fase 7: hanya versi yang lulus gate (resolver + lint) boleh disetujui.
    const latestVersion = await prisma.storyboardVersion.findFirst({ where: { sceneId: scene.id }, orderBy: { version: "desc" } });
    if (latestVersion && latestVersion.gateStatus !== "PASS") {
      reply.status(409);
      return { error: "versi storyboard terbaru belum lulus gate; perbaiki dulu", gateStatus: latestVersion.gateStatus, gateReason: latestVersion.gateReason };
    }
    const updated = await prisma.scene.update({
      where: { id: scene.id },
      data: { approvalStatus: "APPROVED", approvedAt: new Date() },
      select: { sceneIndex: true, approvalStatus: true, approvedAt: true },
    });
    return updated;
  });

  app.post("/:id/scenes/:sceneIndex/lock", async (req, reply) => {
    const { id, sceneIndex: rawIndex } = req.params as { id: string; sceneIndex: string };
    const sceneIndex = Number(rawIndex);
    const scene = await prisma.scene.findFirst({ where: { videoJobId: id, sceneIndex } });
    if (!scene) {
      reply.status(404);
      return { error: "scene not found" };
    }
    if (scene.approvalStatus !== "APPROVED") {
      reply.status(409);
      return { error: "scene must be approved before it can be locked" };
    }
    return prisma.scene.update({
      where: { id: scene.id },
      data: { approvalStatus: "LOCKED" },
      select: { sceneIndex: true, approvalStatus: true, approvedAt: true },
    });
  });

  app.post("/:id/scenes/:sceneIndex/unlock", async (req, reply) => {
    const { id, sceneIndex: rawIndex } = req.params as { id: string; sceneIndex: string };
    const sceneIndex = Number(rawIndex);
    const scene = await prisma.scene.findFirst({ where: { videoJobId: id, sceneIndex } });
    if (!scene) {
      reply.status(404);
      return { error: "scene not found" };
    }
    return prisma.scene.update({
      where: { id: scene.id },
      data: { approvalStatus: "NEEDS_REVISION", approvedAt: null },
      select: { sceneIndex: true, approvalStatus: true, approvedAt: true },
    });
  });

  app.get("/:id/storyboard/versions", async (req) => {
    const { id } = req.params as { id: string };
    return { videoJobId: id, versions: await prisma.storyboardVersion.findMany({ where: { videoJobId: id }, orderBy: [{ sceneId: "asc" }, { version: "desc" }] }) };
  });

  app.post("/:id/storyboard/moodboard", async (req, reply) => {
    const { id } = req.params as { id: string };
    const job = await prisma.videoJob.findUnique({ where: { id }, include: { scenes: { orderBy: { sceneIndex: "asc" } } } });
    if (!job) { reply.status(404); return { error: "video job not found" }; }
    const missing = job.scenes.filter((s) => !s.storyboardJson).map((s) => s.sceneIndex);
    if (missing.length) { reply.status(409); return { error: "all scenes need storyboard before moodboard JPG can be generated", missingScenes: missing }; }
    // Fase 3: moodboard tidak boleh memakai storyboard yang teks beatnya sudah berubah.
    const stale = staleScenes(job.scenes.map((s) => ({ sceneIndex: s.sceneIndex, voiceOver: s.voiceOver, scriptBeatHash: s.scriptBeatHash })));
    if (stale.length) { reply.status(409); return { error: "storyboard basi: teks beat berubah setelah storyboard dibuat; bangun ulang beat tersebut", staleScenes: stale }; }
    // Render di render-worker (Chromium + Remotion); API menunggu hasilnya.
    const { moodboardQueue, MOODBOARD_QUEUE_NAME, redisConnection } = await import("../../../../core/queue.js");
    const { QueueEvents } = await import("bullmq");
    const events = new QueueEvents(MOODBOARD_QUEUE_NAME, { connection: redisConnection.duplicate() });
    try {
      const queued = await moodboardQueue.add("moodboard", { videoJobId: id });
      const result = (await queued.waitUntilFinished(events, 240_000)) as { bytes: number };
      return { videoJobId: id, url: `/videos/${id}/storyboard/moodboard.jpg`, bytes: result.bytes };
    } catch (error) {
      reply.status(502);
      return { error: error instanceof Error ? error.message : String(error) };
    } finally {
      await events.close();
    }
  });

  app.post("/:id/storyboard/bootstrap", async (req, reply) => {
    const { id } = req.params as { id: string };
    const job = await prisma.videoJob.findUnique({ where: { id }, include: { scenes: { orderBy: { sceneIndex: "asc" } } } });
    if (!job) { reply.status(404); return { error: "video job not found" }; }
    const created: Array<{ sceneIndex: number; version: number }> = [];
    for (const scene of job.scenes) {
      if (scene.storyboardJson) continue;
      const storyboard = migrationStoryboard(scene); const hash = digest(storyboard);
      const version = await prisma.$transaction(async (tx) => {
        const committed = await commitStoryboardVersion({ db: tx, videoJobId: id, sceneId: scene.id, version: 1, value: storyboard, legacyReason: "MIGRATION_REQUIRED" });
        await tx.storyboardEvent.create({ data: { videoJobId: id, sceneId: scene.id, storyboardVersionId: committed.version.id, requestId: `bootstrap-${scene.id}`, baseVersion: 0, action: "MIGRATE_LEGACY_SCENE", newIntentHash: committed.result.intentHash, newStoryboardHash: committed.result.storyboardHash, result: committed.result.status, reason: committed.result.reason } });
        return committed.version;
      });
      created.push({ sceneIndex: scene.sceneIndex, version: version.version });
    }
    return { videoJobId: id, created, skipped: job.scenes.length - created.length };
  });

  app.get("/:id/storyboard/moodboard.jpg", async (req, reply) => {
    const { id } = req.params as { id: string };
    try { const jpg = await readFile(path.resolve("storage", "moodboards", `${id}.jpg`)); reply.type("image/jpeg"); return reply.send(jpg); }
    catch { reply.status(404); return { error: "moodboard JPG not generated" }; }
  });

  app.get("/:id/storyboard/events", async (req) => {
    const { id } = req.params as { id: string };
    return { videoJobId: id, events: await prisma.storyboardEvent.findMany({ where: { videoJobId: id }, orderBy: { createdAt: "desc" } }) };
  });

  app.get("/:id/storyboard/comments", async (req) => {
    const { id } = req.params as { id: string };
    return { videoJobId: id, comments: await prisma.storyboardComment.findMany({ where: { videoJobId: id }, orderBy: { createdAt: "asc" } }) };
  });

  app.post("/:id/scenes/:sceneIndex/storyboard/comment", async (req, reply) => {
    const { id, sceneIndex: rawIndex } = req.params as { id: string; sceneIndex: string };
    const body = req.body as { body?: unknown; actorId?: unknown };
    if (typeof body?.body !== "string" || !body.body.trim() || body.body.length > 2000) { reply.status(400); return { error: "comment body is required and must be <= 2000 chars" }; }
    const scene = await prisma.scene.findFirst({ where: { videoJobId: id, sceneIndex: Number(rawIndex) } });
    if (!scene) { reply.status(404); return { error: "scene not found" }; }
    return prisma.storyboardComment.create({ data: { videoJobId: id, sceneId: scene.id, actorId: typeof body.actorId === "string" ? body.actorId : null, body: body.body.trim() } });
  });

  app.post("/:id/scenes/:sceneIndex/storyboard/restore/:version", async (req, reply) => {
    const { id, sceneIndex: rawIndex, version: rawVersion } = req.params as { id: string; sceneIndex: string; version: string };
    const scene = await prisma.scene.findFirst({ where: { videoJobId: id, sceneIndex: Number(rawIndex) } });
    const source = scene ? await prisma.storyboardVersion.findFirst({ where: { sceneId: scene.id, version: Number(rawVersion) } }) : null;
    if (!scene || !source) { reply.status(404); return { error: "scene or storyboard version not found" }; }
    if (scene.approvalStatus === "LOCKED") { reply.status(409); return { error: "unlock creates a new draft; locked snapshot is immutable" }; }
    const next = (await prisma.storyboardVersion.findFirst({ where: { sceneId: scene.id }, orderBy: { version: "desc" } }))?.version ?? 0;
    const requestId = `restore-${source.id}-${next + 1}`;
    const sourceIntent = JSON.parse(JSON.stringify(source.intentJson));
    const sourceStoryboard = JSON.parse(JSON.stringify(source.storyboardJson));
    const created = await prisma.$transaction(async (tx) => {
      const committed = await commitStoryboardVersion({ db: tx, videoJobId: id, sceneId: scene.id, version: next + 1, value: sourceIntent, freshness: { scriptBeatHash: scene.scriptBeatHash, pattern: null, prev: null } });
      await tx.storyboardEvent.create({ data: { videoJobId: id, sceneId: scene.id, storyboardVersionId: committed.version.id, requestId, action: "RESTORE_VERSION", baseVersion: next, oldStoryboardHash: scene.storyboardJson ? digest(scene.storyboardJson) : null, newStoryboardHash: committed.result.storyboardHash, result: committed.result.status, reason: committed.result.reason ?? `restored version ${rawVersion}; approval not inherited` } });
      return committed.version;
    });
    return { version: created.version, approvalStatus: "READY_FOR_REVIEW" };
  });

  app.post("/:id/scenes/:sceneIndex/storyboard/regenerate", async (req, reply) => {
    const { id, sceneIndex: rawIndex } = req.params as { id: string; sceneIndex: string };
    const body = req.body as { storyboard?: unknown; requestId?: string };
    if (!body?.storyboard) { reply.status(400); return { error: "regenerate requires a storyboard" }; }
    const scene = await prisma.scene.findFirst({ where: { videoJobId: id, sceneIndex: Number(rawIndex) } });
    if (!scene) { reply.status(404); return { error: "scene not found" }; }
    const count = await prisma.storyboardEvent.count({ where: { sceneId: scene.id, action: "REGENERATE_BEAT" } });
    if (count >= 3) { reply.status(429); return { error: "regenerate limit reached", limit: 3 }; }
    const requestId = body.requestId ?? `regenerate-${scene.id}-${count + 1}`;
    const latest = await prisma.storyboardVersion.findFirst({ where: { sceneId: scene.id }, orderBy: { version: "desc" } });
    const version = await prisma.$transaction(async (tx) => {
      const committed = await commitStoryboardVersion({ db: tx, videoJobId: id, sceneId: scene.id, version: (latest?.version ?? 0) + 1, value: body.storyboard, freshness: { scriptBeatHash: scene.scriptBeatHash, pattern: null, prev: null } });
      await tx.storyboardEvent.create({ data: { videoJobId: id, sceneId: scene.id, storyboardVersionId: committed.version.id, requestId, action: "REGENERATE_BEAT", baseVersion: latest?.version ?? 0, oldStoryboardHash: latest?.storyboardHash, newStoryboardHash: committed.result.storyboardHash, result: committed.result.status, reason: committed.result.reason } });
      return committed.version;
    });
    return { version: version.version, regenerateCount: count + 1, limit: 3, approvalStatus: "READY_FOR_REVIEW" };
  });

  app.post("/:id/storyboard/video-lock", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body as { acceptHeuristicTiming?: boolean } | null) ?? {};
    const job = await prisma.videoJob.findUnique({ where: { id }, include: { scenes: { orderBy: { sceneIndex: "asc" } } } });
    if (!job) { reply.status(404); return { error: "video job not found" }; }
    const blocked = job.scenes.filter((s) => s.approvalStatus !== "LOCKED").map((s) => s.sceneIndex);
    if (blocked.length) { reply.status(409); return { error: "all scenes must be LOCKED before video lock", blockingScenes: blocked }; }
    // Fase 3: snapshot tidak boleh dikunci dari storyboard yang teks beatnya basi.
    const stale = staleScenes(job.scenes.map((s) => ({ sceneIndex: s.sceneIndex, voiceOver: s.voiceOver, scriptBeatHash: s.scriptBeatHash })));
    if (stale.length) { reply.status(409); return { error: "storyboard basi: teks beat berubah setelah storyboard dibuat; bangun ulang sebelum lock", staleScenes: stale }; }
    const latestVersions = await Promise.all(job.scenes.map((s) => prisma.storyboardVersion.findFirst({ where: { sceneId: s.id }, orderBy: { version: "desc" } })));
    const lockGate = checkVideoLockVersions(latestVersions, body.acceptHeuristicTiming === true);
    if (!lockGate.ok) { reply.status(409); return { error: lockGate.reason, blockingScenes: lockGate.indexes.map((i) => job.scenes[i].sceneIndex) }; }
    const heuristic = lockGate.heuristicIndexes.map((i) => ({ sceneIndex: job.scenes[i].sceneIndex }));
    if (heuristic.length) await prisma.storyboardEvent.create({ data: { videoJobId: id, requestId: `accept-heuristic-${Date.now()}`, action: "ACCEPT_HEURISTIC_TIMING", result: "ACCEPTED", reason: `accepted for scenes ${heuristic.map((x) => x.sceneIndex).join(",")}` } });
    const storyboardHash = digest(job.scenes.map((s) => ({ sceneIndex: s.sceneIndex, storyboard: s.storyboardJson })));
    const snapshotJson = { videoJobId: id, fps: 30, storyboardHash, scenes: job.scenes.map((s) => ({ sceneIndex: s.sceneIndex, storyboard: s.storyboardJson, voiceAssetPath: s.voiceAssetPath })) };
    // Fase 8: jejak asal-usul tercatat di snapshot (suara, font, aset, style bible).
    const prov = await collectProvenance(id).catch(() => null);
    const snapshot = await prisma.videoLockSnapshot.create({
      data: {
        videoJobId: id, snapshotHash: digest(snapshotJson), storyboardHash, fps: 30, snapshotJson,
        voiceAssetHash: prov?.voiceAssetHash ?? null, assetManifestHash: prov?.assetManifestHash ?? null,
        fontManifestHash: prov?.fontManifestHash ?? null, styleBibleId: prov?.styleBible ?? null,
      },
    });
    return { status: "LOCKED", snapshot };
  });
}
