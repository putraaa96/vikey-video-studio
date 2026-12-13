import { prisma } from "../db.js";
import { buildTimeline } from "../../video/timeline/index.js";
import { runStoryboardPipeline } from "../../agents/storyboard/index.js";
import { parsePresetSnapshot } from "../studio/presets.js";
import { childLogger } from "../logger/index.js";

const log = childLogger("voice-revision");

export const MAX_VO_CHARS = 320;

/** Rapikan spasi tanpa mengubah kata. */
export function normalizeVoiceOver(text: string): string {
  return text.split(" ").flatMap((p) => p.split("\n")).flatMap((p) => p.split("\t")).filter(Boolean).join(" ");
}

/**
 * Revisi VO satu beat (Fase 7):
 *   VO baru -> TTS ulang (hanya scene ini; scene lain memakai sidecar hash)
 *   -> token/timing berubah (timingStatus lama gugur) -> storyboard scene ini
 *   dibangun ulang (concept -> pola -> resolver -> lint) sebagai VERSI BARU
 *   -> approval kembali ke DRAFT -> snapshot lama otomatis basi.
 */
export async function reviseSceneVoice(input: { videoJobId: string; sceneIndex: number; voiceOver: string; requestId: string }): Promise<{ storyboardVersion: number | null; gateStatus: string | null }> {
  const { videoJobId, sceneIndex, requestId } = input;
  const voiceOver = normalizeVoiceOver(input.voiceOver);
  const scene = await prisma.scene.findFirst({ where: { videoJobId, sceneIndex } });
  if (!scene) throw new Error(`scene ${sceneIndex} tidak ditemukan`);
  const job = await prisma.videoJob.findUnique({ where: { id: videoJobId }, select: { stylePresetJson: true } });

  const before = await prisma.storyboardVersion.findFirst({ where: { sceneId: scene.id }, orderBy: { version: "desc" } });
  const oldVo = scene.voiceOver;

  await prisma.scene.update({
    where: { id: scene.id },
    data: { voiceOver, voiceAssetPath: null, approvalStatus: "DRAFT", approvedAt: null },
  });

  // TTS ulang hanya untuk scene yang teksnya berubah (sidecar hash sama -> pakai ulang).
  const timeline = await buildTimeline(videoJobId, parsePresetSnapshot(job?.stylePresetJson));
  log.info({ videoJobId, sceneIndex, requestId }, "VO direvisi; membangun ulang storyboard beat");
  await runStoryboardPipeline(videoJobId, timeline, { onlyScenes: [sceneIndex] });

  const after = await prisma.storyboardVersion.findFirst({ where: { sceneId: scene.id }, orderBy: { version: "desc" } });
  if (!after || (before && after.version === before.version)) throw new Error("storyboard beat tidak dibangun ulang (pipeline melewati scene ini)");
  // Gate gagal -> NEEDS_REVISION; lulus -> DRAFT (menunggu approval ulang).
  await prisma.scene.update({
    where: { id: scene.id },
    data: { approvalStatus: after.gateStatus === "PASS" ? "DRAFT" : "NEEDS_REVISION", approvedAt: null },
  });
  await prisma.storyboardEvent.upsert({
    where: { videoJobId_requestId: { videoJobId, requestId } },
    update: { result: after.gateStatus, storyboardVersionId: after.id, newStoryboardHash: after.storyboardHash, oldStoryboardHash: before?.storyboardHash ?? null, newIntentHash: after.intentHash, reason: `VO direvisi (versi ${before?.version ?? 0} → ${after.version})` },
    create: { videoJobId, sceneId: scene.id, requestId, action: "REVISE_VOICE", result: after.gateStatus, storyboardVersionId: after.id, baseVersion: before?.version ?? 0, newStoryboardHash: after.storyboardHash, oldStoryboardHash: before?.storyboardHash ?? null, newIntentHash: after.intentHash, fieldChanges: { voiceOver: { from: oldVo, to: voiceOver } }, reason: "VO direvisi" },
  });
  return { storyboardVersion: after.version, gateStatus: after.gateStatus };
}
