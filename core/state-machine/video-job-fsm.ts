import { prisma } from "../db.js";
import { childLogger } from "../logger/index.js";

const log = childLogger("fsm");

export type JobState =
  | "CREATED"
  | "PLANNING"
  | "GENERATING"
  | "VALIDATING_JSON"
  | "ASSET_PROCESSING"
  | "VOICE_PROCESSING"
  | "RENDERING"
  | "QUALITY_REVIEW"
  | "SCENE_REPAIR"
  | "CONTINUITY_CHECK"
  | "READY_TO_RENDER"
  | "HUMAN_REVIEW_REQUIRED"
  | "DONE"
  | "FAILED";

// Explicit allow-list of legal transitions. Anything not listed here is
// rejected, which prevents workers racing each other into an inconsistent
// state (e.g. jumping straight from GENERATING to DONE on a crash/retry).
const ALLOWED_TRANSITIONS: Record<JobState, JobState[]> = {
  CREATED: ["PLANNING", "FAILED"],
  PLANNING: ["GENERATING", "FAILED"],
  GENERATING: ["VALIDATING_JSON", "FAILED"],
  VALIDATING_JSON: ["ASSET_PROCESSING", "GENERATING", "FAILED"], // GENERATING = re-run on invalid JSON
  ASSET_PROCESSING: ["VOICE_PROCESSING", "FAILED"],
  VOICE_PROCESSING: ["RENDERING", "FAILED"],
  RENDERING: ["QUALITY_REVIEW", "FAILED"],
  QUALITY_REVIEW: ["READY_TO_RENDER", "SCENE_REPAIR", "HUMAN_REVIEW_REQUIRED", "FAILED"],
  SCENE_REPAIR: ["CONTINUITY_CHECK", "HUMAN_REVIEW_REQUIRED", "FAILED"],
  CONTINUITY_CHECK: ["RENDERING", "READY_TO_RENDER", "SCENE_REPAIR", "HUMAN_REVIEW_REQUIRED", "FAILED"],
  READY_TO_RENDER: ["DONE", "FAILED"],
  HUMAN_REVIEW_REQUIRED: ["SCENE_REPAIR", "DONE", "FAILED"],
  DONE: [],
  FAILED: [],
};

export class InvalidTransitionError extends Error {
  constructor(from: JobState, to: JobState) {
    super(`Illegal state transition: ${from} -> ${to}`);
    this.name = "InvalidTransitionError";
  }
}

export async function transitionJob(videoJobId: string, to: JobState, meta?: { errorMessage?: string }) {
  const job = await prisma.videoJob.findUniqueOrThrow({ where: { id: videoJobId } });
  const from = job.state as JobState;

  const allowed = ALLOWED_TRANSITIONS[from] ?? [];
  if (!allowed.includes(to)) {
    throw new InvalidTransitionError(from, to);
  }

  const updated = await prisma.videoJob.update({
    where: { id: videoJobId },
    data: {
      state: to,
      errorMessage: to === "FAILED" ? meta?.errorMessage ?? "Unknown error" : null,
    },
  });

  log.info({ videoJobId, from, to }, "state transition");
  return updated;
}

export function canTransition(from: JobState, to: JobState): boolean {
  return (ALLOWED_TRANSITIONS[from] ?? []).includes(to);
}
