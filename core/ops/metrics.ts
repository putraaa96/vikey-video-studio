import { withRedis } from "./redis.js";

/**
 * Metrik operasional ringan di Redis hash `vikey:ops:metrics` (counter) dan
 * list durasi render. Tanpa dependensi baru; dibaca GET /studio/metrics
 * (JSON) dan GET /metrics (teks Prometheus).
 */
const HASH = "vikey:ops:metrics";
const RENDER_SECONDS = "vikey:ops:render-seconds";

export type Counter =
  | "render_cache_hit"
  | "render_cache_miss"
  | "render_jobs_ok"
  | "render_jobs_failed"
  | "preview_jobs_ok"
  | "revision_jobs_ok"
  | "revision_jobs_failed"
  | "canary_ok"
  | "canary_failed"
  | "alerts_total";

export async function incMetric(name: Counter, by = 1): Promise<void> {
  await withRedis((r) => r.hincrby(HASH, name, by));
}

export async function recordRenderSeconds(seconds: number): Promise<void> {
  await withRedis(async (r) => {
    await r.lpush(RENDER_SECONDS, seconds.toFixed(1));
    await r.ltrim(RENDER_SECONDS, 0, 49);
  });
}

export interface MetricsSnapshot {
  counters: Record<string, number>;
  cacheHitRatio: number | null;
  renderSeconds: { count: number; avg: number | null; p95: number | null; last: number | null };
}

export async function readMetrics(): Promise<MetricsSnapshot> {
  const data = await withRedis(async (r) => ({ h: await r.hgetall(HASH), l: await r.lrange(RENDER_SECONDS, 0, 49) }));
  const counters: Record<string, number> = {};
  for (const [k, v] of Object.entries(data?.h ?? {})) counters[k] = Number(v);
  const hit = counters.render_cache_hit ?? 0;
  const miss = counters.render_cache_miss ?? 0;
  const secs = (data?.l ?? []).map(Number).filter(Number.isFinite);
  const sorted = [...secs].sort((a, b) => a - b);
  return {
    counters,
    cacheHitRatio: hit + miss > 0 ? Number((hit / (hit + miss)).toFixed(3)) : null,
    renderSeconds: {
      count: secs.length,
      avg: secs.length ? Number((secs.reduce((a, b) => a + b, 0) / secs.length).toFixed(1)) : null,
      p95: sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : null,
      last: secs.length ? secs[0] : null,
    },
  };
}
