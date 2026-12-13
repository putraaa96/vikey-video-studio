import { Redis } from "ioredis";
import { env } from "../env.js";

/**
 * Tahap F lapisan Studio: heartbeat worker + cek gateway tanpa LLM berbayar.
 * Worker menulis kunci Redis dengan TTL tiap 30 dtk; API membacanya untuk
 * health check (worker mati -> kunci kadaluarsa -> status "down").
 * Tidak ada kredensial yang ditulis/dikembalikan.
 */

export const HEARTBEAT_TTL_S = 90;

export function heartbeatKey(name: string): string {
  return `vikey:heartbeat:${name}`;
}

/** Koneksi Redis sesaat untuk satu operasi (aman untuk API & worker). */
async function withRedis<T>(fn: (redis: Redis) => Promise<T>): Promise<T> {
  const redis = new Redis(env.redisUrl, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
    retryStrategy: () => null,
  });
  try {
    await redis.connect();
    return await fn(redis);
  } finally {
    redis.disconnect();
  }
}

export async function writeHeartbeat(name: string): Promise<void> {
  try {
    await withRedis((r) => r.set(heartbeatKey(name), Date.now().toString(), "EX", HEARTBEAT_TTL_S));
  } catch {
    // heartbeat gagal tidak boleh menggagalkan worker
  }
}

export async function readHeartbeat(name: string): Promise<{ alive: boolean; ageSeconds: number | null }> {
  try {
    const value = await withRedis((r) => r.get(heartbeatKey(name)));
    if (!value) return { alive: false, ageSeconds: null };
    const ts = Number(value);
    if (!Number.isFinite(ts)) return { alive: false, ageSeconds: null };
    const age = Math.max(0, Math.round((Date.now() - ts) / 1000));
    return { alive: age <= HEARTBEAT_TTL_S, ageSeconds: age };
  } catch {
    return { alive: false, ageSeconds: null };
  }
}

/**
 * Cek gateway OpenAI-compatible TANPA memanggil LLM berbayar:
 * GET /models (ringan, hanya auth check). Tidak pernah mencatat/mengembalikan kunci.
 */
export async function checkGateway(): Promise<{ ok: boolean; status: string; httpStatus?: number }> {
  if (!env.openaiApiKey) return { ok: true, status: "tanpa kunci (mock/lokal)" };
  try {
    const res = await fetch(`${env.openaiBaseUrl.replace(/\/$/, "")}/models`, {
      headers: { Authorization: `Bearer ${env.openaiApiKey}` },
      signal: AbortSignal.timeout(6000),
    });
    return { ok: res.ok, status: res.ok ? "merespons" : `HTTP ${res.status}`, httpStatus: res.status };
  } catch (err) {
    return { ok: false, status: `gagal dihubungi: ${String(err).slice(0, 120)}` };
  }
}
