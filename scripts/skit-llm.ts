/**
 * Panggilan model untuk CLI uji skit (skit-write, skit-direct), TANPA DB.
 * Request sama dengan OpenAiProvider (+ extraBody). Dipanggil langsung agar
 * bisa diuji di container lama yang provider-nya belum punya `extraBody`.
 */
import { getModelsConfig } from "../core/router/ai-gateway.js";
import { env } from "../core/env.js";
import { isReasoningExhausted } from "../agents/skit/index.js";

export interface CliGenerateResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  cost: number;
  model: string;
  raw: unknown;
}

/** `agent` = kunci agentTaskMap di config/models.json (mis. "skit", "skit_director"). */
export async function cliGenerate(
  agent: string,
  prompt: string,
  opts: { maxTokens: number; extraBody?: Record<string, unknown> },
): Promise<CliGenerateResult> {
  const config = getModelsConfig();
  // --model <id> menimpa rute (uji A/B); harga dicari di daftar models.json.
  const model = cliArg("model") ?? config.routing[config.agentTaskMap[agent]].model;
  const route = { model };
  const pricing = config.models.find((m) => m.model === model);
  const res = await fetch(`${env.openaiBaseUrl.replace(/\/+$/, "")}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.openaiApiKey}` },
    body: JSON.stringify({
      model: route.model,
      messages: [{ role: "user", content: prompt }],
      temperature: 0.7,
      max_tokens: opts.maxTokens,
      response_format: { type: "json_object" },
      ...(opts.extraBody ?? {}),
    }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 400)}`);
  const data: any = await res.json();
  const inputTokens = (data.usage?.prompt_tokens ?? 0) as number;
  const outputTokens = (data.usage?.completion_tokens ?? 0) as number;
  const cost = pricing ? (inputTokens * pricing.inputPricePerMTok + outputTokens * pricing.outputPricePerMTok) / 1e6 : 0;
  return { text: (data.choices?.[0]?.message?.content ?? "") as string, inputTokens, outputTokens, cost, model: route.model, raw: data };
}

/**
 * Loop percobaan seperti runAgent: output ditolak `accept` → percobaan
 * berikutnya membawa alasan penolakan sebagai CATATAN PERBAIKAN.
 */
export async function cliAttempts<T>(
  agent: string,
  prompt: string,
  accept: (text: string) => T,
  opts: {
    maxTokens: number;
    extraBody?: Record<string, unknown>;
    maxAttempts?: number;
    feedback?: (err: unknown, attempt: number) => string;
    /** Pengaturan pengganti bila penalaran menghabiskan anggaran (sama dengan runSkitWriterAgent). */
    onReasoningExhausted?: { maxTokens: number; extraBody?: Record<string, unknown> };
  },
): Promise<{ value: T; attempts: number; cost: number } | { value: null; attempts: number; cost: number; lastError: string }> {
  const maxAttempts = opts.maxAttempts ?? 3;
  let gen: { maxTokens: number; extraBody?: Record<string, unknown> } = { maxTokens: opts.maxTokens, extraBody: opts.extraBody };
  let attemptPrompt = prompt;
  let cost = 0;
  let lastError = "";
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let res: CliGenerateResult;
    try {
      res = await cliGenerate(agent, attemptPrompt, gen);
    } catch (err) {
      if (!opts.onReasoningExhausted || !isReasoningExhausted(err) || gen === opts.onReasoningExhausted) throw err;
      console.error(`[${agent} #${attempt}] penalaran menghabiskan anggaran → ulang tanpa penalaran`);
      gen = opts.onReasoningExhausted;
      attemptPrompt = prompt;
      attempt--;
      continue;
    }
    cost += res.cost;
    console.error(`[${agent} #${attempt}] ${res.model} in=${res.inputTokens} out=${res.outputTokens} $${res.cost.toFixed(4)}`);
    if (!res.text.trim()) {
      // Output kosong biasanya = anggaran token habis untuk penalaran internal model.
      const choice = (res.raw as { choices?: Array<{ finish_reason?: string }> })?.choices?.[0];
      console.error(`  output kosong: finish_reason=${choice?.finish_reason}`);
    }
    try {
      return { value: accept(res.text), attempts: attempt, cost };
    } catch (err) {
      lastError = String(err).slice(0, 1500);
      console.error(`  ditolak: ${lastError.slice(0, 900)}`);
      attemptPrompt = opts.feedback
        ? `${prompt}\n\n${opts.feedback(err, attempt)}`
        : `${prompt}\n\nCATATAN PERBAIKAN: percobaan ke-${attempt} DITOLAK validator dengan alasan: ${lastError}\nPerbaiki SEMUA poin itu dan balas JSON lengkap.`;
    }
  }
  return { value: null, attempts: maxAttempts, cost, lastError };
}

export function cliArg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

/** Modul beat siap render (format remotion/src/skit/scripts/*.ts). */
export function beatModule(out: string, header: string, beats: unknown): string {
  const name = out.replace(/^.*[\\/]/, "").replace(/\.ts$/, "").replace(/[^a-zA-Z0-9]/g, "_");
  return `import type { SkitBeat } from "../types";\n\n${header}\nexport const ${name}: SkitBeat[] = ${JSON.stringify(beats, null, 2)};\n`;
}
