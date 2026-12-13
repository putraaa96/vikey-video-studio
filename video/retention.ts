import { readdir, rm, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { prisma } from "../core/db.js";
import { env } from "../core/env.js";
import { childLogger } from "../core/logger/index.js";

const log = childLogger("retention");

/** Shared cache for downloaded stock clips (URL-hash keyed), LRU-capped. */
export function stockCacheDir(): string {
  return path.join(env.storageRoot, "cache", "clips");
}

export const STOCK_CACHE_MAX_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB

const JOB_ARTIFACT_PATTERNS = [
  /^asset-.*\.(mp4|jpg|jpeg|png|webm)$/i, // downloaded stock clips
  /^(shot|scene|scene-final)-.*\.mp4$/i, // intermediate render segments
  /^remotion-props\.json$/i,
  /^concat.*\.txt$/i,
  /\.ass$/i, // subtitle/card overlays
];

/**
 * After a job reaches DONE its intermediates are disposable: the final MP4
 * (muxed audio included) and the DB metadata are the artifacts worth keeping.
 * Per-job stock clips, shot/scene segments, .ass overlays and the job's
 * narration WAVs are removed; final.mp4 stays.
 */
export async function cleanupJobRenderArtifacts(
  videoJobId: string,
  opts: { keepVoice?: boolean } = {},
): Promise<{ removedFiles: number }> {
  // Fase 6/7: WAV narasi DIPERTAHANKAN setelah DONE (kecil) agar revisi visual/
  // motion tidak men-sintesis ulang VO (biaya + suara berubah). Baru dibuang
  // oleh sweep umur (cleanupOldRenders) dengan keepVoice=false.
  const keepVoice = opts.keepVoice ?? true;
  let removed = 0;
  const dir = path.join(env.storageRoot, "renders", videoJobId);

  try {
    const entries = await readdir(dir).catch(() => []);
    for (const name of entries) {
      if (name === "final.mp4") continue;
      if (JOB_ARTIFACT_PATTERNS.some((re) => re.test(name))) {
        await rm(path.join(dir, name), { force: true }).catch(() => undefined);
        removed++;
      }
    }
  } catch (err) {
    log.warn({ videoJobId, err: String(err) }, "render artifact cleanup failed (non-fatal)");
  }

  // Narration WAVs referenced by this job's scenes (content-addressed cache
  // in storage/voice; the muxed final.mp4 no longer needs them).
  try {
    const scenes = keepVoice ? [] : await prisma.scene.findMany({
      where: { videoJobId },
      select: { voiceAssetPath: true },
    });
    for (const s of scenes) {
      if (s.voiceAssetPath) {
        await unlink(s.voiceAssetPath).catch(() => undefined);
        removed++;
      }
    }
  } catch (err) {
    log.warn({ videoJobId, err: String(err) }, "voice WAV cleanup failed (non-fatal)");
  }

  if (removed > 0) log.info({ videoJobId, removed }, "post-DONE artifact cleanup");
  return { removedFiles: removed };
}

/**
 * Sweeps intermediate artifacts of DONE jobs older than `maxAgeDays`.
 * Non-DONE jobs are never touched, and even DONE jobs keep final.mp4.
 */
export async function cleanupOldRenders(maxAgeDays = 7): Promise<{ jobsSwept: number; removedFiles: number }> {
  const cutoff = new Date(Date.now() - maxAgeDays * 24 * 60 * 60 * 1000);
  const jobs = await prisma.videoJob.findMany({
    where: { state: "DONE", updatedAt: { lt: cutoff } },
    select: { id: true },
  });

  let removedFiles = 0;
  for (const job of jobs) {
    const res = await cleanupJobRenderArtifacts(job.id, { keepVoice: false });
    removedFiles += res.removedFiles;
  }
  log.info({ jobsSwept: jobs.length, removedFiles, olderThanDays: maxAgeDays }, "old-render retention sweep");
  return { jobsSwept: jobs.length, removedFiles };
}

/**
 * Keeps the shared stock-clip cache under `maxBytes` by evicting the
 * longest-since-accessed files first (atime with mtime fallback).
 */
export async function pruneStockCache(maxBytes = STOCK_CACHE_MAX_BYTES): Promise<{ removed: number; bytesFreed: number }> {
  const dir = stockCacheDir();
  const entries = await readdir(dir).catch(() => [] as string[]);
  if (entries.length === 0) return { removed: 0, bytesFreed: 0 };

  const files: Array<{ file: string; size: number; lastUse: number }> = [];
  let total = 0;
  for (const name of entries) {
    const full = path.join(dir, name);
    const st = await stat(full).catch(() => null);
    if (!st?.isFile()) continue;
    const lastUse = Math.max(st.atimeMs || 0, st.mtimeMs || 0);
    files.push({ file: full, size: st.size, lastUse });
    total += st.size;
  }
  if (total <= maxBytes) return { removed: 0, bytesFreed: 0 };

  files.sort((a, b) => a.lastUse - b.lastUse); // oldest use first (evicted first)
  let removed = 0;
  let freed = 0;
  for (const f of files) {
    if (total <= maxBytes) break;
    await rm(f.file, { force: true }).catch(() => undefined);
    total -= f.size;
    freed += f.size;
    removed++;
  }
  log.info({ removed, bytesFreed: freed, totalBytes: total }, "stock clip cache pruned");
  return { removed, bytesFreed: freed };
}
