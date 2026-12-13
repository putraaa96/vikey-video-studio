import { childLogger } from "../logger/index.js";

const log = childLogger("shutdown");

/**
 * Shutdown anggun yang TIDAK pernah menggantung: tutup sumber daya dengan batas
 * waktu lalu keluar apa pun hasilnya. Worker BullMQ menunggu job aktif selesai
 * saat ditutup; render panjang bisa memakan menit, sehingga tanpa batas ini
 * `docker stop`/restart macet. Job yang terputus akan dilanjutkan lewat
 * mekanisme lanjutkan-dari-checkpoint (keluaran tahap yang selesai di-cache).
 */
export function installGracefulShutdown(closers: Array<() => Promise<unknown> | unknown>, opts: { timeoutMs?: number; name?: string } = {}): () => Promise<void> {
  const timeoutMs = opts.timeoutMs ?? 12_000;
  let started = false;
  const run = async (signal: string) => {
    if (started) return;
    started = true;
    log.info({ signal, service: opts.name }, "shutdown dimulai");
    const force = setTimeout(() => {
      log.warn({ timeoutMs }, "shutdown melewati batas waktu; keluar paksa");
      process.exit(0);
    }, timeoutMs);
    force.unref?.();
    await Promise.allSettled(closers.map(async (c) => c()));
    clearTimeout(force);
    process.exit(0);
  };
  process.on("SIGTERM", () => void run("SIGTERM"));
  process.on("SIGINT", () => void run("SIGINT"));
  return () => run("manual");
}
