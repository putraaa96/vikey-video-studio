import { buildApp } from "./app.js";
import { startBatchScheduler } from "./batch/queue-manager.js";
import { startBackupScheduler } from "./services/backup-scheduler.js";
import { env } from "../../../core/env.js";
import { installGracefulShutdown } from "../../../core/ops/shutdown.js";
import { childLogger } from "../../../core/logger/index.js";

const log = childLogger("api");

async function main() {
  const app = buildApp();

  // Default binding is loopback-only (127.0.0.1) per security policy.
  // Inside Docker Compose API_HOST=0.0.0.0 is required for the port mapping;
  // the host-side port is then published on 127.0.0.1 only.
  const host = env.apiHost;
  await app.listen({ port: env.port, host });
  log.info({ port: env.port, host }, "Vikey API listening");

  // In-process batch queue: creates jobs one at a time via the existing
  // path, stops when the daily budget runs out. No extra service/container.
  const scheduler = startBatchScheduler();
  // Tahap F: backup DB harian di proses API yang sama (tanpa layanan baru).
  const backup = startBackupScheduler();
  installGracefulShutdown([() => scheduler.stop(), () => backup.stop(), () => app.close()], { name: "api", timeoutMs: 8000 });
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error("Fatal startup error:", err);
  process.exit(1);
});
