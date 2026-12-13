import { createHash } from "node:crypto";
import { prisma } from "../db.js";
import { childLogger } from "../logger/index.js";
import { env } from "../env.js";

const log = childLogger("cache");

export interface FingerprintInput {
  input: unknown; // the actual payload going into the agent (topic, script, scene, etc.)
  workflowVersion: string;
  promptVersion: string;
  modelVersion: string; // provider/model string, e.g. "gemini/gemini-3.8-flash"
  schemaVersion: string;
}

/**
 * Task fingerprint = hash(input + workflow_version + prompt_version +
 * model_version + schema_version + provider_mode). provider_mode separates
 * mock-mode outputs from live-LLM outputs: switching USE_MOCK_PROVIDERS can
 * never serve a cached mock script as a "real" AI one (or vice versa).
 */
export function computeTaskHash(fp: FingerprintInput): string {
  const canonical = JSON.stringify({
    input: fp.input,
    workflowVersion: fp.workflowVersion,
    promptVersion: fp.promptVersion,
    modelVersion: fp.modelVersion,
    schemaVersion: fp.schemaVersion,
    providerMode: env.useMockProviders ? "mock" : "live",
  });
  return createHash("sha256").update(canonical).digest("hex");
}

/**
 * Look up the most recent successful output for a given task hash. Because
 * agent_outputs has UNIQUE(task_hash, attempt_number), retry history is
 * preserved rather than overwritten — we simply query for the latest valid
 * row instead of deleting prior attempts.
 */
export async function findCachedOutput(taskHash: string) {
  const hit = await prisma.agentOutput.findFirst({
    where: { taskHash, isValid: true },
    orderBy: { attemptNumber: "desc" },
  });
  if (hit) {
    log.info({ taskHash: taskHash.slice(0, 12) }, "cache hit");
  }
  return hit;
}

export async function nextAttemptNumber(taskHash: string): Promise<number> {
  const last = await prisma.agentOutput.findFirst({
    where: { taskHash },
    orderBy: { attemptNumber: "desc" },
  });
  return (last?.attemptNumber ?? 0) + 1;
}
