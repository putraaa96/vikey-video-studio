import { createHash } from "node:crypto";
import { withRedis } from "./redis.js";

/**
 * Idempotency-Key untuk operasi pembuatan (POST /videos). Redis NX + TTL.
 * Permintaan ulang dengan kunci sama mengembalikan hasil pertama, bukan job baru
 * (mencegah dobel-biaya LLM/TTS saat klien mengulang karena timeout).
 */
const TTL_S = 24 * 3600;

const keyOf = (scope: string, key: string) => `vikey:idem:${scope}:${createHash("sha256").update(key).digest("hex").slice(0, 32)}`;

export type Claim =
  | { status: "new" }
  | { status: "done"; value: string }
  | { status: "pending" }
  | { status: "unavailable" };

export async function claimIdempotency(scope: string, key: string): Promise<Claim> {
  const res = await withRedis(async (r) => {
    const k = keyOf(scope, key);
    const ok = await r.set(k, "pending", "EX", TTL_S, "NX");
    if (ok === "OK") return { status: "new" } as Claim;
    const v = await r.get(k);
    return (v && v !== "pending" ? { status: "done", value: v } : { status: "pending" }) as Claim;
  });
  return res ?? { status: "unavailable" };
}

export async function completeIdempotency(scope: string, key: string, value: string): Promise<void> {
  await withRedis((r) => r.set(keyOf(scope, key), value, "EX", TTL_S));
}

/** Gagal membuat → lepas klaim agar klien boleh mencoba lagi dengan kunci sama. */
export async function releaseIdempotency(scope: string, key: string): Promise<void> {
  await withRedis((r) => r.del(keyOf(scope, key)));
}
