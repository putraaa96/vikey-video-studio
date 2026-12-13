import { runAgent } from "../../core/orchestrator/run-agent.js";
import { getModelsConfig } from "../../core/router/ai-gateway.js";
import { lintSkit, wordBudget } from "./lint.js";
import { getPattern } from "./patterns.js";
import { SkitScriptSchema, type SkitScript } from "./schema.js";

export { skitToBeats } from "./to-beats.js";
export { lintSkit, estimateSeconds, wordBudget, cleanPoster } from "./lint.js";
export { SKIT_PATTERNS, getPattern } from "./patterns.js";
export type { SkitScript } from "./schema.js";
export { runSkitDirectorAgent, applyDirection, lintDirection, assertDirection, directorPromptVars, SKIT_DIRECTOR_PROMPT_VERSION, SKIT_DIRECTOR_MAX_OUTPUT_TOKENS, SkitDirectionSchema, type SkitDirection } from "./director.js";
export { BUDGET_SCRIPT, BUDGET_DIRECTION, ARTIS_SCRIPT, FOTOGRAFER_SCRIPT, RAPAT_SCRIPT } from "./reference.js";

export const SKIT_PROMPT_VERSION = "v5";

/**
 * Sonnet via gateway Vikey memakai penalaran internal secara default; untuk
 * naskah ini ia menghabiskan seluruh max_tokens (finish_reason "length",
 * konten kosong) — diukur: 3000 token/36 dtk tanpa hasil vs 692 token/9 dtk
 * dengan thinking mati. `reasoning_effort` diabaikan gateway.
 */
export const SKIT_EXTRA_BODY = { thinking: { type: "disabled" } } as const;
export const SKIT_MAX_OUTPUT_TOKENS = 2048;

/** Parameter `thinking` khusus Claude; model lain (mis. DeepSeek di rute storytelling) tanpa extraBody. */
export function skitExtraBody(model: string): Record<string, unknown> | undefined {
  return model.startsWith("anthropic/") ? SKIT_EXTRA_BODY : undefined;
}

/**
 * DeepSeek V4.1 Flash via gateway bernalar sebelum menjawab. Untuk prompt
 * skit v3, 2048 dan 6144 token habis untuk penalaran (HTTP 502
 * reasoning_exhausted_budget). Penalaran itu justru membuat leluconnya
 * dapet (uji pola 4: ±7.900 token keluar, Rp±47, eskalasi jauh lebih
 * nyambung dibanding thinking dimatikan: 360 token, Rp±7), jadi dibiarkan
 * menyala dengan batas 16000. max_tokens = batas atas, bukan biaya.
 */
export function skitMaxTokens(model: string): number {
  return model.startsWith("anthropic/") ? SKIT_MAX_OUTPUT_TOKENS : 16000;
}

function skitWriterModel(): string {
  const config = getModelsConfig();
  return config.routing[config.agentTaskMap.skit ?? "storytelling"]?.model ?? "";
}

export interface SkitWriterInput {
  videoJobId: string;
  /** Nomor pola dari bank (1–50). */
  patternId: number;
  /** Premis opsional dari pengguna; kosong → blok premis hilang dari prompt. */
  premise?: string;
  /**
   * Naskah sebelumnya dengan pola yang sama (benang + punchline). Tanpa ini
   * pola + premis yang sama menghasilkan naskah yang nyaris sama tiap kali.
   */
  usedScripts?: Array<Pick<SkitScript, "thread" | "punchlineLink">>;
  minSeconds?: number;
  maxSeconds?: number;
}

/** Variabel template skit.vN.txt (juga dipakai CLI uji tanpa DB). */
export function skitPromptVars(input: Omit<SkitWriterInput, "videoJobId">): Record<string, unknown> {
  const pattern = getPattern(input.patternId);
  const minSeconds = input.minSeconds ?? 15;
  const maxSeconds = input.maxSeconds ?? 35;
  return {
    patternId: pattern.id,
    patternName: pattern.name,
    patternExample: pattern.example,
    premise: input.premise ?? "",
    usedThreads: (input.usedScripts ?? []).map((s) => `- benang "${s.thread}" — ${s.punchlineLink}`).join("\n"),
    minSeconds,
    maxSeconds,
    ...wordBudget(minSeconds, maxSeconds),
  };
}

/** Naskah melanggar checklist; membawa naskahnya agar percobaan berikutnya bisa MENGEDIT. */
export class SkitRuleError extends Error {
  constructor(
    readonly script: SkitScript,
    readonly issues: string[],
  ) {
    super(`Naskah melanggar aturan:\n- ${issues.join("\n- ")}`);
    this.name = "SkitRuleError";
  }
}

/** Guard isi untuk runAgent: pelanggaran checklist → percobaan gagal + umpan balik. */
export function assertSkitRules(script: SkitScript, input: Omit<SkitWriterInput, "videoJobId">): void {
  const issues = lintSkit(script, { minSeconds: input.minSeconds, maxSeconds: input.maxSeconds, requirePov: true });
  if (script.pattern !== input.patternId) issues.unshift(`Field "pattern" harus ${input.patternId}.`);
  if (issues.length) throw new SkitRuleError(script, issues);
}

/**
 * Catatan perbaikan kumulatif. Tanpa ini model menulis ulang dari nol tiap
 * percobaan dan memperbaiki satu aturan sambil merusak aturan lain (kasus
 * nyata pola 18: durasi diperbaiki → benang hilang dari tengah → durasi
 * kepanjangan lagi). Dengan naskah yang ditolak + SEMUA masalah sejauh ini,
 * model diminta mengedit seminimal mungkin.
 */
export function createSkitRetryFeedback(): (err: unknown, attempt: number) => string {
  const seen: string[] = [];
  return (err, attempt) => {
    if (!(err instanceof SkitRuleError)) {
      return `CATATAN PERBAIKAN: percobaan ke-${attempt} DITOLAK: ${String(err).slice(0, 600)}\nBalas HANYA JSON valid sesuai format.`;
    }
    for (const i of err.issues) if (!seen.includes(i)) seen.push(i);
    const words = err.script.lines.reduce((n, l) => n + l.text.split(/\s+/).filter(Boolean).length, 0);
    return [
      `CATATAN PERBAIKAN: percobaan ke-${attempt} DITOLAK. Ini naskahnya (${words} kata total):`,
      JSON.stringify(err.script),
      "Masalah sekarang:",
      ...err.issues.map((i) => `- ${i}`),
      ...(seen.length > err.issues.length ? ["Masalah percobaan sebelumnya (JANGAN muncul lagi):", ...seen.filter((i) => !err.issues.includes(i)).map((i) => `- ${i}`)] : []),
      "EDIT naskah di atas seminimal mungkin untuk memperbaiki masalah itu — jangan menulis ulang dari nol. Pertahankan benang, hook, dan punchline bila tidak bermasalah. Setelah mengedit, periksa ulang SEMUA aturan (terutama benang di hook, POV, pengakuan Bos maks 8 kata, uji realistis, dan jumlah kata total). Balas HANYA JSON lengkap.",
    ].join("\n");
  };
}

/**
 * Agent penulis skit: satu panggilan (model storytelling) menghasilkan
 * naskah utuh; aturan naskah dicek deterministik di dalam loop percobaan
 * runAgent sehingga pelanggaran diumpankan balik sebagai perbaikan.
 */
export async function runSkitWriterAgent(input: SkitWriterInput): Promise<SkitScript> {
  const model = skitWriterModel();
  const run = (noThinking: boolean) =>
    runAgent<SkitScript>({
      videoJobId: input.videoJobId,
      agentName: "skit",
      promptVersion: SKIT_PROMPT_VERSION,
      // `thinking` ikut masuk sidik tugas agar cache/percobaan dua mode tidak tercampur.
      // `job` juga: tiap job skit menulis naskah baru — cache hanya untuk resume job yang sama,
      // bukan job lain dengan pola + premis sama (dulu menghasilkan naskah identik).
      input: { ...skitPromptVars(input), job: input.videoJobId, ...(noThinking ? { thinking: "off" } : {}) },
      schema: SkitScriptSchema,
      validate: (s) => assertSkitRules(s, input),
      retryFeedback: createSkitRetryFeedback(),
      maxOutputTokens: noThinking ? SKIT_MAX_OUTPUT_TOKENS : skitMaxTokens(model),
      extraBody: noThinking ? SKIT_EXTRA_BODY : skitExtraBody(model),
      stopRetryOn: isReasoningExhausted,
    });
  try {
    return (await run(false)).output;
  } catch (err) {
    // Penalaran DeepSeek bervariasi; bila sekali habis anggaran, jangan ulangi
    // percobaan mahal yang sama — tulis ulang tanpa penalaran (±Rp7, selalu ada hasil).
    if (!isReasoningExhausted(err)) throw err;
    return (await run(true)).output;
  }
}

/** Gateway: model menghabiskan max_tokens untuk penalaran (HTTP 502 reasoning_exhausted_budget). */
export function isReasoningExhausted(err: unknown): boolean {
  return /reasoning_exhausted_budget|spent its entire max_tokens budget on reasoning/.test(String(err));
}
