import { FastifyInstance } from "fastify";
import { flagScript } from "../../../../core/content/claim-check.js";
import { checkpointReport, resumeFailedJob } from "../../../../core/orchestrator/resume.js";
import { EditsSchema, isEditablePath } from "../../../../core/revision/storyboard-edit.js";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { prisma } from "../../../../core/db.js";
import { buildDeliveryPackage, checkSnapshotFresh, computeStoryboardHash, rendersDir } from "../../../../core/delivery/index.js";
import { MAX_VO_CHARS, normalizeVoiceOver } from "../../../../core/revision/voice-revision.js";
import { env } from "../../../../core/env.js";
import { isBackupVoice } from "../../../../video/voice-engine/provider-of.js";

/**
 * Fase 7 — delivery & revisi.
 *   GET  /videos/:id/delivery                    paket serah-terima
 *   GET  /videos/:id/thumbnail.jpg               thumbnail
 *   GET  /videos/:id/render-manifest.json        manifest render
 *   GET  /videos/:id/captions.srt | captions.vtt caption halaman (SRT/VTT)
 *   POST /videos/:id/render                      render dari snapshot LOCKED segar
 *   POST /videos/:id/scenes/:sceneIndex/voice    revisi VO satu beat
 *   GET  /videos/:id/revisions                   riwayat revisi VO
 */
/**
 * Antre job render dengan jobId deterministik (dedup untuk job yang masih
 * menunggu/berjalan). Job yang sudah selesai/gagal DIBUANG dulu: tanpa ini
 * BullMQ mengembalikan job lama dan permintaan baru tidak pernah dijalankan
 * (mis. storyboard berubah lalu kembali ke hash yang sama).
 */
async function enqueueDedup(name: string, data: { videoJobId: string; snapshotId?: string; preview?: boolean }, jobId: string) {
  const { renderQueue } = await import("../../../../core/queue.js");
  const existing = await renderQueue.getJob(jobId);
  if (existing) {
    const state = await existing.getState();
    if (state === "active" || state === "waiting" || state === "delayed" || state === "waiting-children") return { job: existing, reused: true };
    await existing.remove().catch(() => undefined);
  }
  return { job: await renderQueue.add(name, data, { jobId }), reused: false };
}

export async function deliveryRoutes(app: FastifyInstance) {
  // Klaim berisiko pada naskah (heuristik deterministik; bukan pengecekan fakta).
  app.get("/:id/claims", async (req, reply) => {
    const { id } = req.params as { id: string };
    const scenes = await prisma.scene.findMany({ where: { videoJobId: id }, orderBy: { sceneIndex: "asc" }, select: { sceneIndex: true, voiceOver: true } });
    if (!scenes.length) { const j = await prisma.videoJob.findUnique({ where: { id }, select: { id: true } }); if (!j) { reply.status(404); return { error: "video job not found" }; } }
    return { videoJobId: id, note: "Penanda tinjauan manusia, bukan verifikasi fakta.", ...flagScript(scenes) };
  });

  // Checkpoint: apa yang sudah tersimpan dan akan dipakai ulang bila job dilanjutkan.
  app.get("/:id/checkpoints", async (req, reply) => {
    const { id } = req.params as { id: string };
    const rep = await checkpointReport(id);
    if (!rep) { reply.status(404); return { error: "video job not found" }; }
    return rep;
  });

  // Lanjutkan job FAILED dari checkpoint (tahap yang selesai dibaca dari cache; tanpa biaya LLM/TTS ulang).
  app.post("/:id/retry", async (req, reply) => {
    const { id } = req.params as { id: string };
    const { agentQueue } = await import("../../../../core/queue.js");
    const r = await resumeFailedJob(id, (jobId, data) => agentQueue.add("run-pipeline", data, { jobId }));
    if (!r.ok) { reply.status(r.code === "NOT_FOUND" ? 404 : 409); return { error: r.reason, code: r.code }; }
    reply.status(202);
    return { queuedJobId: r.queuedJobId, reusedLlmOutputs: r.reused, statusUrl: `/videos/${id}` };
  });

  app.get("/:id/delivery", async (req, reply) => {
    const { id } = req.params as { id: string };
    const pkg = await buildDeliveryPackage(id);
    if (!pkg) { reply.status(404); return { error: "video job not found" }; }
    return pkg;
  });

  const serveRenderFile = async (id: string, name: "thumbnail.jpg" | "render-manifest.json" | "captions.srt" | "captions.vtt", type: string, reply: import("fastify").FastifyReply) => {
    // nama file tetap (tidak dari input pengguna); id hanya dipakai sebagai nama folder terverifikasi di DB
    const job = await prisma.videoJob.findUnique({ where: { id }, select: { id: true } });
    if (!job) { reply.status(404); return { error: "video job not found" }; }
    const file = path.join(rendersDir(job.id), name);
    try {
      const st = await stat(file);
      if (!st.isFile()) throw new Error("bukan file");
      reply.header("Content-Type", type);
      reply.header("Content-Length", st.size);
      reply.header("Cache-Control", "no-cache");
      return reply.send(createReadStream(file));
    } catch {
      reply.status(404);
      return { error: `${name} belum tersedia` };
    }
  };
  app.get("/:id/thumbnail.jpg", async (req, reply) => serveRenderFile((req.params as { id: string }).id, "thumbnail.jpg", "image/jpeg", reply));
  app.get("/:id/captions.srt", async (req, reply) => serveRenderFile((req.params as { id: string }).id, "captions.srt", "application/x-subrip; charset=utf-8", reply));
  app.get("/:id/captions.vtt", async (req, reply) => serveRenderFile((req.params as { id: string }).id, "captions.vtt", "text/vtt; charset=utf-8", reply));
  app.get("/:id/render-manifest.json", async (req, reply) => serveRenderFile((req.params as { id: string }).id, "render-manifest.json", "application/json", reply));

  // Preview (bukan deliverable): render dari storyboard saat ini, memakai cache yang sama dengan final.
  app.post("/:id/preview", async (req, reply) => {
    const { id } = req.params as { id: string };
    const job = await prisma.videoJob.findUnique({ where: { id }, select: { id: true } });
    if (!job) { reply.status(404); return { error: "video job not found" }; }
    const scenes = await prisma.scene.findMany({ where: { videoJobId: id }, orderBy: { sceneIndex: "asc" }, select: { sceneIndex: true, storyboardJson: true } });
    const missing = scenes.filter((s) => !s.storyboardJson).map((s) => s.sceneIndex);
    if (!scenes.length || missing.length) { reply.status(409); return { error: "semua scene butuh storyboard sebelum preview", missingScenes: missing }; }
    const hash = computeStoryboardHash(scenes);
    const { job: queued, reused } = await enqueueDedup("preview", { videoJobId: id, preview: true }, `preview-${id}-${hash.slice(0, 24)}`);
    reply.status(202);
    return { previewJobId: queued.id, alreadyQueued: reused, storyboardHash: hash, label: "PREVIEW: belum LOCKED, bukan hasil akhir", statusUrl: `/videos/${id}/delivery` };
  });

  app.get("/:id/preview.mp4", async (req, reply) => {
    const { id } = req.params as { id: string };
    const job = await prisma.videoJob.findUnique({ where: { id }, select: { id: true } });
    if (!job) { reply.status(404); return { error: "video job not found" }; }
    const file = path.join(rendersDir(job.id), "preview.mp4");
    try {
      const st = await stat(file);
      if (!st.isFile()) throw new Error("bukan file");
      reply.header("Content-Type", "video/mp4");
      reply.header("Content-Length", st.size);
      reply.header("Cache-Control", "no-cache");
      return reply.send(createReadStream(file));
    } catch {
      reply.status(404);
      return { error: "preview belum tersedia" };
    }
  });

  app.post("/:id/render", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body as { snapshotId?: string } | null) ?? {};
    const job = await prisma.videoJob.findUnique({ where: { id }, select: { id: true } });
    if (!job) { reply.status(404); return { error: "video job not found" }; }
    const check = await checkSnapshotFresh(id, body.snapshotId);
    if (!check.ok) {
      reply.status(409);
      return { error: check.reason, code: check.code, blockingScenes: check.blockingScenes ?? [] };
    }
    // jobId deterministik per snapshot: permintaan ganda yang masih berjalan tidak merender dua kali.
    const { job: queued, reused } = await enqueueDedup("render-from-snapshot", { videoJobId: id, snapshotId: check.snapshot.id }, `render-${id}-${check.snapshot.snapshotHash.slice(0, 24)}`);
    reply.status(202);
    return { renderJobId: queued.id, alreadyQueued: reused, snapshotId: check.snapshot.id, snapshotHash: check.snapshot.snapshotHash, statusUrl: `/videos/${id}/delivery` };
  });

  app.post("/:id/scenes/:sceneIndex/voice", async (req, reply) => {
    const { id, sceneIndex: raw } = req.params as { id: string; sceneIndex: string };
    const sceneIndex = Number(raw);
    const body = (req.body as { voiceOver?: unknown; requestId?: string } | null) ?? {};
    if (!Number.isInteger(sceneIndex) || sceneIndex < 0) { reply.status(400); return { error: "sceneIndex must be a non-negative integer" }; }
    if (typeof body.voiceOver !== "string") { reply.status(400); return { error: "voiceOver (string) wajib" }; }
    const voiceOver = normalizeVoiceOver(body.voiceOver);
    if (voiceOver.length < 3 || voiceOver.length > MAX_VO_CHARS) { reply.status(400); return { error: `voiceOver harus 3–${MAX_VO_CHARS} karakter` }; }

    const scene = await prisma.scene.findFirst({ where: { videoJobId: id, sceneIndex } });
    if (!scene) { reply.status(404); return { error: "scene not found" }; }
    if (scene.approvalStatus === "LOCKED") { reply.status(409); return { error: "scene LOCKED; unlock dulu sebelum merevisi VO" }; }
    // Teks sama diizinkan HANYA untuk mencoba ulang suara utama pada beat yang memakai suara cadangan.
    const retryPrimary = scene.voiceOver === voiceOver && isBackupVoice(scene.voiceAssetPath, env.voiceProvider);
    if (scene.voiceOver === voiceOver && !retryPrimary) { reply.status(409); return { error: "voiceOver sama dengan yang sekarang; tidak ada perubahan" }; }

    const requestId = body.requestId ?? `revise-voice-${scene.id}-${Date.now()}`;
    const existing = await prisma.storyboardEvent.findUnique({ where: { videoJobId_requestId: { videoJobId: id, requestId } } });
    if (existing) { reply.status(200); return { requestId, result: existing.result, idempotent: true }; }
    const pending = await prisma.storyboardEvent.findFirst({ where: { sceneId: scene.id, action: "REVISE_VOICE", result: "QUEUED" } });
    if (pending) { reply.status(409); return { error: "revisi VO untuk beat ini masih berjalan", requestId: pending.requestId }; }

    await prisma.storyboardEvent.create({
      data: { videoJobId: id, sceneId: scene.id, requestId, action: "REVISE_VOICE", result: "QUEUED", reason: "menunggu worker", fieldChanges: { voiceOver: { from: scene.voiceOver, to: voiceOver } } },
    });
    const { reviseQueue } = await import("../../../../core/queue.js");
    await reviseQueue.add("revise-voice", { videoJobId: id, sceneIndex, voiceOver, requestId }, { jobId: requestId });
    reply.status(202);
    return { requestId, result: "QUEUED", statusUrl: `/videos/${id}/revisions` };
  });

  // Edit cepat storyboard (teks / preset gerak masuk) → versi baru lewat resolver + lint (diproses worker).
  app.post("/:id/scenes/:sceneIndex/edit", async (req, reply) => {
    const { id, sceneIndex: raw } = req.params as { id: string; sceneIndex: string };
    const sceneIndex = Number(raw);
    if (!Number.isInteger(sceneIndex) || sceneIndex < 0) { reply.status(400); return { error: "sceneIndex must be a non-negative integer" }; }
    const body = (req.body as { edits?: unknown; requestId?: string } | null) ?? {};
    const parsed = EditsSchema.safeParse(body.edits);
    if (!parsed.success) { reply.status(400); return { error: "edits tidak valid", issues: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`) }; }
    const bad = parsed.data.find((e) => "path" in e && !isEditablePath(e.path));
    if (bad && "path" in bad) { reply.status(400); return { error: `jalur "${bad.path}" tidak boleh diubah` }; }
    const scene = await prisma.scene.findFirst({ where: { videoJobId: id, sceneIndex } });
    if (!scene) { reply.status(404); return { error: "scene not found" }; }
    if (scene.approvalStatus === "LOCKED") { reply.status(409); return { error: "scene LOCKED; buka kunci dulu sebelum mengedit" }; }
    const pending = await prisma.storyboardEvent.findFirst({ where: { sceneId: scene.id, action: { in: ["REVISE_VOICE", "EDIT_STORYBOARD_UI"] }, result: "QUEUED" } });
    if (pending) { reply.status(409); return { error: "masih ada revisi berjalan untuk beat ini", requestId: pending.requestId }; }
    const requestId = body.requestId ?? `edit-ui-${scene.id}-${Date.now()}`;
    const existing = await prisma.storyboardEvent.findUnique({ where: { videoJobId_requestId: { videoJobId: id, requestId } } });
    if (existing) { reply.status(200); return { requestId, result: existing.result, idempotent: true }; }
    await prisma.storyboardEvent.create({ data: { videoJobId: id, sceneId: scene.id, requestId, action: "EDIT_STORYBOARD_UI", result: "QUEUED", reason: "menunggu worker", fieldChanges: { edits: parsed.data } as never } });
    const { reviseQueue } = await import("../../../../core/queue.js");
    await reviseQueue.add("edit-storyboard", { videoJobId: id, sceneIndex, requestId, kind: "edit", edits: parsed.data }, { jobId: requestId });
    reply.status(202);
    return { requestId, result: "QUEUED", statusUrl: `/videos/${id}/revisions` };
  });

  app.get("/:id/revisions", async (req) => {
    const { id } = req.params as { id: string };
    const events = await prisma.storyboardEvent.findMany({
      where: { videoJobId: id, action: { in: ["REVISE_VOICE", "EDIT_STORYBOARD_UI"] } },
      orderBy: { createdAt: "desc" },
      select: { requestId: true, sceneId: true, action: true, result: true, reason: true, fieldChanges: true, createdAt: true },
    });
    return { videoJobId: id, revisions: events };
  });
}
