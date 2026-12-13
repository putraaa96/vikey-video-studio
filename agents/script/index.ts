import { runAgent } from "../../core/orchestrator/run-agent.js";
import {
  ScriptOutputSchema,
  ScriptOutput,
  ResearchOutput,
  Brief,
  CtaInstruction,
  validateCtaAgainstBrief,
} from "../../core/validator/schemas.js";
import { lintScript, promisedCount } from "../../core/script/lint.js";
import { pickBestScript } from "../../core/script/judge.js";
import { aiGenerate } from "../../core/router/ai-gateway.js";

export interface ScriptInput {
  videoJobId: string;
  research: ResearchOutput;
  topic?: string;
  durationTarget?: string;
  /* Audiens opsional (kolom top-level job). Kosong -> blok {{#audience}}
     hilang total dari prompt. */
  audience?: string;
  /* Fase 1: brief opsional + CTA ter-resolve (dari brief atau bawaan aman
     dari topik). Tanpa keduanya, guard penawaran tetap aktif. */
  brief?: Brief | null;
  cta?: CtaInstruction;
}

/** Extract lowercase word tokens long enough to carry meaning. */
function salientTokens(text: string): Set<string> {
  const stopwords = new Set([
    "yang", "dan", "atau", "untuk", "dengan", "pada", "dari", "itu", "ini", "apa",
    "bagaimana", "adalah", "para", "ke", "di", "the", "a", "an", "of", "to", "in",
  ]);
  return new Set(
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !stopwords.has(w)),
  );
}

/** Indonesian-clitic-friendly match: ctr/ctrnya, iklan/iklanmu. */
function tokensOverlap(a: Set<string>, b: Set<string>): boolean {
  for (const x of a) {
    for (const y of b) {
      if (x === y || x.startsWith(y) || y.startsWith(x)) return true;
    }
  }
  return false;
}

export interface TopicContext {
  topic?: string;
  angle?: string;
  keyPoints?: string[];
}

/**
 * Deterministic topic guard. Rejects (retryable via runAgent) scripts that
 * are empty, repeat beats, or drift off the requested context.
 *
 * On-topicness is measured against the UNION of topic + research.angle +
 * research.keyPoints tokens (live models legitimately phrase a beat with
 * related vocabulary — "Link Clicks" for a CTR topic — that shares no literal
 * word with the raw topic). When the full research context is provided, a
 * script passes if >= 60% of narration beats overlap that union. When only a
 * raw topic string is available (legacy call signature), lexical matching is
 * unreliable, so every beat must overlap to pass.
 */
export function assertTopicBoundScript(script: ScriptOutput, topic?: string, context?: TopicContext): void {
  const lines = [script.hook, ...script.narration, script.cta].map((l) => l.trim());
  for (const line of lines) {
    if (!line || line.length < 3) {
      throw new Error(`Script guard: empty beat detected (${JSON.stringify(line).slice(0, 60)})`);
    }
  }

  const narrationLower = script.narration.map((l) => l.toLowerCase());
  const unique = new Set(narrationLower);
  if (unique.size !== narrationLower.length) {
    throw new Error(`Script guard: repeated narration beats detected (${narrationLower.length - unique.size} duplicate(s))`);
  }

  if (context && (context.angle || (context.keyPoints?.length ?? 0) > 0 || context.topic)) {
    const allowed = new Set<string>();
    for (const t of [context.topic ?? "", context.angle ?? "", ...(context.keyPoints ?? [])]) {
      for (const tok of salientTokens(t)) allowed.add(tok);
    }
    if (allowed.size > 0) {
      const off = script.narration
        .map((line, i) => [i, line] as const)
        .filter(([, line]) => !tokensOverlap(salientTokens(line), allowed));
      if (off.length / script.narration.length > 0.4) {
        throw new Error(
          `Script guard: only ${script.narration.length - off.length}/${script.narration.length} narration beats relate to the topic/research context; off-topic beats: ${off
            .map(([i, line]) => `#${i}: ${line.slice(0, 60)}`)
            .join(" | ")}`,
        );
      }
    }
    return;
  }

  if (topic) {
    const topicTokens = salientTokens(topic);
    for (const [i, line] of script.narration.entries()) {
      const lineTokens = salientTokens(line);
      if (topicTokens.size > 0 && !tokensOverlap(lineTokens, topicTokens)) {
        throw new Error(
          `Script guard: narration beat ${i} is off-topic (no overlap with topic keywords): ${line.slice(0, 80)}`,
        );
      }
    }
  }
}

/** Script Agent: research -> hook / narration / CTA, topic-enforced.
 * Fase 2: prompt v6 — isi lebih konkret & natural (aturan 8-9), plus lint
 * deterministik (core/script/lint.ts) di dalam loop: kalimat terlalu panjang /
 * beat kembar -> retry SATU kali dengan feedback; pola klise hanya warning.
 * Bentuk output tidak berubah (hook/narration/cta) sehingga pipeline
 * downstream (production, storyboard) tidak tersentuh. */
export async function runScriptAgent(input: ScriptInput): Promise<ScriptOutput> {
  const version = scriptPromptVersion();
  const n = scriptCandidates();
  if (n <= 1) return runScriptOnce(input, version);
  // Best-of-N: N kandidat paralel (kunci cache berbeda lewat `candidate`), lalu
  // juri murah (rute quality_review) memilih satu. Kandidat yang gagal guard dibuang.
  const settled = await Promise.allSettled(Array.from({ length: n }, (_, i) => runScriptOnce(input, version, i)));
  const ok = settled.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  if (!ok.length) throw (settled[0] as PromiseRejectedResult).reason;
  const { index, error } = await pickBestScript(
    async (prompt) => (await aiGenerate({ task: "review", prompt, videoJobId: input.videoJobId, stage: "script_judge", promptVersion: "script-judge-v1", maxOutputTokens: 1500 })).text,
    input.topic ?? "",
    ok,
  );
  if (error) console.warn(`[script] juri kandidat gagal, pakai kandidat pertama: ${error.slice(0, 160)}`);
  return ok[index];
}

/** Versi prompt naskah: bawaan v9 (teladan + lint ketat, A/B 2026-10-14); SCRIPT_PROMPT=v8 = perilaku lama. */
export function scriptPromptVersion(): "v8" | "v9" {
  return process.env.SCRIPT_PROMPT === "v8" ? "v8" : "v9";
}

/** Jumlah kandidat naskah (best-of-N). SCRIPT_CANDIDATES kosong/1 = satu naskah seperti biasa. */
export function scriptCandidates(): number {
  const n = Number.parseInt(process.env.SCRIPT_CANDIDATES ?? "1", 10);
  return Number.isFinite(n) ? Math.min(Math.max(n, 1), 4) : 1;
}

/** Variabel template naskah (dipakai agent dan skrip uji A/B — satu sumber). */
export function scriptPromptVars(input: Omit<ScriptInput, "videoJobId">): Record<string, unknown> {
  return {
    topic: input.topic ?? "",
    angle: input.research.angle,
    hooks: input.research.hooks,
    keyPoints: input.research.keyPoints,
    durationTarget: input.durationTarget ?? "auto",
    cta: input.cta ?? null,
    // Opsional: hanya disertakan bila diisi, agar blok {{#audience}} /
    // {{#singleMessage}} hilang total ketika kosong (prompt = v6).
    ...(input.audience ? { audience: input.audience } : {}),
    ...(promisedCount(input.topic) ? { listCount: promisedCount(input.topic) } : {}),
    ...(input.brief?.singleMessage ? { singleMessage: input.brief.singleMessage } : {}),
  };
}

/**
 * Semua guard naskah (topik, CTA, lint). Melempar Error yang diumpankan balik ke
 * percobaan berikutnya. `strict` = lint ketat script v9.
 */
export function assertScriptGuards(out: ScriptOutput, input: Omit<ScriptInput, "videoJobId">, strict: boolean): void {
  assertTopicBoundScript(out, input.topic, {
    topic: input.topic,
    angle: input.research.angle,
    keyPoints: input.research.keyPoints,
  });
  // brief null = job tanpa brief: aturan penawaran tetap dipaksakan,
  // keselarasan tipe hanya bila brief eksplisit (lihat fungsi di schemas).
  // CTA ter-resolve (brief atau bawaan "save") juga ditegakkan jenisnya: tanpa ini
  // job tanpa brief bisa berakhir tanpa ajakan simpan.
  validateCtaAgainstBrief(out.cta, input.cta ? { ...(input.brief ?? {}), cta: input.cta } : input.brief ?? null);
  const lint = lintScript(out, { topic: input.topic, strict });
  if (lint.errors.length) throw new Error(`Script lint: ${lint.errors.join("; ")}`);
}

async function runScriptOnce(input: ScriptInput, version: "v8" | "v9", candidate?: number): Promise<ScriptOutput> {
  const strict = version === "v9";
  const { output } = await runAgent<ScriptOutput>({
    videoJobId: input.videoJobId,
    agentName: "script",
    input: {
      // Hanya untuk best-of-N: membedakan kunci cache tiap kandidat (tidak dipakai template).
      ...(candidate !== undefined ? { candidate } : {}),
      ...scriptPromptVars(input),
    },
    // v7: v6 + CTA bukan salinan judul, satu ide per beat, wajib angka ilustratif,
    // penyebab nyata (bukan klaim umum). v6: v5 + aturan konkret/anti-klise. Topic guard, CTA guard, lint, dan
    // skema tidak berubah bentuk. Cache script lama (v5) basi via promptVersion.
    // v9: v8 diringkas + naskah teladan (bagus/buruk) + cek diri; dipasangkan dengan lint ketat.
    promptVersion: version,
    schema: ScriptOutputSchema,
    // Fase 2: rewrite LLM karena lint/guard maksimal SATU kali (maxAttempts 2)
    // — attempt ketiga terbukti jarang menolong dan selalu berbayar.
    // v9: 3 percobaan — lint ketat menolak lebih banyak, dan uji A/B menunjukkan model
    // murah kadang butuh dua kali perbaikan (mis. kata penawaran di CTA).
    maxAttempts: strict ? 3 : 2,
    // Batas atas (bukan biaya): model yang "berpikir" panjang sempat mengembalikan
    // respons kosong di batas bawaan 1024.
    // DeepSeek V4.1 Flash ikut "berpikir": token pikir dihitung di batas ini. 3072 sesekali
    // habis untuk berpikir -> HTTP 502 (A/B 2026-10-14). Yang ditagih hanya token terpakai.
    maxOutputTokens: 6144,
    // Guards run INSIDE runAgent: a rejection is stored as a failed attempt
    // (isValid:false, never cached) and retried with the guard error fed back
    // into the prompt — instead of failing the whole workflow after the fact.
    validate: (out) => assertScriptGuards(out, input, strict),
  });
  const lint = lintScript(output, { topic: input.topic, strict });
  if (lint.warnings.length) console.warn(`[script] pola klise (warning, tidak diulang): ${lint.warnings.join("; ")}`);
  return output;
}
