import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { AiProvider, GenerateRequest, GenerateResult } from "../../providers/common/types.js";
import { OpenAiProvider } from "../../providers/openai/index.js";
import { ClaudeProvider } from "../../providers/claude/index.js";
import { GeminiProvider } from "../../providers/gemini/index.js";
import { DeepSeekProvider } from "../../providers/deepseek/index.js";
import { childLogger } from "../logger/index.js";
import { recordCostEvent } from "../cost/cost-engine.js";
import { checkAndReserveBudget } from "../budget/budget-manager.js";

const log = childLogger("ai-gateway");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const modelsConfigPath = path.resolve(__dirname, "../../config/models.json");

export interface ModelsConfig {
  schemaVersion: string;
  routing: Record<string, { provider: string; model: string; tier: "economy" | "premium" }>;
  agentTaskMap: Record<string, string>;
  models: Array<{
    provider: string;
    model: string;
    tier: string;
    capabilities: string[];
    inputPricePerMTok: number;
    outputPricePerMTok: number;
  }>;
}

function loadModelsConfig(): ModelsConfig {
  const raw = readFileSync(modelsConfigPath, "utf-8");
  return JSON.parse(raw) as ModelsConfig;
}

const providers: Record<string, AiProvider> = {
  openai: new OpenAiProvider(),
  claude: new ClaudeProvider(),
  gemini: new GeminiProvider(),
  deepseek: new DeepSeekProvider(),
};

export interface AiTaskRequest {
  task: string; // e.g. "script_generation" | agent name key in agentTaskMap
  prompt: string;
  systemPrompt?: string;
  schema?: unknown; // Zod schema is applied by the caller (agent); passed through for logging only
  videoJobId?: string;
  jsonMode?: boolean;
  forceEscalation?: boolean; // used by repair/retry logic to jump straight to the escalation model
  maxOutputTokens?: number;  // allow per-task token budget (e.g. production JSON)
  extraBody?: Record<string, unknown>; // field body tambahan ke provider OpenAI-compatible (mis. thinking off)
  // Fase 0 (atribusi biaya): jejak yang ikut dicatat di cost_events.metadata.
  stage?: string;            // tahap nyata (planner|research|script|production|storyboard|review|repair)
  promptVersion?: string;    // versi prompt/tugas yang dipakai
  attemptNumber?: number;    // percobaan ke-berapa (retry terpisah di ledger)
  taskHash?: string;         // kunci join ke agent_outputs (isValid)
  sceneIndex?: number;       // beat/scene (biaya storyboard per beat)
}

export interface AiTaskResult extends GenerateResult {
  provider: string;
  model: string;
  tier: "economy" | "premium";
}

/**
 * The AI Gateway is the single choke point every agent must go through to
 * reach an LLM. This buys us three architectural guarantees:
 *   1. Model routing lives in config, not scattered across agent code.
 *   2. Every generation is metered (cost + budget) in exactly one place.
 *   3. Escalation (economy -> premium) is a router concern, not an agent one.
 */
export async function aiGenerate(req: AiTaskRequest): Promise<AiTaskResult> {
  const config = loadModelsConfig();

  const routeKey = req.forceEscalation ? "escalation" : config.agentTaskMap[req.task] ?? req.task;
  const route = config.routing[routeKey];
  if (!route) {
    throw new Error(`No model route configured for task "${req.task}" (resolved key "${routeKey}")`);
  }

  const provider = providers[route.provider];
  if (!provider) {
    throw new Error(`Unknown provider "${route.provider}" for task "${req.task}"`);
  }

  // Budget gate: economy/premium pools are enforced before we spend money.
  const budgetCheck = await checkAndReserveBudget(route.tier);
  if (!budgetCheck.allowed) {
    log.warn({ tier: route.tier, task: req.task }, "budget exhausted - WAITING_BUDGET");
    const err = new Error("WAITING_BUDGET");
    (err as any).code = "WAITING_BUDGET";
    throw err;
  }

  const genReq: GenerateRequest = {
    model: route.model,
    systemPrompt: req.systemPrompt,
    prompt: req.prompt,
    jsonMode: req.jsonMode ?? true,
    maxOutputTokens: req.maxOutputTokens,
    extraBody: req.extraBody,
  };

  log.info({ task: req.task, provider: route.provider, model: route.model, tier: route.tier }, "dispatching AI request");

  const result = await provider.generate(genReq);

  const modelPricing = config.models.find((m) => m.provider === route.provider && m.model === route.model);
  const costUsd = modelPricing
    ? (result.inputTokens / 1_000_000) * modelPricing.inputPricePerMTok +
      (result.outputTokens / 1_000_000) * modelPricing.outputPricePerMTok
    : 0;

  await recordCostEvent({
    videoJobId: req.videoJobId,
    type: "LLM_GENERATION",
    provider: route.provider,
    model: route.model,
    budgetPool: route.tier,
    unitsUsed: result.inputTokens + result.outputTokens,
    costUsd,
    metadata: {
      task: req.task,
      agent: req.task,
      stage: req.stage ?? req.task,
      promptVersion: req.promptVersion,
      attemptNumber: req.attemptNumber,
      taskHash: req.taskHash,
      sceneIndex: req.sceneIndex,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
    },
  });

  return { ...result, provider: route.provider, model: route.model, tier: route.tier };
}

export function getModelsConfig(): ModelsConfig {
  return loadModelsConfig();
}
