import { mkdir, readdir, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { env } from "../../core/env.js";
import { childLogger } from "../../core/logger/index.js";
import { recordCostEvent } from "../../core/cost/cost-engine.js";
import type { Timeline } from "../timeline/index.js";

const execFileAsync = promisify(execFile);
const log = childLogger("renderer");

export interface RenderResult {
  outputPath: string;
  method: "remotion" | "ffmpeg-fallback";
  durationSeconds: number;
}

/**
 * Render MP4 using FFmpeg, local media or searched assets, and spoken audio.
 * The original Remotion scaffold below is retained for later development.
 */
export async function renderVideo(timeline: Timeline): Promise<RenderResult> {
  const outDir = path.join(env.storageRoot, "renders", timeline.videoJobId);
  await mkdir(outDir, { recursive: true });
  const outputPath = path.join(outDir, "final.mp4");
  // FFmpeg handles both downloaded footage and the generated voice track.
  // The current Remotion scaffold does not mux scene audio or show video assets.
  const result = await renderWithFfmpegFallback(timeline, outputPath);
  await billRender(timeline, "ffmpeg-fallback");
  return result;
}

async function billRender(timeline: Timeline, method: string) {
  await recordCostEvent({
    videoJobId: timeline.videoJobId,
    type: "RENDER",
    provider: method,
    budgetPool: "economy",
    unitsUsed: timeline.totalDurationSeconds,
    costUsd: timeline.totalDurationSeconds * 0.002,
    metadata: { method },
  });
}

// ---------------------------------------------------------------------------
// Remotion render path
// ---------------------------------------------------------------------------
async function renderWithRemotion(timeline: Timeline, outputPath: string): Promise<RenderResult> {
  const remotionEntry = path.resolve(process.cwd(), "remotion/src/index.ts");
  const propsPath = path.join(path.dirname(outputPath), "remotion-props.json");
  await writeFile(propsPath, JSON.stringify(timeline, null, 2));

  // `npx remotion render` bundles + renders + exports MP4 in one step.
  // Throws if Chromium can't be located/installed, which triggers the
  // FFmpeg fallback above.
  await execFileAsync(
    "npx",
    [
      "remotion",
      "render",
      remotionEntry,
      "VikeyVideo",
      outputPath,
      `--props=${propsPath}`,
      "--codec=h264",
    ],
    { cwd: process.cwd(), timeout: 5 * 60 * 1000 },
  );

  const stats = await stat(outputPath);
  if (stats.size === 0) throw new Error("Remotion produced an empty file");

  return { outputPath, method: "remotion", durationSeconds: timeline.totalDurationSeconds };
}

// ---------------------------------------------------------------------------
// FFmpeg-only fallback render path
// ---------------------------------------------------------------------------
async function renderWithFfmpegFallback(timeline: Timeline, outputPath: string): Promise<RenderResult> {
  const workDir = path.dirname(outputPath);
  const sceneFiles: string[] = [];
  const localMedia = await listLocalMedia(path.resolve(process.cwd(), "media"));

  for (const [index, clip] of timeline.clips.entries()) {
    const duration = Math.max(0.5, clip.endSecond - clip.startSecond);
    const sceneOut = path.join(workDir, `scene-${clip.sceneIndex}.mp4`);
    let media: { file: string; type: "image" | "video" } | undefined;
    if (localMedia.length > 0) {
      media = localMedia[index % localMedia.length];
    } else {
      try {
        media = await downloadAsset(clip, workDir);
      } catch (err) {
        log.warn({ sceneIndex: clip.sceneIndex, err: String(err) }, "asset unavailable, using background");
      }
    }
    try {
      await renderSceneWithFfmpeg(clip, media, duration, timeline.width, timeline.height, timeline.fps, sceneOut);
    } catch (err) {
      if (!media) throw err;
      log.warn({ sceneIndex: clip.sceneIndex, err: String(err) }, "media cannot be rendered, using background");
      await renderSceneWithFfmpeg(clip, undefined, duration, timeline.width, timeline.height, timeline.fps, sceneOut);
    }
    sceneFiles.push(sceneOut);
  }

  const concatListPath = path.join(workDir, "concat.txt");
  await writeFile(concatListPath, sceneFiles.map((f) => `file '${path.resolve(f)}'`).join("\n"));

  await execFileAsync("ffmpeg", [
    "-y", "-hide_banner", "-loglevel", "error",
    "-f", "concat",
    "-safe", "0",
    "-i", concatListPath,
    "-c", "copy",
    outputPath,
  ], { timeout: 10 * 60_000 });

  return { outputPath, method: "ffmpeg-fallback", durationSeconds: timeline.totalDurationSeconds };
}

/** Render a scene from media, or a visible fallback when an asset fails. */
async function renderSceneWithFfmpeg(
  clip: { textOverlay: string; voiceOverPath: string },
  media: { file: string; type: "image" | "video" } | undefined,
  duration: number,
  width: number,
  height: number,
  fps: number,
  outPath: string,
): Promise<void> {
  const safeText = clip.textOverlay.replace(/[:'\\\n\r;%]/g, " ").slice(0, 60) || " ";
  const fontSize = Math.min(64, Math.max(18, Math.floor(width / (safeText.length * 0.6 + 3))));
  const hasRealAudio = /\.(mp3|wav|m4a)$/i.test(clip.voiceOverPath);

  const args = [
    "-y", "-hide_banner", "-loglevel", "error",
  ];
  if (media?.type === "image") {
    args.push("-loop", "1", "-framerate", String(fps), "-i", media.file);
  } else if (media?.type === "video") {
    args.push("-stream_loop", "-1", "-i", media.file);
  } else {
    args.push("-f", "lavfi", "-i", `color=c=0x1a1a2e:s=${width}x${height}:r=${fps}`);
  }

  if (hasRealAudio) {
    args.push("-i", clip.voiceOverPath);
  } else {
    args.push("-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo");
  }

  args.push(
    "-map", "0:v:0", "-map", "1:a:0",
    "-vf", `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=${fps},drawtext=text='${safeText}':fontcolor=white:fontsize=${fontSize}:x=(w-text_w)/2:y=(h-text_h)/2:box=1:boxcolor=black@0.6:boxborderw=20`,
    "-af", `apad=whole_dur=${duration}`,
    "-t", String(duration), "-r", String(fps),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
    "-c:a", "aac", "-ar", "44100", "-ac", "2", "-pix_fmt", "yuv420p",
    outPath,
  );

  await execFileAsync("ffmpeg", args, { timeout: 10 * 60_000 });
}

async function listLocalMedia(directory: string): Promise<Array<{ file: string; type: "image" | "video" }>> {
  const names = await readdir(directory).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT") return [] as string[];
    throw err;
  });
  return names.sort().flatMap((name) => {
    const ext = path.extname(name).toLowerCase();
    const type = [".jpg", ".jpeg", ".png", ".webp"].includes(ext) ? "image"
      : [".mp4", ".mov", ".webm"].includes(ext) ? "video" : undefined;
    return type ? [{ file: path.join(directory, name), type }] : [];
  });
}

async function downloadAsset(
  clip: { sceneIndex: number; assetUrl: string; assetType: "image" | "video" },
  directory: string,
): Promise<{ file: string; type: "image" | "video" }> {
  if (!clip.assetUrl.startsWith("https://")) throw new Error("asset has no HTTPS URL");
  const response = await fetch(clip.assetUrl, { signal: AbortSignal.timeout(25000) });
  if (!response.ok) throw new Error(`asset HTTP ${response.status}`);
  const size = Number(response.headers.get("content-length") || 0);
  if (size > 80 * 1024 * 1024) throw new Error("asset exceeds 80 MB");
  const data = Buffer.from(await response.arrayBuffer());
  if (!data.length || data.length > 80 * 1024 * 1024) throw new Error("asset is empty or too large");
  const contentType = response.headers.get("content-type") || "";
  const type = contentType.startsWith("image/") ? "image" : contentType.startsWith("video/") ? "video" : clip.assetType;
  const extension = type === "video" ? ".mp4" : contentType.includes("png") ? ".png" : ".jpg";
  const file = path.join(directory, `asset-${clip.sceneIndex}${extension}`);
  await writeFile(file, data);
  return { file, type };
}
