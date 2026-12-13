import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { prisma } from "../db.js";
import { env } from "../env.js";
import { isBackupVoice, voiceProviderOfPath } from "../../video/voice-engine/provider-of.js";

/**
 * Fase 7 — delivery & snapshot.
 *
 * Render final hanya boleh berjalan dari snapshot LOCKED yang MASIH SEGAR:
 * hash storyboard seluruh scene saat ini harus sama dengan hash snapshot dan
 * semua scene berstatus LOCKED. Revisi (storyboard atau VO) membuat snapshot
 * lama basi -> wajib lock ulang.
 */

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

/** Rumus sama dengan POST /videos/:id/storyboard/video-lock (kompatibel dengan snapshot lama). */
export function computeStoryboardHash(scenes: Array<{ sceneIndex: number; storyboardJson: unknown }>): string {
  return sha256(JSON.stringify(scenes.map((s) => ({ sceneIndex: s.sceneIndex, storyboard: s.storyboardJson }))));
}

export type SnapshotCheck =
  | { ok: true; snapshot: { id: string; snapshotHash: string; storyboardHash: string; createdAt: Date } }
  | { ok: false; code: "NO_SNAPSHOT" | "SNAPSHOT_NOT_FOUND" | "SNAPSHOT_STALE" | "SCENES_NOT_LOCKED"; reason: string; blockingScenes?: number[] };

export async function checkSnapshotFresh(videoJobId: string, snapshotId?: string): Promise<SnapshotCheck> {
  const snapshot = snapshotId
    ? await prisma.videoLockSnapshot.findFirst({ where: { id: snapshotId, videoJobId } })
    : await prisma.videoLockSnapshot.findFirst({ where: { videoJobId }, orderBy: { createdAt: "desc" } });
  if (!snapshot) {
    return snapshotId
      ? { ok: false, code: "SNAPSHOT_NOT_FOUND", reason: "snapshot tidak ditemukan untuk job ini" }
      : { ok: false, code: "NO_SNAPSHOT", reason: "belum ada snapshot LOCKED; jalankan video-lock dulu" };
  }
  const scenes = await prisma.scene.findMany({ where: { videoJobId }, orderBy: { sceneIndex: "asc" }, select: { sceneIndex: true, storyboardJson: true, approvalStatus: true } });
  const notLocked = scenes.filter((s) => s.approvalStatus !== "LOCKED").map((s) => s.sceneIndex);
  if (notLocked.length) {
    return { ok: false, code: "SCENES_NOT_LOCKED", reason: "semua scene harus LOCKED sebelum render", blockingScenes: notLocked };
  }
  const current = computeStoryboardHash(scenes);
  if (current !== snapshot.storyboardHash) {
    return { ok: false, code: "SNAPSHOT_STALE", reason: "storyboard berubah setelah snapshot dibuat; lock ulang (video-lock)" };
  }
  return { ok: true, snapshot: { id: snapshot.id, snapshotHash: snapshot.snapshotHash, storyboardHash: snapshot.storyboardHash, createdAt: snapshot.createdAt } };
}

/* ───────────── lokasi artefak ───────────── */

export function rendersDir(videoJobId: string): string {
  return path.resolve(env.storageRoot, "renders", videoJobId);
}
export function moodboardPath(videoJobId: string): string {
  return path.resolve(env.storageRoot, "moodboards", `${videoJobId}.jpg`);
}
export const DELIVERY_STAMP = "delivery-stamp.json";

async function fileInfo(p: string): Promise<{ exists: boolean; bytes: number | null; modifiedAt: string | null }> {
  try {
    const st = await stat(p);
    return st.isFile() ? { exists: true, bytes: st.size, modifiedAt: st.mtime.toISOString() } : { exists: false, bytes: null, modifiedAt: null };
  } catch {
    return { exists: false, bytes: null, modifiedAt: null };
  }
}
async function readJson<T>(p: string): Promise<T | null> {
  try { return JSON.parse(await readFile(p, "utf8")) as T; } catch { return null; }
}

export type PreviewStamp = { storyboardHash: string; createdAt: string };
export type DeliveryStamp = { snapshotId: string; snapshotHash: string; storyboardHash: string; renderedAt: string };

/** Paket serah-terima untuk satu video: status approval, snapshot, artefak, manifest render. */
export async function buildDeliveryPackage(videoJobId: string) {
  const job = await prisma.videoJob.findUnique({
    where: { id: videoJobId },
    include: { scenes: { orderBy: { sceneIndex: "asc" } } },
  });
  if (!job) return null;

  const versions = await Promise.all(job.scenes.map((s) => prisma.storyboardVersion.findFirst({ where: { sceneId: s.id }, orderBy: { version: "desc" } })));
  const scenes = job.scenes.map((s, i) => ({
    sceneIndex: s.sceneIndex,
    approvalStatus: s.approvalStatus,
    approvedAt: s.approvedAt,
    storyboardVersion: versions[i]?.version ?? null,
    gateStatus: versions[i]?.gateStatus ?? null,
    alignmentSource: versions[i]?.alignmentSource ?? null,
    voiceOver: s.voiceOver,
    /** penyedia yang benar-benar menghasilkan suara beat ini; backupVoice = jatuh ke cadangan (mis. Piper saat Edge gagal) */
    voiceProvider: voiceProviderOfPath(s.voiceAssetPath),
    backupVoice: isBackupVoice(s.voiceAssetPath, env.voiceProvider),
    startSecond: s.startSecond,
    endSecond: s.endSecond,
  }));

  const latestSnapshot = await prisma.videoLockSnapshot.findFirst({ where: { videoJobId }, orderBy: { createdAt: "desc" } });
  const fresh = latestSnapshot ? await checkSnapshotFresh(videoJobId, latestSnapshot.id) : null;

  const dir = rendersDir(videoJobId);
  const [video, thumbnail, manifestFile, moodboard, previewFile, srtFile, vttFile] = await Promise.all([
    fileInfo(path.join(dir, "final.mp4")),
    fileInfo(path.join(dir, "thumbnail.jpg")),
    fileInfo(path.join(dir, "render-manifest.json")),
    fileInfo(moodboardPath(videoJobId)),
    fileInfo(path.join(dir, "preview.mp4")),
    fileInfo(path.join(dir, "captions.srt")),
    fileInfo(path.join(dir, "captions.vtt")),
  ]);
  const previewStamp = previewFile.exists ? await readJson<PreviewStamp>(path.join(dir, "preview-stamp.json")) : null;
  const currentHash = computeStoryboardHash(job.scenes);
  const manifest = manifestFile.exists ? await readJson<Record<string, any>>(path.join(dir, "render-manifest.json")) : null;
  const stamp = await readJson<DeliveryStamp>(path.join(dir, DELIVERY_STAMP));

  const base = `/videos/${videoJobId}`;
  const revisions = await prisma.storyboardEvent.findMany({
    where: { videoJobId, action: "REVISE_VOICE" },
    orderBy: { createdAt: "desc" },
    take: 10,
    select: { requestId: true, result: true, reason: true, createdAt: true, sceneId: true },
  });

  const allLocked = scenes.length > 0 && scenes.every((s) => s.approvalStatus === "LOCKED");
  // Video "sesuai snapshot" hanya bila stamp render = snapshot terbaru yang masih segar.
  const renderedFromCurrentSnapshot = Boolean(stamp && latestSnapshot && fresh?.ok && stamp.snapshotHash === latestSnapshot.snapshotHash);

  return {
    videoJobId,
    title: job.title,
    state: job.state,
    approval: {
      allLocked,
      scenes,
      lockSnapshot: latestSnapshot
        ? {
            id: latestSnapshot.id,
            snapshotHash: latestSnapshot.snapshotHash,
            storyboardHash: latestSnapshot.storyboardHash,
            createdAt: latestSnapshot.createdAt,
            fresh: Boolean(fresh?.ok),
            staleReason: fresh && !fresh.ok ? fresh.reason : null,
          }
        : null,
    },
    artifacts: {
      video: { ...video, url: video.exists ? `${base}/media` : null, downloadUrl: video.exists ? `${base}/media?dl=1` : null },
      thumbnail: { ...thumbnail, url: thumbnail.exists ? `${base}/thumbnail.jpg` : null },
      moodboard: { ...moodboard, url: moodboard.exists ? `${base}/storyboard/moodboard.jpg` : null },
      manifest: { ...manifestFile, url: manifestFile.exists ? `${base}/render-manifest.json` : null },
      captionsSrt: { ...srtFile, url: srtFile.exists ? `${base}/captions.srt` : null },
      captionsVtt: { ...vttFile, url: vttFile.exists ? `${base}/captions.vtt` : null },
      // Preview: bukan deliverable; `current` = dirender dari storyboard yang sama dengan sekarang.
      preview: { ...previewFile, url: previewFile.exists ? `${base}/preview.mp4` : null, current: Boolean(previewStamp && previewStamp.storyboardHash === currentHash), createdAt: previewStamp?.createdAt ?? null, note: "PREVIEW: belum LOCKED, bukan hasil akhir" },
    },
    render: manifest
      ? {
          generatedAt: manifest.generatedAt ?? null,
          rendererVersion: manifest.rendererVersion ?? null,
          motionCatalogVersion: manifest.motionCatalogVersion ?? null,
          fps: manifest.fps ?? null,
          timelineDurationSeconds: manifest.timelineDurationSeconds ?? null,
          finalDurationSeconds: manifest.finalDurationSeconds ?? null,
          durationDriftSeconds: manifest.durationDriftSeconds ?? null,
          scenes: manifest.scenes ?? [],
          motionAttribution: manifest.motionAttribution ?? [],
          audio: manifest.audio
            ? {
                music: manifest.audio.music ?? null,
                sfxCount: manifest.audio.sfx?.count ?? 0,
                // atribusi lisensi musik yang wajib dicantumkan saat publikasi
                attribution: manifest.audio.attribution ?? [],
                warnings: manifest.audio.warnings ?? [],
              }
            : null,
        }
      : null,
    renderedFromSnapshot: stamp ?? null,
    renderedFromCurrentSnapshot,
    needsRender: allLocked && !renderedFromCurrentSnapshot,
    revisions,
  };
}
