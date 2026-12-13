import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { z } from "zod";
import { prisma } from "../db.js";
import { childLogger } from "../logger/index.js";
import { aiGenerate } from "../router/ai-gateway.js";
import { computeTaskHash, findCachedOutput, nextAttemptNumber } from "../cache/task-fingerprint.js";
import { parseAndValidate, SCHEMA_VERSION } from "../validator/schemas.js";
import { getModelsConfig } from "../router/ai-gateway.js";
import { classifyError } from "../ops/errors.js";
import { markProviderOk, markProviderQuota } from "../ops/provider-status.js";

const log = childLogger("run-agent");
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const promptsDir = path.resolve(__dirname, "../../config/prompts");

// v1.2: real-AI script mode — providers no longer silently fall back to
// mock; prompts tightened for topic-bound Indonesian scripts; topic guard
// added in the script agent. Cache keys now also include provider mode.
// v1.3: script prompt v2 (explicit {{topic}}) + in-loop guard validation —
// content guards run inside the attempt loop, failed outputs are persisted
// as isValid:false (never cached) and retried with guard feedback.
// v1.4: production prompt v2 (sceneType + shots + cards, SCHEMA_VERSION 2.0)
// — old cached production plans cannot satisfy the new renderer contract.
// v1.5: production v3 (card.bgQuery -> blurred clip card backgrounds, stat
// label 2-4 words, SCHEMA_VERSION 3.0) + script prompt v3 (spoken-style).
// v1.6 (PROMPT-v2 Fase 1): script prompt v4 — CTA berbasis data. Brief
// opsional per job dijadikan instruksi keras {{cta}} (dilarang promo/harga/
// ongkir/kode tanpa offerId); tanpa brief CTA bawaan aman dibangun
// deterministik dari topik. SCHEMA_VERSION 4.0 (card.items union {text,cue}).
// v1.7 (PROMPT-v2 Fase 3): production prompt v4 motion-first (di belakang
// PRODUCTION_PROMPT_VERSION=v4) — LLM memilih template + props tervalidasi
// zod satu sumber; SCHEMA_VERSION 4.1 (sceneType "motion" + field motion).
// Default produksi tetap v3 sampai flag dinyalakan (keluaran lama valid).
// v1.8: production v4 diubah ke footage-first (broll mayoritas, motion maks 1)
// + guard assertProductionFootageFirst + opsi maskot per job (useMascot) +
// script v4 alur runtut & textOverlay hanya hook. Cache task v4 lama basi.
// v1.9: blok opsional {{#key}} di renderTemplate + script v5/research v2/
// planner v2 — audiens (kolom top-level job) memengaruhi planner+research+
// script, dan brief.singleMessage menjadi jangkar naskah. Tanpa audiens/pesan
// prompt persis seperti sebelumnya (blok hilang). Cache lama basi (aman).
const WORKFLOW_VERSION = "v1.9";

export function loadPromptTemplate(agentName: string, version = "v1"): string {
  const file = path.join(promptsDir, `${agentName}.${version}.txt`);
  return readFileSync(file, "utf-8");
}

/** A value is "present" (block shown) unless it is missing or blank. */
function hasBlockValue(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

/**
 * Renders a prompt template. Two syntaxes:
 *   {{key}}                — simple placeholder, missing -> "".
 *   {{#key}}...{{/key}}    — optional block: kept only when key has a
 *                            non-blank value, otherwise the whole block is
 *                            removed. Lets optional brief fields (audience,
 *                            singleMessage) change the prompt only when the
 *                            user actually fills them in.
 */
export function renderTemplate(template: string, vars: Record<string, unknown>): string {
  const withBlocks = template.replace(
    /\{\{#(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g,
    (_match, key: string, inner: string) => (hasBlockValue(vars[key]) ? inner : ""),
  );
  return withBlocks.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    const value = vars[key];
    if (value === undefined) return "";
    return typeof value === "string" ? value : JSON.stringify(value);
  });
}

export interface RunAgentOptions<T> {
  videoJobId: string;
  agentName: "planner" | "research" | "script" | "production" | "asset" | "review" | "repair" | "skit" | "skit_director";
  input: Record<string, unknown>; // template variables AND the fingerprint payload
  schema: z.ZodType<T, any, any>;
  promptVersion?: string;
  forceEscalation?: boolean;
  maxAttempts?: number;
  /**
   * Content guard applied to a schema-valid output, INSIDE the attempt loop.
   * Throwing here marks the attempt failed (isValid:false — never cached) and
   * triggers a retry whose prompt carries the guard error as feedback.
   */
  validate?: (output: T) => void;
  /**
   * Per-request output token budget. Production JSON is much longer than the
   * default 1024 tokens, so the production agent overrides this.
   */
  maxOutputTokens?: number;
  /**
   * Catatan perbaikan untuk percobaan berikutnya (menggantikan catatan bawaan
   * yang hanya memuat 400 karakter galat terakhir), mis. naskah yang ditolak
   * + semua masalah sejauh ini agar model mengedit, bukan menulis ulang.
   */
  retryFeedback?: (err: unknown, attempt: number) => string;
  /** true = hentikan percobaan untuk galat ini (mengulang dengan pengaturan sama hanya membuang biaya). */
  stopRetryOn?: (err: unknown) => boolean;
  /** Field body tambahan untuk provider (mis. { thinking: { type: "disabled" } }). */
  extraBody?: Record<string, unknown>;
  /** Fase 0 (atribusi biaya): tahap nyata; default turunan dari agentName. */
  stage?: string;
  /** Fase 0 (atribusi biaya): beat/scene tempat biaya dikeluarkan (storyboard). */
  sceneIndex?: number;
}

/**
 * Runs a single agent step end-to-end:
 *   1. Render the prompt template with input variables.
 *   2. Compute the task fingerprint (input + versions) and check the cache.
 *   3. On a miss, call the AI Gateway, validate the JSON against the Zod
 *      schema, and persist an AgentTask + AgentOutput row (preserving
 *      retry history via UNIQUE(task_hash, attempt_number)).
 *   4. Retry with attempt_number+1 on validation failure, up to
 *      maxAttempts, before surfacing the error to the caller (who may
 *      escalate to a stronger model).
 */
export async function runAgent<T>(opts: RunAgentOptions<T>): Promise<{ output: T; fromCache: boolean; taskId: string }> {
  const promptVersion = opts.promptVersion ?? "v1";
  const template = loadPromptTemplate(opts.agentName, promptVersion);
  const prompt = renderTemplate(template, opts.input);

  const modelsConfig = getModelsConfig();
  const routeKey = opts.forceEscalation ? "escalation" : modelsConfig.agentTaskMap[opts.agentName];
  const route = modelsConfig.routing[routeKey];
  const modelVersion = `${route.provider}/${route.model}`;

  const taskHash = computeTaskHash({
    input: opts.input,
    workflowVersion: WORKFLOW_VERSION,
    promptVersion,
    modelVersion,
    schemaVersion: SCHEMA_VERSION,
  });

  const cached = await findCachedOutput(taskHash);
  if (cached) {
    return { output: cached.outputJson as T, fromCache: true, taskId: cached.agentTaskId };
  }

  const task = await prisma.agentTask.create({
    data: {
      videoJobId: opts.videoJobId,
      agentName: opts.agentName,
      taskHash,
      status: "RUNNING",
      maxAttempts: opts.maxAttempts ?? 3,
      modelUsed: modelVersion,
    },
  });

  const maxAttempts = opts.maxAttempts ?? 3;
  let lastError: unknown;
  let attemptPrompt = prompt;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const genResult = await aiGenerate({
        task: opts.agentName,
        prompt: attemptPrompt,
        videoJobId: opts.videoJobId,
        jsonMode: true,
        forceEscalation: opts.forceEscalation,
        maxOutputTokens: opts.maxOutputTokens,
        extraBody: opts.extraBody,
        // Fase 0 (atribusi biaya): jejak tahap/prompt/attempt/beat ikut tercatat
        // di cost_events.metadata supaya biaya retry dan biaya per beat bisa
        // dipisahkan dari biaya wajib.
        stage: opts.stage ?? opts.agentName,
        promptVersion,
        attemptNumber: attempt,
        taskHash,
        sceneIndex: opts.sceneIndex,
      });

      const parsed = parseAndValidate(opts.schema, genResult.text);
      // Content guard (e.g. topic binding). A throw is a failed attempt:
      // nothing is cached (findCachedOutput only serves isValid:true) and the
      // guard message is appended to the next attempt's prompt as feedback.
      opts.validate?.(parsed);
      const attemptNumber = await nextAttemptNumber(taskHash);

      await prisma.agentOutput.create({
        data: {
          agentTaskId: task.id,
          taskHash,
          attemptNumber,
          workflowVersion: WORKFLOW_VERSION,
          promptVersion,
          modelVersion,
          schemaVersion: SCHEMA_VERSION,
          outputJson: parsed as any,
          isValid: true,
        },
      });

      await prisma.agentTask.update({ where: { id: task.id }, data: { status: "SUCCEEDED", attemptNumber } });

      void markProviderOk();
      log.info({ agent: opts.agentName, videoJobId: opts.videoJobId, attempt }, "agent succeeded");
      return { output: parsed, fromCache: false, taskId: task.id };
    } catch (err) {
      lastError = err;
      const attemptNumber = await nextAttemptNumber(taskHash);
      // Saldo/kuota habis: mengulang tidak membantu (dan menyia-nyiakan percobaan). Catat status
      // provider agar dashboard memperingatkan, lalu hentikan percobaan.
      const classified = classifyError(err);
      const quota = classified.kind === "PROVIDER_QUOTA";
      const stop = quota || opts.stopRetryOn?.(err) === true;
      if (quota) void markProviderQuota(String(err));
      log.warn({ agent: opts.agentName, attempt, err: String(err) }, "agent attempt failed, will retry");

      await prisma.agentOutput.create({
        data: {
          agentTaskId: task.id,
          taskHash,
          attemptNumber,
          workflowVersion: WORKFLOW_VERSION,
          promptVersion,
          modelVersion,
          schemaVersion: SCHEMA_VERSION,
          outputJson: {} as any,
          isValid: false,
          errorMessage: String(err),
        },
      });

      await prisma.agentTask.update({
        where: { id: task.id },
        data: { status: attempt < maxAttempts && !stop ? "RETRYING" : "FAILED", attemptNumber },
      });
      if (stop) break; // saldo/kuota habis atau stopRetryOn: percobaan berikutnya pasti gagal dan membuang biaya

      // Fase 7 (live): gangguan provider transien (mis. no_provider_under_bid)
      // beri jeda sebelum percobaan berikutnya — blip upstream pulih dalam detik.
      if (attempt < maxAttempts && (classified.kind === "PROVIDER_TRANSIENT" || classified.kind === "RATE_LIMIT")) {
        await new Promise((r) => setTimeout(r, 1200 * attempt));
      }

      // Feed the failure (schema or guard) back into the next attempt's
      // prompt so the model can correct the specific rejection reason.
      attemptPrompt = opts.retryFeedback
        ? `${prompt}\n\n${opts.retryFeedback(err, attempt)}`
        : `${prompt}\n\nCATATAN PERBAIKAN: percobaan ke-${attempt} DITOLAK validator dengan alasan: ${String(
            err,
          ).slice(0, 400)}\nPerbaiki output agar lolos alasan tersebut. Tetap kembalikan HANYA JSON valid.`;
    }
  }

  throw new Error(`Agent "${opts.agentName}" failed after ${maxAttempts} attempts: ${String(lastError)}`);
}
