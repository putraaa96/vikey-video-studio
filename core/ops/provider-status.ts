import { withRedis } from "./redis.js";

/**
 * Status provider LLM (saldo/kuota). Bukan angka saldo asli (gateway tidak menyediakannya),
 * tetapi bukti terakhir: kapan panggilan terakhir BERHASIL dan kapan terakhir ditolak karena
 * saldo/kuota habis. Dipakai banner dashboard + peringatan pra-pembuatan job.
 */
// dibaca saat dipakai (bukan saat impor) agar tes dapat memakai prefix terpisah
const prefix = () => process.env.OPS_REDIS_PREFIX ?? "vikey:ops";
const okKey = () => `${prefix()}:provider:ok`;
const quotaKey = () => `${prefix()}:provider:quota`;

export type ProviderStatus = {
  state: "ok" | "quota" | "unknown";
  lastOkAt: string | null;
  lastQuotaAt: string | null;
  /** potongan teks galat provider (mis. "Available: Rp3.019") untuk ditampilkan apa adanya */
  message: string | null;
  availableText: string | null;
};

let lastOkMark = 0;
/** Panggilan LLM berhasil. Dibatasi 1×/30 dtk per proses agar tidak membebani Redis. */
export async function markProviderOk(now = Date.now()): Promise<void> {
  if (now - lastOkMark < 30_000) return;
  lastOkMark = now;
  await withRedis((r) => r.set(okKey(), new Date(now).toISOString()));
}

export function parseAvailable(message: string): string | null {
  const m = /Available:\s*(-?Rp\s?-?[\d.,]+)/i.exec(message);
  return m ? m[1].replace(/\s+/g, "") : null;
}

export async function markProviderQuota(message: string, now = Date.now()): Promise<void> {
  const payload = JSON.stringify({ at: new Date(now).toISOString(), message: message.slice(0, 300), available: parseAvailable(message) });
  await withRedis((r) => r.set(quotaKey(), payload));
}

export async function getProviderStatus(): Promise<ProviderStatus> {
  const raw = await withRedis(async (r) => ({ ok: await r.get(okKey()), quota: await r.get(quotaKey()) }));
  if (!raw) return { state: "unknown", lastOkAt: null, lastQuotaAt: null, message: null, availableText: null };
  let q: { at?: string; message?: string; available?: string | null } | null = null;
  try { q = raw.quota ? JSON.parse(raw.quota) : null; } catch { q = null; }
  const okAt = raw.ok ? Date.parse(raw.ok) : 0;
  const qAt = q?.at ? Date.parse(q.at) : 0;
  // Penolakan terbaru lebih baru dari panggilan sukses terakhir → provider dianggap bermasalah.
  const state: ProviderStatus["state"] = qAt && qAt >= okAt ? "quota" : okAt ? "ok" : "unknown";
  return { state, lastOkAt: raw.ok ?? null, lastQuotaAt: q?.at ?? null, message: state === "quota" ? q?.message ?? null : null, availableText: state === "quota" ? q?.available ?? null : null };
}
