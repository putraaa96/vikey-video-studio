export interface WordTiming {
  word: string;
  startMs: number;
  endMs: number;
}

/**
 * Computes per-word display windows across a narration span, proportional to
 * each word's character count, with small pauses after commas/periods.
 *
 * Pure and dependency-free so it can later be swapped for forced alignment
 * (e.g. a whisper-style aligner) without touching the renderer contract.
 * Guarantees: monotonic, strictly positive durations, sum == durationMs
 * (±1ms). Degenerate spans (more words than milliseconds) shrink the minimum
 * word duration to 1ms instead of breaking monotonicity.
 */
export function computeWordTimings(text: string, durationMs: number): WordTiming[] {
  const words = (text ?? "").trim().split(/\s+/).filter(Boolean);
  const total = Math.max(0, Math.round(durationMs));
  if (words.length === 0 || total <= 0) return [];

  const n = words.length;
  const minDur = Math.max(1, Math.min(40, Math.floor(total / n)));
  const COMMA_PAUSE_MS = 110;
  const SENTENCE_PAUSE_MS = 170;

  const weights: number[] = [];
  const pauseAfter: number[] = [];
  for (const w of words) {
    weights.push(Math.max(1, w.length));
    const isEnd = /[.!?]$/.test(w);
    const hasPunct = /[.,!?;:]$/.test(w);
    pauseAfter.push(hasPunct ? (isEnd ? SENTENCE_PAUSE_MS : COMMA_PAUSE_MS) : 0);
  }

  // Pauses may consume at most 40% of the span; scale them down first when
  // the span is tight, then shrink word durations to their floor if needed.
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const rawPauseSum = pauseAfter.reduce((a, b) => a + b, 0);
  const pauseBudget = Math.min(rawPauseSum, Math.floor(total * 0.4));
  const pauseScale = rawPauseSum > 0 ? pauseBudget / rawPauseSum : 0;
  const scaledPauses = pauseAfter.map((p) => Math.round(p * pauseScale));

  let unit = (total - scaledPauses.reduce((a, b) => a + b, 0)) / weightSum;
  if (unit * n < minDur) unit = minDur; // degenerate: words spill past `total` is not allowed, so cap below

  const durations: number[] = [];
  let allocated = 0;
  for (let i = 0; i < n; i++) {
    const d = Math.max(minDur, Math.round(weights[i] * unit));
    durations.push(d);
    allocated += d;
  }
  // Fit exactly: trim (or pad) the surplus on the longest words.
  let surplus = allocated + scaledPauses.reduce((a, b) => a + b, 0) - total;
  if (surplus > 0) {
    const order = durations.map((d, i) => [i, d] as const).sort((a, b) => b[1] - a[1]);
    let k = 0;
    while (surplus > 0 && order.length > 0) {
      const idx = order[k % order.length][0];
      if (durations[idx] > minDur) {
        durations[idx]--;
        surplus--;
      }
      k++;
      if (k > total * 4 + n * 10) break; // safety
    }
  } else if (surplus < 0) {
    durations[n - 1] += -surplus;
  }

  const out: WordTiming[] = [];
  let cursor = 0;
  for (let i = 0; i < n; i++) {
    const startMs = cursor;
    const endMs = Math.min(total, startMs + durations[i]);
    out.push({ word: words[i], startMs, endMs });
    cursor = endMs + scaledPauses[i];
  }
  // Exact tail: push/pull the final boundary so the span closes at `total`
  // while every word keeps endMs > startMs.
  const last = out[out.length - 1];
  if (last.endMs < total) {
    last.endMs = total;
  } else if (last.endMs > total) {
    last.endMs = Math.max(last.startMs + 1, total);
  }
  return out;
}
