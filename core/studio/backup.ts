import { mkdir, writeFile, readdir, stat, rm } from "node:fs/promises";
import path from "node:path";
import { prisma } from "../db.js";
import { env } from "../env.js";
import { childLogger } from "../logger/index.js";

/**
 * Tahap F lapisan Studio: backup database terjadwal ke folder pilihan
 * pengguna (default storage/backups). Format JSON tabel-per-tabel — cukup
 * untuk dataset lokal ini tanpa alat eksternal (pg_dump tidak tersedia di
 * image API). Retensi: simpan N backup terakhir.
 */

const log = childLogger("studio-backup");

export function backupDir(): string {
  // Bisa dipindah ke disk lain lewat STUDIO_BACKUP_DIR (di container,
  // folder host dipetakan lewat STUDIO_BACKUP_HOST_DIR di docker-compose).
  return env.studioBackupDir ? path.resolve(env.studioBackupDir) : path.join(env.storageRoot, "backups");
}

/** Nama file backup yang aman: backup-*.json di folder backups saja. */
export function isSafeBackupName(name: string): boolean {
  return /^backup-[A-Za-z0-9_.-]+\.json$/.test(name);
}

async function listTables(): Promise<string[]> {
  const rows = await prisma.$queryRaw<Array<{ table_name: string }>>`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name`;
  return rows.map((r) => r.table_name);
}

export interface BackupResult {
  file: string;
  bytes: number;
  tables: number;
  rows: number;
  durationMs: number;
}

export async function runBackup(): Promise<BackupResult> {
  const t0 = Date.now();
  const dir = backupDir();
  await mkdir(dir, { recursive: true });

  const tables = await listTables();
  const data: Record<string, unknown[]> = {};
  let rows = 0;
  for (const table of tables) {
    // nama tabel berasal dari information_schema (bukan input pengguna)
    const res = await prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT * FROM "${table}"`,
    );
    data[table] = res;
    rows += res.length;
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const file = path.join(dir, `backup-${stamp}.json`);
  const payload = {
    createdAt: new Date().toISOString(),
    tableCount: tables.length,
    rowCount: rows,
    data,
  };
  const buf = Buffer.from(JSON.stringify(payload));
  await writeFile(file, buf);
  const durationMs = Date.now() - t0;
  log.info({ file: path.basename(file), tables: tables.length, rows, bytes: buf.length }, "backup database selesai");
  return { file: path.basename(file), bytes: buf.length, tables: tables.length, rows, durationMs };
}

export interface BackupInfo {
  file: string;
  bytes: number;
  createdAt: string;
}

export async function listBackups(): Promise<BackupInfo[]> {
  const dir = backupDir();
  const entries = await readdir(dir).catch(() => [] as string[]);
  const out: BackupInfo[] = [];
  for (const name of entries.filter((n) => isSafeBackupName(n))) {
    const st = await stat(path.join(dir, name)).catch(() => null);
    if (!st?.isFile()) continue;
    out.push({ file: name, bytes: st.size, createdAt: st.mtime.toISOString() });
  }
  // Urut berdasarkan WAKTU FILE (mtime, format ISO seragam) — BUKAN nama:
  // nama file bisa campur format (ISO "2026-09-28T..." vs compact
  // "20260102-...") sehingga urutan leksikografis menyesatkan dan
  // pruneBackups(keep=N) bisa membuang backup yang justru terbaru.
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Hapus backup di luar N terbaru. `dryRun` hanya melaporkan. */
export async function pruneBackups(keep: number, dryRun = false): Promise<{ removed: string[] }> {
  const list = await listBackups();
  const removed = list.slice(Math.max(keep, 0)).map((b) => b.file);
  if (!dryRun) {
    for (const name of removed) {
      await rm(path.join(backupDir(), name), { force: true });
    }
    if (removed.length) log.info({ removed: removed.length, keep }, "backup lama dipangkas");
  }
  return { removed };
}

/** Hapus satu file backup (nama divalidasi; path traversal mustahil). */
export async function deleteBackup(name: string): Promise<void> {
  if (!isSafeBackupName(name)) throw new Error("nama file backup tidak valid");
  await rm(path.join(backupDir(), name), { force: true });
}
