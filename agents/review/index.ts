import { prisma } from "../../core/db.js";
import { runAgent } from "../../core/orchestrator/run-agent.js";
import { ReviewOutputSchema, ReviewOutput, ScriptOutput } from "../../core/validator/schemas.js";
import type { LintIssue } from "../../video/qa/timeline-lint.js";
import { lintScript } from "../../core/script/lint.js";

export interface ReviewAgentInput {
  videoJobId: string;
  script: ScriptOutput;
  lintIssues?: LintIssue[];
}

/**
 * Fase 4: high-severity lint issues force NEEDS_REPAIR immediately without
 * calling LLM. Only TEXT_OVERLAP and OVERLAY_BEFORE_CUE are hard blockers;
 * other issues are passed to LLM as context but don't bypass the model.
 */
export function forceRepairFromLint(lintIssues: LintIssue[]): ReviewOutput | null {
  const hardBlockers = lintIssues.filter(
    (i) => i.severity === "high" && (i.code === "TEXT_OVERLAP" || i.code === "OVERLAY_BEFORE_CUE"),
  );
  if (hardBlockers.length === 0) return null;

  const sceneReviews = hardBlockers.map((issue) => ({
    scene_id: issue.sceneIndex,
    pacing: 5,
    issue: issue.message,
    action: "repair" as const,
  }));

  return {
    hook_strength: 5,
    pacing: 5,
    visual_sync: 5,
    factual_accuracy: 5,
    overall_score: 4,
    decision: "NEEDS_REPAIR",
    scene_reviews: sceneReviews,
  };
}

/** Keluhan audio/jeda tak bisa dinilai dari teks dan tak bisa diperbaiki repair
 * agent (ia hanya menulis ulang teks scene) — bila dibiarkan memicu NEEDS_REPAIR,
 * hasilnya loop repair berbayar tanpa akhir. */
const UNREPAIRABLE_ISSUE = /\b(jeda|hening|senyap|diam|silence|silent|dead air|pause|gap)\b/i;

/** Turunkan scene "repair" berkeluhan tak-terperbaiki jadi "keep"; bila tak ada
 * scene repair tersisa, keputusan menjadi APPROVED. Murni/deterministik. */
export function dropUnrepairableComplaints(out: ReviewOutput): ReviewOutput {
  let changed = false;
  const scene_reviews = out.scene_reviews.map((s) => {
    if (s.action === "repair" && UNREPAIRABLE_ISSUE.test(s.issue)) {
      changed = true;
      return { ...s, action: "keep" as const };
    }
    return s;
  });
  if (!changed) return out;
  const stillRepair = scene_reviews.some((s) => s.action === "repair");
  return { ...out, scene_reviews, decision: stillRepair ? out.decision : "APPROVED" };
}

/** Temuan script deterministik (CTA salinan judul, saran menumpuk, klise, tanpa angka). */
export function scriptFindings(script: ScriptOutput, topic?: string): string[] {
  const l = lintScript(script, { topic });
  return [...l.errors, ...l.warnings];
}

/** Rekonsiliasi deterministik: skor keseluruhan = rata-rata 4 dimensi; keputusan
 * ditentukan HANYA oleh ada/tidaknya scene "repair"; CTA yang menyalin judul
 * (temuan deterministik) memaksa scene terakhir di-repair meski LLM meloloskannya. */
export function reconcileReview(out: ReviewOutput, findings: string[]): ReviewOutput {
  const scene_reviews = out.scene_reviews.map((s) => ({ ...s }));
  if (findings.some((f) => f.startsWith("cta menyalin judul")) && scene_reviews.length) {
    const last = scene_reviews.reduce((a, b) => (b.scene_id > a.scene_id ? b : a));
    if (last.action !== "repair") {
      last.action = "repair";
      last.issue = "CTA menyalin judul/topik — tulis ulang dengan langkah terakhir dan alasan konkret";
    }
  }
  const dims = [out.hook_strength, out.pacing, out.visual_sync, out.factual_accuracy];
  const overall_score = Math.round((dims.reduce((a, b) => a + b, 0) / dims.length) * 10) / 10;
  const decision = scene_reviews.some((s) => s.action === "repair") ? ("NEEDS_REPAIR" as const) : ("APPROVED" as const);
  return { ...out, scene_reviews, overall_score, decision };
}

/**
 * Review Agent (Quality Intelligence): scores the assembled draft across
 * hook_strength / pacing / visual_sync / factual_accuracy and returns an
 * overall APPROVED | NEEDS_REPAIR decision plus a per-scene breakdown so
 * the Repair Agent only touches what's actually broken.
 *
 * Fase 4: sebelum memanggil LLM, periksa lint issues severity tinggi
 * (TEXT_OVERLAP / OVERLAY_BEFORE_CUE). Jika ada, force NEEDS_REPAIR tanpa
 * biaya LLM. Lint issues juga disertakan ke prompt LLM sebagai konteks.
 */
export async function runReviewAgent(input: ReviewAgentInput): Promise<ReviewOutput> {
  // Fase 4: pre-check lint before LLM
  const lintIssues = input.lintIssues ?? [];
  const forced = forceRepairFromLint(lintIssues);
  if (forced) {
    await prisma.review.create({
      data: {
        videoJobId: input.videoJobId,
        hookStrength: forced.hook_strength,
        pacing: forced.pacing,
        visualSync: forced.visual_sync,
        factualAccuracy: forced.factual_accuracy,
        overallScore: forced.overall_score,
        decision: forced.decision,
        sceneReviews: forced.scene_reviews as any,
      },
    });
    return forced;
  }

  const scenes = await prisma.scene.findMany({
    where: { videoJobId: input.videoJobId },
    orderBy: { sceneIndex: "asc" },
  });

  // v3: rubrik editor ketat + temuan script deterministik (menggantikan v1/v2).
  const job = await prisma.videoJob.findUnique({ where: { id: input.videoJobId }, select: { topic: true } });
  const findings = scriptFindings(input.script, job?.topic ?? undefined);
  const promptVersion = "v4";

  const { output: raw } = await runAgent<ReviewOutput>({
    videoJobId: input.videoJobId,
    agentName: "review",
    promptVersion,
    input: {
      scenes: scenes.map((s: { sceneIndex: number; visualDirection: string; voiceOver: string }) => ({
        scene_id: s.sceneIndex,
        visualDirection: s.visualDirection,
        voiceOver: s.voiceOver,
      })),
      script: input.script,
      lintIssues: lintIssues,
      scriptFindings: findings,
    },
    schema: ReviewOutputSchema,
  });
  const output = reconcileReview(dropUnrepairableComplaints(raw), findings);

  await prisma.review.create({
    data: {
      videoJobId: input.videoJobId,
      hookStrength: output.hook_strength,
      pacing: output.pacing,
      visualSync: output.visual_sync,
      factualAccuracy: output.factual_accuracy,
      overallScore: output.overall_score,
      decision: output.decision,
      sceneReviews: output.scene_reviews as any,
    },
  });

  return output;
}