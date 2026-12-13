/**
 * Fase 8 — cost guard produksi (murni, tanpa DB/Redis).
 *
 * Dua guard deterministik:
 *  - per beat: panggilan LLM storyboard melebihi batas normal (default 2) —
 *    tanda composition/juri berulang tanpa perlu;
 *  - per job: total biaya melewati target — alert sekali per job.
 * Pemanggil (pipeline, cost-engine) meneruskan hasilnya ke log/alert.
 */

/** Batas panggilan normal per beat (env STORYBOARD_MAX_CALLS_PER_BEAT, default 2). */
export function beatCallLimit(): number {
  const n = parseInt(process.env.STORYBOARD_MAX_CALLS_PER_BEAT ?? "2", 10);
  return Number.isFinite(n) && n > 0 ? n : 2;
}

/** Ambang biaya per job untuk alert (env JOB_COST_ALERT_USD; 0 = mati). */
export function jobCostAlertUsd(): number {
  const n = parseFloat(process.env.JOB_COST_ALERT_USD ?? "0.15");
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export interface CostGuardInput {
  /** jumlah panggilan LLM per sceneIndex (storyboard) */
  beatCalls: Record<number, number>;
  /** total biaya job sejauh ini (0 = cek beat saja) */
  jobTotalUsd?: number;
}

export interface CostGuardResult {
  /** peringatan (log job), mis. beat yang boros */
  warnings: string[];
  /** pesan alert (raiseAlert) bila melewati ambang; null bila aman/mati */
  alert: string | null;
}

export function costGuard(input: CostGuardInput, beatLimit = beatCallLimit(), alertUsd = jobCostAlertUsd()): CostGuardResult {
  const warnings: string[] = [];
  for (const [beat, calls] of Object.entries(input.beatCalls)) {
    if (calls > beatLimit) warnings.push(`beat ${beat} memakai ${calls} panggilan LLM (batas ${beatLimit}) — cek pola/juri berulang`);
  }
  let alert: string | null = null;
  if (alertUsd > 0 && input.jobTotalUsd && input.jobTotalUsd > alertUsd) {
    alert = `Biaya job $${input.jobTotalUsd.toFixed(4)} melewati target $${alertUsd.toFixed(2)} — periksa retry/beat boros via scripts/cost-analyze.ts`;
  }
  return { warnings, alert };
}
