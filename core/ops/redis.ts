import { Redis } from "ioredis";
import { env } from "../env.js";

/** Koneksi Redis sesaat (aman untuk API dan worker); gagal → null, tidak melempar. */
export async function withRedis<T>(fn: (redis: Redis) => Promise<T>): Promise<T | null> {
  const redis = new Redis(env.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1, connectTimeout: 2000, retryStrategy: () => null });
  try {
    await redis.connect();
    return await fn(redis);
  } catch {
    return null;
  } finally {
    redis.disconnect();
  }
}
