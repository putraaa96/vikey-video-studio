/**
 * Pemilih naskah terbaik dari beberapa kandidat (best-of-N) dengan rubrik
 * config/prompts/script-judge.v1.txt. Dipakai bila SCRIPT_CANDIDATES > 1:
 * model penulis murah menulis N versi, juri murah memilih satu. LLM disuntikkan
 * agar bisa dipakai di agent (lewat AI gateway) maupun di skrip uji tanpa DB.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { ScriptLike } from "./lint.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const JUDGE_TEMPLATE = path.resolve(__dirname, "../../config/prompts/script-judge.v1.txt");

export const SCRIPT_JUDGE_DIMENSIONS = ["hook", "konkret", "perubahan", "runtut", "bahasa", "cta"] as const;

const Score = z.coerce.number().min(1).max(5);
export const ScriptJudgeSchema = z.object({
  scores: z.array(
    z.object({
      id: z.string(),
      hook: Score,
      konkret: Score,
      perubahan: Score,
      runtut: Score,
      bahasa: Score,
      cta: Score,
      catatan: z.string().optional().default(""),
    }),
  ),
  best: z.string(),
});
export type ScriptJudgement = z.infer<typeof ScriptJudgeSchema>;
export type ScriptScore = ScriptJudgement["scores"][number];

export const scoreTotal = (s: ScriptScore) => SCRIPT_JUDGE_DIMENSIONS.reduce((a, k) => a + s[k], 0);

/** Id kandidat: "A", "B", ... */
export const candidateId = (i: number) => String.fromCharCode(65 + i);

export function scriptJudgePrompt(topic: string, scripts: ScriptLike[], ids = scripts.map((_, i) => candidateId(i))): string {
  const candidates = scripts
    .map((s, i) => `[${ids[i]}]\nhook: ${s.hook}\n${s.narration.map((n, j) => `narasi ${j + 1}: ${n}`).join("\n")}\ncta: ${s.cta}`)
    .join("\n\n");
  return readFileSync(JUDGE_TEMPLATE, "utf-8").replace("{{topic}}", topic).replace("{{candidates}}", candidates);
}

export function parseJudgement(text: string): ScriptJudgement {
  const raw = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  return ScriptJudgeSchema.parse(JSON.parse(raw));
}

/**
 * Pilih indeks kandidat terbaik. Skor total juri yang menentukan ("best" juri
 * hanya pemecah seri) — juri kadang menulis best yang tak sejalan dengan skornya.
 * Juri gagal (jaringan/JSON) -> kandidat pertama, bukan job gagal.
 */
export async function pickBestScript(
  llm: (prompt: string) => Promise<string>,
  topic: string,
  scripts: ScriptLike[],
): Promise<{ index: number; judgement: ScriptJudgement | null; error?: string }> {
  if (scripts.length <= 1) return { index: 0, judgement: null };
  try {
    const judgement = parseJudgement(await llm(scriptJudgePrompt(topic, scripts)));
    let index = 0;
    let best = -1;
    scripts.forEach((_, i) => {
      const s = judgement.scores.find((x) => x.id.trim().toUpperCase() === candidateId(i));
      if (!s) return;
      const t = scoreTotal(s) + (judgement.best.trim().toUpperCase() === candidateId(i) ? 0.5 : 0);
      if (t > best) {
        best = t;
        index = i;
      }
    });
    return { index, judgement };
  } catch (err) {
    return { index: 0, judgement: null, error: String(err) };
  }
}
