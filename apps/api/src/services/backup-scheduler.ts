import { env } from "../../../../core/env.js";
import { childLogger } from "../../../../core/logger/index.js";
import { pruneBackups, runBackup } from "../../../../core/studio/backup.js";

/**
 * Tahap F lapisan Studio: backup database terjadwal, berjalan di proses API
 * yang sudah ada (tanpa layanan/container baru). Loop menit: saat jam lokal
 * sama dengan STUDIO_BACKUP_HOUR dan belum dieksekusi hari ini -> backup +
 * pangkas ke STUDIO_BACKUP_KEEP terakhir.
 */

const log = childLogger("backup-scheduler");

export function startBackupScheduler(opts: { intervalMs?: number } = {}) {
  const intervalMs = opts.intervalMs ?? 60_000;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let lastRunDay: string | null = null;

  async function tick() {
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    if (now.getHours() === env.studioBackupHour && lastRunDay !== day) {
      lastRunDay = day;
      try {
        const result = await runBackup();
        const pruned = await pruneBackups(env.studioBackupKeep);
        log.info(
          { file: result.file, bytes: result.bytes, pruned: pruned.removed.length, keep: env.studioBackupKeep },
          "backup harian selesai",
        );
      } catch (err) {
        log.error({ err: String(err) }, "backup harian gagal");
      }
    }
  }

  async function loop() {
    if (stopped) return;
    await tick();
    if (!stopped) timer = setTimeout(loop, intervalMs);
  }

  timer = setTimeout(loop, intervalMs);
  log.info({ hour: env.studioBackupHour, keep: env.studioBackupKeep }, "backup scheduler started");
  return {
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}
