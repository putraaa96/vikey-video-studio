/**
 * Fase 0 — atribusi biaya.
 *
 * Logika murni (tanpa DB): mengubah daftar cost_events + agent_outputs
 * menjadi ringkasan per tahap / promptVersion / beat / attempt, dan
 * memisahkan biaya yang TERBUANG (attempt gagal: schema/guard) dari biaya
 * yang menghasilkan keluaran valid.
 *
 * Dipakai oleh `scripts/cost-analyze.ts`, `GET /videos/:id/report`, dan
 * `GET /studio/metrics`. Tidak menyentuh pipeline visual/prompt.
 */

export interface CostMetadata {
  /** agent runAgent: planner | research | script | production | review | repair */
  agent?: string;
  /** tahap nyata: planner|research|script|production|storyboard|review|repair */
  stage?: string;
  promptVersion?: string;
  /** percobaan ke-berapa di loop runAgent (1..maxAttempts) */
  attemptNumber?: number;
  /** fingerprint tugas; kunci join ke agent_outputs */
  taskHash?: string;
  /** beat/scene tempat biaya ini dikeluarkan (storyboard) */
  sceneIndex?: number;
  [key: string]: unknown;
}

export interface CostEventLite {
  type: string;
  provider?: string | null;
  model?: string | null;
  unitsUsed: number;
  costUsd: number;
  createdAt?: string | Date;
  metadata?: CostMetadata | null;
}

export interface AgentOutputLite {
  taskHash: string;
  attemptNumber: number;
  isValid: boolean;
}

export type CostClass = "required" | "qa" | "retry" | "revision";

const QA_STAGES = new Set(["review", "asset"]);
const REVISION_STAGES = new Set(["repair"]);

/** Buang key undefined agar aman ditulis ke kolom Json Prisma. */
export function compact<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) out[k] = v;
  return out as T;
}

/** Klasifikasi biaya: retry (terbuang) > qa/revisi > wajib. */
export function classifyCost(stage: string | undefined, wasted: boolean): CostClass {
  if (wasted) return "retry";
  if (stage && QA_STAGES.has(stage)) return "qa";
  if (stage && REVISION_STAGES.has(stage)) return "revision";
  return "required";
}

export interface CostBreakdown {
  events: number;
  totalUsd: number;
  byStage: Record<string, number>;
  byPromptVersion: Record<string, number>;
  byBeat: Record<string, number>;
  byClass: Record<CostClass, number>;
  retry: { count: number; usd: number };
}

const round = (n: number, dp = 6) => Number(n.toFixed(dp));

/**
 * Ringkas biaya. `wasted` = ada agent_output isValid:false dengan
 * (taskHash, attemptNumber) yang sama dan TIDAK ada output valid dengan
 * kunci itu. Cost event tanpa taskHash/attemptNumber diperlakukan "wajib".
 */
export function summarizeCost(events: CostEventLite[], outputs: AgentOutputLite[]): CostBreakdown {
  const valid = new Set<string>();
  const invalid = new Set<string>();
  for (const o of outputs) {
    const key = `${o.taskHash}:${o.attemptNumber}`;
    (o.isValid ? valid : invalid).add(key);
  }
  const isWasted = (m: CostMetadata | null | undefined): boolean => {
    if (!m?.taskHash || m.attemptNumber === undefined || m.attemptNumber === null) return false;
    const key = `${m.taskHash}:${m.attemptNumber}`;
    return invalid.has(key) && !valid.has(key);
  };

  const byStage: Record<string, number> = {};
  const byPromptVersion: Record<string, number> = {};
  const byBeat: Record<string, number> = {};
  const byClass: Record<CostClass, number> = { required: 0, qa: 0, retry: 0, revision: 0 };
  let totalUsd = 0;
  let retryCount = 0;

  for (const e of events) {
    const m = e.metadata ?? undefined;
    const stage = m?.stage ?? m?.agent ?? "(tanpa tahap)";
    const wasted = isWasted(m);
    totalUsd += e.costUsd;
    byStage[stage] = (byStage[stage] ?? 0) + e.costUsd;
    if (m?.promptVersion) byPromptVersion[m.promptVersion] = (byPromptVersion[m.promptVersion] ?? 0) + e.costUsd;
    if (m?.sceneIndex !== undefined && m.sceneIndex !== null) byBeat[String(m.sceneIndex)] = (byBeat[String(m.sceneIndex)] ?? 0) + e.costUsd;
    byClass[classifyCost(stage, wasted)] += e.costUsd;
    if (wasted) retryCount++;
  }

  const roundMap = (m: Record<string, number>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, round(v)]));
  return {
    events: events.length,
    totalUsd: round(totalUsd),
    byStage: roundMap(byStage),
    byPromptVersion: roundMap(byPromptVersion),
    byBeat: roundMap(byBeat),
    byClass: { required: round(byClass.required), qa: round(byClass.qa), retry: round(byClass.retry), revision: round(byClass.revision) },
    retry: { count: retryCount, usd: round(byClass.retry) },
  };
}
