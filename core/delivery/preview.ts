import { execFile } from "node:child_process";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { prisma } from "../db.js";
import { parsePresetSnapshot } from "../studio/presets.js";
import { buildTimeline } from "../../video/timeline/index.js";
import { renderTimelineWithMotion } from "../../video/renderer/index.js";
import { computeStoryboardHash, rendersDir } from "./index.js";
import { staleScenes } from "../storyboard/freshness.js";
import { childLogger } from "../logger/index.js";

const execFileAsync = promisify(execFile);
const log = childLogger("preview");

export const PREVIEW_VIDEO = "preview.mp4";
export const PREVIEW_STAMP = "preview-stamp.json";

/** Lencana "PREVIEW" yang DIBAKAR ke video agar tidak terkirim sebagai deliverable. */
async function makeBadge(file: string): Promise<void> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="460" height="96">
    <rect width="460" height="96" rx="18" fill="#FF4A1C"/>
    <text x="230" y="40" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" font-size="34" fill="#ffffff">PREVIEW</text>
    <text x="230" y="76" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="24" fill="#ffffff">belum LOCKED · bukan hasil akhir</text>
  </svg>`;
  await sharp(Buffer.from(svg)).png().toFile(file);
}

/**
 * Preview resolusi penuh dari storyboard SAAT INI (belum tentu disetujui).
 * - Memakai cache scene yang sama dengan final (motionDir bersama) → final
 *   berikutnya hanya merender beat yang berubah.
 * - Tanpa LLM/TTS: VO dipakai ulang (sidecar hash).
 * - Output preview.mp4 + preview-stamp.json; TIDAK menyentuh final.mp4,
 *   thumbnail, render-manifest, finalVideoPath, atau delivery-stamp.
 */
export async function renderPreview(videoJobId: string): Promise<{ outputPath: string; storyboardHash: string }> {
  const job = await prisma.videoJob.findUnique({ where: { id: videoJobId }, select: { stylePresetJson: true } });
  const scenes = await prisma.scene.findMany({ where: { videoJobId }, orderBy: { sceneIndex: "asc" }, select: { sceneIndex: true, storyboardJson: true, voiceOver: true, scriptBeatHash: true } });
  const missing = scenes.filter((s) => !s.storyboardJson).map((s) => s.sceneIndex);
  if (!scenes.length || missing.length) throw new Error(`storyboard belum lengkap: scene ${missing.join(",")}`);
  // Fase 3: preview tidak boleh dirender dari storyboard yang teks beatnya basi.
  const stale = staleScenes(scenes.map((s) => ({ sceneIndex: s.sceneIndex, voiceOver: s.voiceOver, scriptBeatHash: s.scriptBeatHash })));
  if (stale.length) throw new Error(`storyboard basi (teks beat berubah): scene ${stale.join(",")} — bangun ulang sebelum preview`);
  const storyboardHash = computeStoryboardHash(scenes);

  const root = rendersDir(videoJobId);
  const work = path.join(root, "preview");
  await mkdir(work, { recursive: true });

  const timeline = await buildTimeline(videoJobId, parsePresetSnapshot(job?.stylePresetJson));
  const raw = path.join(work, "preview-raw.mp4");
  await renderTimelineWithMotion(timeline, raw, { motionDir: path.join(root, "motion") });

  const badge = path.join(work, "badge.png");
  await makeBadge(badge);
  const out = path.join(root, PREVIEW_VIDEO);
  // tulis ke nama sementara lalu rename atomik: pembaca tidak pernah melihat MP4 setengah jadi
  const part = path.join(root, "preview.part.mp4");
  await execFileAsync(
    "ffmpeg",
    ["-y", "-loglevel", "error", "-i", raw, "-i", badge, "-filter_complex", "[0:v][1:v]overlay=W-w-32:110[v]", "-map", "[v]", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-c:a", "copy", part],
    { timeout: 10 * 60_000 },
  );
  await rm(raw, { force: true });
  await rename(part, out);
  await writeFile(path.join(root, PREVIEW_STAMP), JSON.stringify({ storyboardHash, createdAt: new Date().toISOString() }, null, 2));
  log.info({ videoJobId, storyboardHash: storyboardHash.slice(0, 12) }, "preview selesai");
  return { outputPath: out, storyboardHash };
}
