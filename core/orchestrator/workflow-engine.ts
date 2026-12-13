import { prisma } from "../db.js";
import { childLogger } from "../logger/index.js";
import { transitionJob } from "../state-machine/video-job-fsm.js";
import { runPlannerAgent } from "../../agents/planner/index.js";
import { runResearchAgent } from "../../agents/research/index.js";
import { runScriptAgent } from "../../agents/script/index.js";
import { runProductionAgent, runProductionAgentV4, useProductionV4 } from "../../agents/production/index.js";
import { runStoryboardPipeline } from "../../agents/storyboard/index.js";
import { createSceneScaffold } from "../storyboard/scaffold.js";
import { runAssetAgent } from "../../agents/asset/index.js";
import { runReviewAgent } from "../../agents/review/index.js";
import { runRepairAgent } from "../../agents/repair/index.js";
import { buildTimeline } from "../../video/timeline/index.js";
import { lintTimeline } from "../../video/qa/timeline-lint.js";
import { renderVideo } from "../../video/renderer/index.js";
import { cleanupJobRenderArtifacts } from "../../video/retention.js";
import { env } from "../env.js";
import { parsePresetSnapshot } from "../studio/presets.js";
import { classifyError } from "../ops/errors.js";
import { alertFromError } from "../ops/alerts.js";
import { logJobEvent } from "../studio/job-logs.js";
import { BriefSchema, Brief, CtaInstruction, defaultCtaFromTopic } from "../validator/schemas.js";

const log = childLogger("workflow-engine");

/**
 * Fase 1: membaca brief opsional job. Brief rusak/tidak valid TIDAK
 * menggagalkan job — dicatat lalu diperlakukan tanpa brief (CTA bawaan
 * aman dari topik), supaya kolom baru tidak pernah jadi titik gagal.
 */
export function parseJobBrief(raw: unknown): { brief: Brief | null; reason?: string } {
  if (raw === null || raw === undefined) return { brief: null };
  const parsed = BriefSchema.safeParse(raw);
  if (parsed.success) return { brief: parsed.data };
  return { brief: null, reason: parsed.error.message.slice(0, 300) };
}

/**
 * Runs the entire Vikey production pipeline for a single video job,
 * driving the state machine through every stage described in the
 * architecture: PLANNING -> GENERATING -> VALIDATING_JSON ->
 * ASSET_PROCESSING -> VOICE_PROCESSING -> RENDERING -> QUALITY_REVIEW ->
 * [SCENE_REPAIR -> CONTINUITY_CHECK]* -> READY_TO_RENDER -> DONE.
 *
 * This function is invoked by the agent-worker when it pulls a job off the
 * BullMQ queue. It is intentionally synchronous/sequential (one job at a
 * time) — parallelism comes from running multiple worker processes, not
 * from parallelizing stages of a single job, since most stages depend on
 * the previous stage's output.
 */
export async function runWorkflow(videoJobId: string): Promise<void> {
  const job = await prisma.videoJob.findUniqueOrThrow({ where: { id: videoJobId } });
  /* BullMQ mengulang job yang sudah lewat state apa pun (attempts queue) —
     reset ke CREATED supaya FSM legal lagi (perilaku sama dengan resume API):
     galat asli tidak tertutup InvalidTransitionError dan tahap yang sudah
     selesai dibaca dari cache taskHash (murah). */
  if (job.state !== "CREATED") {
    log.warn({ videoJobId, from: job.state }, "queue retry: reset ke CREATED (checkpoint dipakai ulang)");
    await prisma.videoJob.update({ where: { id: videoJobId }, data: { state: "CREATED", errorMessage: null } });
  }
  // Skit Studio: alur terpisah (dua tokoh, tanpa planner/research/storyboard).
  if (job.jobType === "SKIT") {
    const { runSkitWorkflow } = await import("../skit/workflow.js");
    return runSkitWorkflow(videoJobId);
  }
  const stylePreset = parsePresetSnapshot(job.stylePresetJson);

  try {
    // ---- PLANNING -------------------------------------------------------
    await transitionJob(videoJobId, "PLANNING");
    const plan = await runPlannerAgent({
      videoJobId,
      topic: job.topic,
      audience: job.audience ?? undefined,
      durationTarget: job.durationTarget ?? undefined,
    });
    await prisma.taskExecutionPlan.create({
      data: { videoJobId, planJson: plan as any },
    });

    // ---- GENERATING (research -> script) --------------------------------
    await transitionJob(videoJobId, "GENERATING");
    /* Audiens (kolom top-level job) mengalir ke research + script: diisi ->
       memengaruhi angle/contoh/bahasa; kosong -> blok prompt hilang. */
    const research = await runResearchAgent({
      videoJobId,
      topic: job.topic,
      contentGoal: plan.contentGoal,
      audience: job.audience ?? undefined,
    });
    /* Fase 1: brief opsional -> CTA ter-resolve. Tanpa brief: CTA bawaan
       aman bertipe save yang dibangun deterministik dari topik (bukan
       karangan LLM). Brief rusak -> tanpa brief + log, job tetap jalan. */
    const { brief, reason } = parseJobBrief(job.brief);
    if (reason) {
      log.warn({ videoJobId, reason }, "job.brief tidak valid; memakai CTA bawaan aman dari topik");
    }
    const cta: CtaInstruction = brief?.cta ?? defaultCtaFromTopic(job.topic);
    const script = await runScriptAgent({
      videoJobId,
      research,
      topic: job.topic,
      durationTarget: job.durationTarget ?? undefined,
      audience: job.audience ?? undefined,
      brief,
      cta,
    });

    // ---- VALIDATING_JSON (production JSON agent + zod, already validated
    //      inside runAgent, this transition documents the stage) ---------
    await transitionJob(videoJobId, "VALIDATING_JSON");
    /* Fase 5: PRODUCTION_MINIMAL=on -> lewati production agent; visual hanya
       dari storyboard pipeline. Default "off" — jalur lama utuh. */
    const production = env.productionMinimal === "on"
      ? null
      : useProductionV4()
        ? await runProductionAgentV4({
            videoJobId,
            script,
            durationTarget: job.durationTarget ?? undefined,
            brandName: brief?.brand?.name,
            useMascot: job.useMascot,
          })
        : await runProductionAgent({ videoJobId, script, durationTarget: job.durationTarget ?? undefined });

    // ---- ASSET_PROCESSING -------------------------------------------------
    await transitionJob(videoJobId, "ASSET_PROCESSING");
    if (production === null) {
      /* Fase 5: baris Scene dibuat deterministik dari script — nol LLM, nol
         API aset. Storyboard pipeline membangun visual tiap beat. */
      await createSceneScaffold({ videoJobId, script, durationTarget: job.durationTarget ?? undefined });
    } else {
      await runAssetAgent({ videoJobId, production });
    }

    // ---- VOICE_PROCESSING + RENDERING (timeline build includes voice) ---
    await transitionJob(videoJobId, "VOICE_PROCESSING");
    let timeline = await buildTimeline(videoJobId, stylePreset);
    if (useProductionV4()) timeline = await runStoryboardPipeline(videoJobId, timeline);

    await transitionJob(videoJobId, "RENDERING");
    let renderResult = await renderVideo(timeline);

    // ---- QUALITY_REVIEW / SCENE_REPAIR loop ------------------------------
    await transitionJob(videoJobId, "QUALITY_REVIEW");
    let lintIssues = lintTimeline(timeline);
    let review = await runReviewAgent({ videoJobId, script, lintIssues });

    let repairRounds = 0;
    let lastRepairSignature = "";
    const MAX_REPAIR_ROUNDS = env.sceneRepairLimit;

    while (review.decision === "NEEDS_REPAIR" && repairRounds < MAX_REPAIR_ROUNDS) {
      /* Fase 8 (live): guard anti-loop — bila round sebelumnya sudah
         memperbaiki SET scene yang sama dan review masih NEEDS_REPAIR untuk
         scene yang identik, repair tidak akan pernah "lulus" (mis. keluhan
         pacing dari teks yang tak terlihat review). Hentikan, serahkan ke
         manusia — hemat panggilan repair (model premium) + render berulang. */
      const repairSignature = review.scene_reviews
        .filter((s) => s.action === "repair")
        .map((s) => s.scene_id)
        .sort((a, b) => a - b)
        .join(",");
      if (repairSignature && repairSignature === lastRepairSignature) {
        await transitionJob(videoJobId, "HUMAN_REVIEW_REQUIRED");
        await prisma.humanReview.create({ data: { videoJobId, notes: "Perbaikan berulang pada scene yang sama tanpa perubahan penilaian; dihentikan agar tidak boros" } });
        log.warn({ videoJobId, repairSignature }, "repair loop terdeteksi (scene sama diulang); lanjut ke human review");
        return;
      }
      lastRepairSignature = repairSignature;

      await transitionJob(videoJobId, "SCENE_REPAIR");
      const repairSummary = await runRepairAgent({ videoJobId, review });

      if (repairSummary.requiresHumanReview) {
        await transitionJob(videoJobId, "HUMAN_REVIEW_REQUIRED");
        await prisma.humanReview.create({ data: { videoJobId, notes: "Scene repair limit exhausted" } });
        log.warn({ videoJobId }, "routed to human review after exhausting scene repair attempts");
        return;
      }

      // ---- CONTINUITY_CHECK: re-render + re-review after repairs --------
      await transitionJob(videoJobId, "CONTINUITY_CHECK");
      timeline = await buildTimeline(videoJobId, stylePreset);
      /* Teks scene yang diperbaiki berubah -> suara baru, token kata baru. Storyboard (judul, kartu,
         caption berhalaman, cue token) HARUS dibangun ulang untuk scene itu; kalau tidak layar tetap
         menampilkan teks lama sementara suara membacakan teks baru (terdeteksi di video nyata). */
      if (useProductionV4() && repairSummary.repairedSceneIds.length > 0) {
        timeline = await runStoryboardPipeline(videoJobId, timeline, { onlyScenes: repairSummary.repairedSceneIds });
      }
      await transitionJob(videoJobId, "RENDERING");
      renderResult = await renderVideo(timeline);

      await transitionJob(videoJobId, "QUALITY_REVIEW");
      lintIssues = lintTimeline(timeline);
      review = await runReviewAgent({ videoJobId, script, lintIssues });
      repairRounds++;
    }

    if (review.decision === "NEEDS_REPAIR") {
      await transitionJob(videoJobId, "HUMAN_REVIEW_REQUIRED");
      await prisma.humanReview.create({ data: { videoJobId, notes: "Max repair rounds reached" } });
      log.warn({ videoJobId }, "routed to human review after max repair rounds");
      return;
    }

    // ---- READY_TO_RENDER / DONE -----------------------------------------
    await transitionJob(videoJobId, "READY_TO_RENDER");
    await prisma.videoJob.update({ where: { id: videoJobId }, data: { finalVideoPath: renderResult.outputPath } });
    await transitionJob(videoJobId, "DONE");

    // Retention: intermediates (stock clips, shot segments, .ass, WAVs) are
    // disposable once the job is DONE — final.mp4 + DB metadata stay.
    await cleanupJobRenderArtifacts(videoJobId);

    log.info({ videoJobId, outputPath: renderResult.outputPath }, "video job complete");
  } catch (err) {
    log.error({ videoJobId, err: String(err) }, "workflow failed");
    const code = (err as any)?.code;
    if (code === "WAITING_BUDGET") {
      // Budget exhaustion is not a hard failure — leave the job in its
      // current state so a scheduled retry (after the daily reset) can
      // resume it, rather than marking it FAILED.
      log.warn({ videoJobId }, "job paused: WAITING_BUDGET");
      return;
    }
    // Fase 8: klasifikasi galat → job log terstruktur + alert (webhook/daftar ops).
    const classified = classifyError(err);
    await logJobEvent({ videoJobId, source: "system", level: "error", message: `[${classified.kind}${classified.retryable ? "" : ", tidak dapat diulang"}] ${classified.summary} — ${classified.action}` }).catch(() => undefined);
    await alertFromError(classified, { kind: "JOB_FAILED", title: `Job ${videoJobId.slice(0, 8)} gagal`, videoJobId, detail: String(err) }).catch(() => undefined);
    await transitionJob(videoJobId, "FAILED", { errorMessage: String(err) }).catch(() => {
      // If even the FAILED transition is illegal from the current state,
      // force-set it directly rather than losing the failure entirely.
      return prisma.videoJob.update({ where: { id: videoJobId }, data: { state: "FAILED", errorMessage: String(err) } });
    });
  }
}
