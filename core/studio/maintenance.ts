import { readdir, stat, rm, statfs } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { prisma } from "../db.js";
import { env } from "../env.js";
import { childLogger } from "../logger/index.js";

/**
 * Tahap F lapisan Studio: retensi artefak + pembersihan AMAN.
 * Prinsip (aturan #7): TIDAK ADA penghapusan tanpa pratinjau —
 * `dryRunCleanup` hanya menghitung kandidat, `executeCleanup` baru
 * menghapus sesuai rencana yang diberikan. File final.mp4 job DONE yang
 * dihapus hanya artefaknya; data DB tetap (finalVideoPath -> null).
 */

const log = childLogger("studio-maintenance");

export interface DiskStats {
  path: string;
  totalGb: number;
  freeGb: number;
  alert: boolean;
}

export async function diskStats(target?: string): Promise<DiskStats> {
  const p = target ?? env.storageRoot;
  let total = 0;
  let free = 0;
  try {
    const fs = await statfs(p);
    total = Number(fs.blocks) * Number(fs.bsize);
    free = Number(fs.bavail) * Number(fs.bsize);
  } catch {
    total = 0;
    free = 0;
  }
  const totalGb = Math.round((total / 1024 ** 3) * 10) / 10;
  const freeGb = Math.round((free / 1024 ** 3) * 10) / 10;
  return { path: p, totalGb, freeGb, alert: free > 0 && freeGb < env.studioDiskAlertFreeGb };
}

function rendersRoot(): string {
  // Path absolut (relatif terhadap cwd) supaya guard eksekusi selalu
  // membandingkan bentuk path yang sama dengan kandidat — root relatif
  // (default "./storage") membuat semua kandidat terlewati saat eksekusi.
  return path.resolve(env.storageRoot, "renders");
}

export interface CleanupCandidate {
  videoJobId: string | null;
  title: string | null;
  reason: string;
  path: string;
  bytes: number;
}

export interface CleanupPlan {
  candidates: CleanupCandidate[];
  totalBytes: number;
  olderThanDays: number;
  maxStorageGb: number;
  storageUsedBytes: number;
  /** Hash isi rencana — eksekusi harus mengirim balik nilai yang sama. */
  signature: string;
  dryRun: true;
}

/**
 * Signature (sha256) dari ISI rencana pembersihan: parameter + daftar
 * kandidat. Client wajib mengirim balik signature dari dry-run terakhir;
 * server menolak eksekusi (409) bila rencana sudah berubah di antara
 * pratinjau dan klik — mencegah penghapusan yang berbeda dari yang
 * disetujui pengguna.
 */
export function planSignature(plan: Omit<CleanupPlan, "signature">): string {
  const payload = {
    olderThanDays: plan.olderThanDays,
    maxStorageGb: plan.maxStorageGb,
    totalBytes: plan.totalBytes,
    storageUsedBytes: plan.storageUsedBytes,
    candidates: plan.candidates.map((c) => ({
      videoJobId: c.videoJobId,
      reason: c.reason,
      path: c.path,
      bytes: c.bytes,
    })),
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 32);
}

async function dirSizeRecursive(dir: string): Promise<number> {
  let total = 0;
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) total += await dirSizeRecursive(p);
    else {
      const st = await stat(p).catch(() => null);
      if (st?.isFile()) total += st.size;
    }
  }
  return total;
}

/**
 * Hitung kandidat pembersihan (TANPA menghapus):
 *  a) final.mp4 job DONE lebih tua dari `olderThanDays`;
 *  b) folder renders yatim (tidak ada job-nya di DB);
 *  c) bila total storage renders melebihi `maxStorageGb`, final.mp4 job DONE
 *     TERLAMA ditambah sampai di bawah batas.
 */
export async function dryRunCleanup(opts: { olderThanDays?: number; maxStorageGb?: number } = {}): Promise<CleanupPlan> {
  const olderThanDays = Math.max(0, opts.olderThanDays ?? env.studioRetentionDays);
  const maxStorageGb = Math.max(0, opts.maxStorageGb ?? env.studioMaxStorageGb);
  const root = rendersRoot();
  const cutoff = Date.now() - olderThanDays * 24 * 60 * 60 * 1000;
  const candidates: CleanupCandidate[] = [];
  const seenDirs = new Set<string>();

  const jobs = await prisma.videoJob.findMany({
    where: { state: "DONE", finalVideoPath: { not: null } },
    select: { id: true, title: true, finalVideoPath: true, updatedAt: true },
  });

  const fsStat = async (p: string) => stat(p).then((s) => (s.isFile() ? s : null)).catch(() => null);

  for (const job of jobs) {
    const p = job.finalVideoPath
      ? path.isAbsolute(job.finalVideoPath)
        ? job.finalVideoPath
        : path.resolve(process.cwd(), job.finalVideoPath)
      : null;
    if (!p || path.basename(p) !== "final.mp4") continue;
    const st = await fsStat(p);
    if (!st) continue;
    seenDirs.add(path.dirname(p));
    if (job.updatedAt.getTime() < cutoff) {
      candidates.push({
        videoJobId: job.id,
        title: job.title,
        reason: `job selesai > ${olderThanDays} hari`,
        path: p,
        bytes: st.size,
      });
    }
  }

  // folder yatim: ada di renders/ tapi tidak punya baris job DONE berkas
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const dir = path.join(root, e.name);
    if (seenDirs.has(dir)) continue;
    const hasJob = await prisma.videoJob.findUnique({ where: { id: e.name }, select: { id: true } });
    if (hasJob) continue; // job masih ada (mungkin belum DONE) — jangan sentuh
    candidates.push({
      videoJobId: null,
      title: null,
      reason: "folder render yatim (job tidak ada)",
      path: dir,
      bytes: await dirSizeRecursive(dir),
    });
  }

  // batas ukuran storage: tambahkan final TERLAMA sampai di bawah batas
  const storageUsedBytes = await dirSizeRecursive(root);
  if (maxStorageGb > 0) {
    let projected = storageUsedBytes - candidates.reduce((a, c) => a + c.bytes, 0);
    const limit = maxStorageGb * 1024 ** 3;
    const ageSorted = [...jobs]
      .filter((j) => !candidates.some((c) => c.videoJobId === j.id))
      .sort((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime());
    for (const job of ageSorted) {
      if (projected <= limit) break;
      const p = job.finalVideoPath
        ? path.isAbsolute(job.finalVideoPath)
          ? job.finalVideoPath
          : path.resolve(process.cwd(), job.finalVideoPath)
        : null;
      if (!p) continue;
      const st = await fsStat(p);
      if (!st) continue;
      candidates.push({
        videoJobId: job.id,
        title: job.title,
        reason: `storage melebihi ${maxStorageGb} GB (paling lama)`,
        path: p,
        bytes: st.size,
      });
      projected -= st.size;
    }
  }

  const result: CleanupPlan = {
    candidates,
    totalBytes: candidates.reduce((a, c) => a + c.bytes, 0),
    olderThanDays,
    maxStorageGb,
    storageUsedBytes,
    signature: "",
    dryRun: true,
  };
  result.signature = planSignature(result);
  return result;
}

export interface CleanupResult {
  removedFiles: number;
  freedBytes: number;
  jobsUpdated: number;
  errors: string[];
}

/** Eksekusi rencana dari dryRunCleanup (hanya path kandidat yang divalidasi). */
export async function executeCleanup(plan: CleanupPlan): Promise<CleanupResult> {
  const result: CleanupResult = { removedFiles: 0, freedBytes: 0, jobsUpdated: 0, errors: [] };
  const root = rendersRoot();
  for (const c of plan.candidates) {
    const resolved = path.resolve(c.path);
    const insideRenders = resolved === root || resolved.startsWith(root + path.sep);
    if (!insideRenders) {
      result.errors.push(`dilewati (di luar renders root): ${c.path}`);
      continue;
    }
    try {
      await rm(resolved, { recursive: true, force: true });
      result.removedFiles++;
      result.freedBytes += c.bytes;
      if (c.videoJobId) {
        await prisma.videoJob.update({ where: { id: c.videoJobId }, data: { finalVideoPath: null } });
        result.jobsUpdated++;
      }
      log.info({ path: c.path, bytes: c.bytes, reason: c.reason }, "artefak dibersihkan");
    } catch (err) {
      result.errors.push(`gagal hapus ${c.path}: ${String(err)}`);
    }
  }
  return result;
}
