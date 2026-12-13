import { cleanupOldRenders, pruneStockCache } from "../video/retention.js";

/**
 * Retention CLI:
 *   tsx scripts/cleanup-renders.ts            -> sweep DONE jobs older than 7 days + prune 2 GB stock cache
 *   tsx scripts/cleanup-renders.ts <days>     -> custom age threshold
 * Never touches non-DONE jobs; DONE jobs keep final.mp4 + DB metadata.
 */
async function main() {
  const days = Number(process.argv[2] ?? "7");
  if (!Number.isFinite(days) || days <= 0) {
    console.error("Pemakaian: tsx scripts/cleanup-renders.ts [maxAgeDays=7]");
    process.exit(1);
  }

  const sweeps = await cleanupOldRenders(days);
  console.log(`Retensi renders: ${sweeps.jobsSwept} job DONE >${days} hari disapu, ${sweeps.removedFiles} file dihapus`);

  const cache = await pruneStockCache();
  console.log(`Cache klip stok: ${cache.removed} file dibuang, ${(cache.bytesFreed / 1024 / 1024).toFixed(1)} MB dibebaskan`);

  process.exit(0);
}

main().catch((err) => {
  console.error("Cleanup GAGAL:", err);
  process.exit(1);
});
