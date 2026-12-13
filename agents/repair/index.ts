import { prisma } from "../../core/db.js";
import { childLogger } from "../../core/logger/index.js";
import { runAgent } from "../../core/orchestrator/run-agent.js";
import { RepairOutputSchema, ReviewOutput, BriefSchema, defaultCtaFromTopic, validateCtaAgainstBrief, type Brief, type CtaInstruction } from "../../core/validator/schemas.js";
import { beatIssues, type BeatRole } from "../../core/script/lint.js";
import { resolveSceneAsset } from "../../video/asset-engine/index.js";
import { env } from "../../core/env.js";

const log = childLogger("agent:repair");

export interface RepairAgentInput {
  videoJobId: string;
  review: ReviewOutput;
}

export interface RepairSummary {
  repairedSceneIds: number[];
  requiresHumanReview: boolean;
}

/** Peran scene di naskah: scene 0 = hook, scene terakhir = CTA, sisanya narasi. */
export function beatRole(sceneIndex: number, lastSceneIndex: number): BeatRole {
  return sceneIndex === 0 ? "hook" : sceneIndex === lastSceneIndex ? "cta" : "narration";
}

/** Variabel template repair v2 (dipakai agent dan scripts/live-deepseek.ts). */
export function repairPromptVars(v: {
  topic: string;
  role: BeatRole;
  failingScene: unknown;
  issue: string;
  previousAttempts: string[];
  neighborContext: unknown;
  cta: CtaInstruction;
}): Record<string, unknown> {
  const { role, cta, ...rest } = v;
  return {
    ...rest,
    role: { hook: "HOOK (kalimat pembuka)", narration: "NARASI (isi)", cta: "CTA (ajakan penutup)" }[role],
    ...(role === "hook" ? { hookRule: true } : {}),
    ...(role === "narration" ? { narrationRule: true } : {}),
    // Blok {{#cta}} hanya untuk scene CTA: aturan ajakan tidak relevan di scene lain.
    ...(role === "cta" ? { cta } : {}),
  };
}

/** Guard hasil repair: aturan CTA untuk scene CTA + batas kata/klise/templat per peran. */
export function assertRepairGuards(voiceOver: string, role: BeatRole, brief: Brief): void {
  if (role === "cta") validateCtaAgainstBrief(voiceOver, brief);
  const issues = beatIssues(role, voiceOver);
  if (issues.length) throw new Error(`Repair guard: ${issues.join("; ")}`);
}

/**
 * Repair Agent: regenerates ONLY scenes flagged with action "repair" by
 * the Review Agent — never the whole video. Enforces the scene repair
 * limit (default 3 attempts via SCENE_REPAIR_LIMIT); continuity failures
 * consume the same counter as regular repairs. Once a scene exhausts its
 * attempts, the job is routed to HUMAN_REVIEW_REQUIRED instead of looping
 * forever.
 */
export async function runRepairAgent(input: RepairAgentInput): Promise<RepairSummary> {
  const toRepair = input.review.scene_reviews.filter((r) => r.action === "repair");
  const repairedSceneIds: number[] = [];
  let requiresHumanReview = false;

  // Job topic + clips already used by any scene: repairs must respect the
  // same topic anchor and cross-scene repetition penalty as the main pass.
  const job = await prisma.videoJob.findUnique({
    where: { id: input.videoJobId },
    select: { topic: true, brief: true },
  });
  // Repair TIDAK boleh melanggar aturan yang dijaga agent script: jenis CTA (mis. "simpan") dan hook ≤ 8 kata.
  const parsedBrief = BriefSchema.safeParse(job?.brief ?? undefined);
  const brief = parsedBrief.success ? parsedBrief.data : null;
  const ctaRule = brief?.cta ?? defaultCtaFromTopic(job?.topic ?? "");
  const lastSceneIndex = (await prisma.scene.aggregate({ where: { videoJobId: input.videoJobId }, _max: { sceneIndex: true } }))._max.sceneIndex ?? -1;
  const usedSourceUrls = new Set<string>(
    (
      await prisma.scene.findMany({
        where: { videoJobId: input.videoJobId, assetId: { not: null } },
        select: { asset: { select: { sourceUrl: true } } },
      })
    )
      .map((s) => s.asset?.sourceUrl)
      .filter((u): u is string => Boolean(u)),
  );

  for (const flagged of toRepair) {
    const scene = await prisma.scene.findFirst({
      where: { videoJobId: input.videoJobId, sceneIndex: flagged.scene_id },
      include: { repairAttempts: true },
    });
    if (!scene) {
      log.warn({ sceneId: flagged.scene_id }, "review flagged a scene that doesn't exist, skipping");
      continue;
    }

    const attemptsSoFar = scene.repairAttempts.length;
    if (attemptsSoFar >= env.sceneRepairLimit) {
      log.warn({ sceneId: scene.id }, "scene repair limit reached, routing to human review");
      requiresHumanReview = true;
      continue;
    }

    const neighbors = await prisma.scene.findMany({
      where: {
        videoJobId: input.videoJobId,
        sceneIndex: { in: [flagged.scene_id - 1, flagged.scene_id + 1] },
      },
      orderBy: { sceneIndex: "asc" },
    });

    const previousJson = {
      startSecond: scene.startSecond,
      endSecond: scene.endSecond,
      visualDirection: scene.visualDirection,
      voiceOver: scene.voiceOver,
      textOverlay: scene.textOverlay,
      assetQuery: scene.assetQuery,
    };

    try {
      const { output } = await runAgent<import("../../core/validator/schemas.js").RepairOutput>({
        videoJobId: input.videoJobId,
        agentName: "repair",
        input: repairPromptVars({
          topic: job?.topic ?? "",
          role: beatRole(flagged.scene_id, lastSceneIndex),
          failingScene: previousJson,
          issue: flagged.issue,
          previousAttempts: scene.repairAttempts.map((a: { reason: string }) => a.reason),
          neighborContext: neighbors.map((n: { sceneIndex: number; voiceOver: string }) => ({ sceneIndex: n.sceneIndex, voiceOver: n.voiceOver })),
          cta: ctaRule,
        }),
        // v2: topik, peran scene, aturan v9 (tunjukkan jangan jelaskan, klise, batas kata) dan
        // aturan CTA ikut di prompt — v1 hanya berisi scene + masalah, model murah menebak aturannya.
        promptVersion: "v2",
        schema: RepairOutputSchema,
        validate: (out) => assertRepairGuards(out.voiceOver, beatRole(flagged.scene_id, lastSceneIndex), { ...(brief ?? {}), cta: ctaRule }),
        // Escalate to the stronger model on the 2nd+ attempt for a given scene.
        forceEscalation: attemptsSoFar >= 1,
        // Rute repair = model yang "berpikir" (DeepSeek V4.1 Flash): batas bawaan 1024 bisa
        // habis untuk berpikir sebelum menjawab. Yang ditagih hanya token terpakai.
        maxOutputTokens: 6144,
      });

      const newAsset = await resolveSceneAsset(output.voiceOver, output.visualDirection, output.textOverlay, input.videoJobId, undefined, {
        topicHint: job?.topic ?? undefined,
        usedSourceUrls,
      });
      if (newAsset.sourceUrl) usedSourceUrls.add(newAsset.sourceUrl);
      const asset = await prisma.asset.create({
        data: {
          provider: newAsset.provider,
          sourceUrl: newAsset.sourceUrl,
          type: newAsset.type,
          query: JSON.stringify({
            queryUsed: newAsset.queryUsed,
            tieredQueries: newAsset.tieredQueries,
            matchLevel: newAsset.matchLevel,
            reason: newAsset.reason,
            providerStatuses: newAsset.providerStatuses,
            isNeutralFallback: newAsset.isNeutralFallback,
            fallbackReason: newAsset.fallbackReason,
            reused: newAsset.reused ?? false,
            lowResolution: newAsset.lowResolution ?? false,
            topicDrift: newAsset.topicDrift,
            repairedFrom: output.assetQuery,
          }),
          width: newAsset.width,
          height: newAsset.height,
          durationMs: newAsset.durationMs,
          qaScore: newAsset.isNeutralFallback ? 0.0 : newAsset.score,
        },
      });

      await prisma.scene.update({
        where: { id: scene.id },
        data: {
          startSecond: output.startSecond,
          endSecond: output.endSecond,
          visualDirection: output.visualDirection,
          voiceOver: output.voiceOver,
          textOverlay: output.textOverlay,
          assetQuery: output.assetQuery,
          assetId: asset.id,
          status: "REPAIRED",
        },
      });

      await prisma.sceneRepairAttempt.create({
        data: {
          sceneId: scene.id,
          attemptNumber: attemptsSoFar + 1,
          reason: flagged.issue,
          previousJson: previousJson as any,
          newJson: output as any,
          success: true,
        },
      });

      repairedSceneIds.push(flagged.scene_id);
    } catch (err) {
      log.error({ sceneId: scene.id, err: String(err) }, "repair attempt failed");
      await prisma.sceneRepairAttempt.create({
        data: {
          sceneId: scene.id,
          attemptNumber: attemptsSoFar + 1,
          reason: flagged.issue,
          previousJson: previousJson as any,
          newJson: undefined,
          success: false,
        },
      });
      if (attemptsSoFar + 1 >= env.sceneRepairLimit) requiresHumanReview = true;
    }
  }

  return { repairedSceneIds, requiresHumanReview };
}
