import { mkdir, writeFile, stat, readdir, readFile } from "node:fs/promises";
import { renderCompositionToMp4 } from "./remotion-api.js";
import { incMetric, recordRenderSeconds } from "../../core/ops/metrics.js";
import { collectProvenance } from "../../core/ops/provenance.js";
import { loadAssetsForStoryboards } from "../../core/assets/screens.js";
import { boundariesForScene, planBoundaries, type Boundary, type SceneBoundaries } from "../../core/storyboard/transitions.js";
import { loadMotionCatalog } from "../../core/motion/preset-schema.js";
import { resolveAudioConfig } from "../../core/audio/config.js";
import { buildAudioBeds, publicAudioPlan, type AudioPlan } from "../../core/audio/beds.js";
import { buildCaptionPages, pagesToSrt, pagesToVtt, type CaptionPage, type SceneCaptions } from "../../core/storyboard/caption-pages.js";
import { canonicalize } from "../../core/storyboard/hash.js";
import { createHash } from "node:crypto";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { env } from "../../core/env.js";
import { childLogger } from "../../core/logger/index.js";
import { recordCostEvent } from "../../core/cost/cost-engine.js";
import { stockCacheDir, pruneStockCache } from "../retention.js";
import { buildSceneAss, paletteForJob } from "./ass.js";
import type { Timeline, TimelineClip, TimelineScene, TimelineShot } from "../timeline/index.js";
// Fase 3: skema motion satu sumber dengan Remotion (validasi + versi cache).
import { MOTION_SCHEMA_VERSION, parseMotionSpec } from "../../remotion/src/templates/schema.js";

const execFileAsync = promisify(execFile);
const log = childLogger("renderer");

export interface SceneRenderDetail {
  sceneIndex: number;
  mediaSource: "local" | "downloaded" | "neutral_fallback";
  mediaPath: string;
  fallbackReason?: string;
}

export interface RenderResult {
  outputPath: string;
  /* Fase 3: "motion-hybrid" = scene motion lewat Remotion per-scene, sisanya
     FFmpeg; concat + audio master tetap FFmpeg. */
  method: "remotion" | "ffmpeg-fallback" | "motion-hybrid";
  durationSeconds: number;
  renderSeconds?: number;
  scenes?: SceneRenderDetail[];
}

export interface ResolvedMedia {
  file?: string;
  type?: "image" | "video";
  source: "local" | "downloaded" | "neutral_fallback";
  path: string;
  fallbackReason?: string;
}

/**
 * Render MP4 using FFmpeg, local media or searched assets, and spoken audio.
 * PROMPT-v2 Fase 3: RENDERER memilih jalur — "ffmpeg" (default, perilaku
 * lama identik), "hybrid"/"motion" (scene motion lewat Remotion per-scene +
 * cache; b-roll tetap FFmpeg; concat + audio master tetap FFmpeg). Kegagalan
 * Remotion (browser tak ada, timeout) -> fallback otomatis ke kartu FFmpeg
 * per scene + log jelas; job tidak gagal.
 */
export async function renderVideo(timeline: Timeline): Promise<RenderResult> {
  const outDir = path.join(env.storageRoot, "renders", timeline.videoJobId);
  await mkdir(outDir, { recursive: true });
  const outputPath = path.join(outDir, "final.mp4");
  const t0 = Date.now();

  const hasMotionScenes =
    timeline.scenes?.some((s) => isStoryboardScene(s) || parseMotionSpec((s as { motion?: unknown }).motion)) ?? false;
  const useMotionPath =
    (env.renderer === "hybrid" || env.renderer === "motion") && hasMotionScenes;

  const result =
    useMotionPath
      ? await renderTimelineWithMotion(timeline, outputPath)
      : timeline.scenes && timeline.scenes.length > 0
        ? await renderTimelineWithFfmpeg(timeline, outputPath)
        : await renderWithFfmpegFallback(timeline, outputPath);
  await billRender(timeline, result.method);
  result.renderSeconds = Number(((Date.now() - t0) / 1000).toFixed(1));
  void recordRenderSeconds(result.renderSeconds);
  log.info(
    { videoJobId: timeline.videoJobId, renderSeconds: result.renderSeconds, method: result.method },
    "render finished (wall time)",
  );
  return result;
}

/**
 * FFmpeg runs locally on the worker CPU — it consumes no paid API, so it
 * must NOT eat the daily budget pools. The hypothetical external-render
 * estimate is kept for profitability analysis in metadata only.
 */
async function billRender(timeline: Timeline, method: string) {
  const estimatedUsd = Number((timeline.totalDurationSeconds * 0.002).toFixed(4));
  await recordCostEvent({
    videoJobId: timeline.videoJobId,
    type: "RENDER",
    provider: method,
    budgetPool: "economy",
    unitsUsed: timeline.totalDurationSeconds,
    costUsd: 0,
    metadata: { method, estimatedUsd, note: "local ffmpeg render - estimate only, not billed" },
  });
}

// ---------------------------------------------------------------------------
// Remotion render path
// ---------------------------------------------------------------------------
async function renderWithRemotion(timeline: Timeline, outputPath: string): Promise<RenderResult> {
  // Fase 2 (§2.2): entry scaffold kini index.tsx (JSX), bukan index.ts.
  const remotionEntry = path.resolve(process.cwd(), "remotion/src/index.tsx");
  const propsPath = path.join(path.dirname(outputPath), "remotion-props.json");
  await writeFile(propsPath, JSON.stringify(timeline, null, 2));

  // `npx remotion render` bundles + renders + exports MP4 in one step.
  // Throws if Chromium can't be located/installed, which triggers the
  // FFmpeg fallback above. Fase 2: browser/concurrency/timeout bisa
  // dikendalikan env REMOTION_* (default perilaku lama).
  const remotionArgs = [
    "remotion",
    "render",
    remotionEntry,
    "VikeyVideo",
    outputPath,
    `--props=${propsPath}`,
    "--codec=h264",
    `--concurrency=${env.remotionConcurrency}`,
    `--timeout=${env.remotionTimeoutS * 1000}`,
  ];
  if (env.remotionBrowserExecutable) {
    remotionArgs.push(`--browser-executable=${env.remotionBrowserExecutable}`);
  }
  await execFileAsync("npx", remotionArgs, { cwd: process.cwd(), timeout: 5 * 60 * 1000 });

  const stats = await stat(outputPath);
  if (stats.size === 0) throw new Error("Remotion produced an empty file");

  return { outputPath, method: "remotion", durationSeconds: timeline.totalDurationSeconds };
}

// ---------------------------------------------------------------------------
// Media resolution helpers
// ---------------------------------------------------------------------------
async function fileExists(p: string): Promise<boolean> {
  try {
    const s = await stat(p);
    return s.isFile();
  } catch {
    return false;
  }
}

function detectMediaType(filePath: string, fallbackType?: "image" | "video"): "image" | "video" {
  const ext = path.extname(filePath).toLowerCase();
  if ([".mp4", ".mov", ".webm", ".mkv"].includes(ext)) return "video";
  if ([".jpg", ".jpeg", ".png", ".webp", ".bmp"].includes(ext)) return "image";
  return fallbackType ?? "image";
}

function resolveLocalFilePath(rawPath: string): string {
  let cleaned = rawPath.trim();
  if (cleaned.startsWith("file://")) {
    cleaned = cleaned.replace(/^file:\/\/\/?/, "");
    if (process.platform === "win32" && /^[a-zA-Z]:/.test(cleaned)) {
      // Windows absolute path
    } else if (process.platform !== "win32") {
      cleaned = "/" + cleaned;
    }
  }
  return path.isAbsolute(cleaned) ? path.normalize(cleaned) : path.normalize(path.resolve(process.cwd(), cleaned));
}

/**
 * Resolves media for a single scene clip based on the priority:
 * 1. Explicit local asset assigned to the scene (assetLocalPath or local file assetUrl).
 * 2. Remote assetUrl from Asset Agent if valid, downloadable, and not mock.
 * 3. Fallback to neutral background if no valid asset or mock Picsum placeholder.
 */
export async function resolveMediaForClip(clip: TimelineClip, workDir: string): Promise<ResolvedMedia> {
  // 1. Explicit local asset assigned to this scene
  const localCandidates: string[] = [];
  if (clip.assetLocalPath && clip.assetLocalPath.trim() !== "") {
    localCandidates.push(clip.assetLocalPath.trim());
  }
  if (clip.assetUrl && clip.assetUrl.trim() !== "" && !/^https?:\/\//i.test(clip.assetUrl.trim())) {
    localCandidates.push(clip.assetUrl.trim());
  }

  for (const candidate of localCandidates) {
    const resolved = resolveLocalFilePath(candidate);
    if (await fileExists(resolved)) {
      const type = detectMediaType(resolved, clip.assetType);
      return {
        file: resolved,
        type,
        source: "local",
        path: resolved,
      };
    } else {
      log.warn(
        { sceneIndex: clip.sceneIndex, candidate, resolvedPath: resolved },
        "explicit local asset file not found on disk",
      );
    }
  }

  // 2. Remote asset URL
  const rawUrl = clip.assetUrl ? clip.assetUrl.trim() : "";
  const isRemote = /^https?:\/\//i.test(rawUrl);

  if (isRemote) {
    // 3. Aset provider "mock" dari Picsum jangan dianggap visual yang cocok dengan narasi
    const isMock = clip.assetProvider === "mock" || rawUrl.includes("picsum.photos");
    if (isMock) {
      const reason = "mock_picsum_placeholder";
      log.info(
        { sceneIndex: clip.sceneIndex, assetUrl: rawUrl, provider: clip.assetProvider, reason },
        "mock asset provider placeholder detected; using neutral background fallback",
      );
      return {
        source: "neutral_fallback",
        path: "color=0x1a1a2e",
        fallbackReason: reason,
      };
    }

    try {
      const downloaded = await downloadAsset(clip, workDir);
      return {
        file: downloaded.file,
        type: downloaded.type,
        source: "downloaded",
        path: downloaded.file,
      };
    } catch (err) {
      const reason = `download_failed: ${String(err)}`;
      log.warn(
        { sceneIndex: clip.sceneIndex, assetUrl: rawUrl, err: String(err), reason },
        "asset download failed; using neutral background fallback",
      );
      return {
        source: "neutral_fallback",
        path: "color=0x1a1a2e",
        fallbackReason: reason,
      };
    }
  }

  // If no usable asset was assigned or found
  const reason = localCandidates.length > 0 ? "explicit_local_not_found" : "no_asset";
  log.info(
    { sceneIndex: clip.sceneIndex, reason },
    "no suitable asset for scene; using neutral background fallback",
  );
  return {
    source: "neutral_fallback",
    path: "color=0x1a1a2e",
    fallbackReason: reason,
  };
}

// ---------------------------------------------------------------------------
// FFmpeg-only fallback render path
// ---------------------------------------------------------------------------
export async function renderWithFfmpegFallback(timeline: Timeline, outputPath: string): Promise<RenderResult> {
  const workDir = path.dirname(outputPath);
  await mkdir(workDir, { recursive: true });
  const sceneFiles: string[] = [];
  const sceneDetails: SceneRenderDetail[] = [];

  for (const clip of timeline.clips) {
    const duration = Math.max(0.5, clip.endSecond - clip.startSecond);
    const sceneOut = path.join(workDir, `scene-${clip.sceneIndex}.mp4`);

    const media = await resolveMediaForClip(clip, workDir);

    let actualSource: "local" | "downloaded" | "neutral_fallback" = media.source;
    let actualPath: string = media.file ?? "color=0x1a1a2e";
    let fallbackReason: string | undefined = media.fallbackReason;

    try {
      await renderSceneWithFfmpeg(
        clip,
        media.file ? { file: media.file, type: media.type! } : undefined,
        duration,
        timeline.width,
        timeline.height,
        timeline.fps,
        sceneOut,
      );
    } catch (err) {
      if (!media.file) throw err;
      log.warn(
        { sceneIndex: clip.sceneIndex, mediaFile: media.file, err: String(err) },
        "media cannot be rendered, switching to neutral background fallback",
      );
      actualSource = "neutral_fallback";
      actualPath = "color=0x1a1a2e";
      fallbackReason = `render_failed: ${String(err)}`;
      await renderSceneWithFfmpeg(clip, undefined, duration, timeline.width, timeline.height, timeline.fps, sceneOut);
    }

    log.info(
      {
        sceneIndex: clip.sceneIndex,
        mediaSource: actualSource,
        mediaPath: actualPath,
        fallbackReason,
      },
      "scene media used",
    );

    sceneDetails.push({
      sceneIndex: clip.sceneIndex,
      mediaSource: actualSource,
      mediaPath: actualPath,
      fallbackReason,
    });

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

  return {
    outputPath,
    method: "ffmpeg-fallback",
    durationSeconds: timeline.totalDurationSeconds,
    scenes: sceneDetails,
  };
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
  const hasRealAudio =
    /\.(mp3|wav|m4a)$/i.test(clip.voiceOverPath) &&
    (await stat(clip.voiceOverPath).then((s) => s.isFile()).catch(() => false));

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

  const fontParam =
    process.platform === "win32" && (await stat("C:/Windows/Fonts/arial.ttf").then(() => true).catch(() => false))
      ? ":fontfile='C\\:/Windows/Fonts/arial.ttf'"
      : "";

  args.push(
    "-map", "0:v:0", "-map", "1:a:0",
    "-vf", `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=${fps},drawtext=text='${safeText}':fontcolor=white:fontsize=${fontSize}${fontParam}:x=(w-text_w)/2:y=(h-text_h)/2:box=1:boxcolor=black@0.6:boxborderw=20`,
    "-af", `apad=whole_dur=${duration}`,
    "-t", String(duration), "-r", String(fps),
    "-threads", "4",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
    "-c:a", "aac", "-ar", "44100", "-ac", "2", "-pix_fmt", "yuv420p",
    outPath,
  );

  await execFileAsync("ffmpeg", args, { timeout: 10 * 60_000 });
}

async function downloadAsset(
  clip: { sceneIndex: number; assetUrl: string; assetType: "image" | "video" },
  directory: string,
): Promise<{ file: string; type: "image" | "video" }> {
  if (!/^https?:\/\//i.test(clip.assetUrl)) throw new Error("asset has no HTTP/HTTPS URL");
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

// ===========================================================================
// v2 render path: per-shot clips -> per-scene ASS burn -> concat -> grade,
// fades, karaoke-highlighted narration, optional local music, loudnorm.
// Design constraints: 9:16 1080x1920, CPU-only (threads 4 / veryfast / crf23),
// hard cuts (consistent rhythm via alternating 1.00/1.08 punch-in), no black
// frames, no paid services, no Remotion/Chromium.
// ===========================================================================

function escFilterPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/:/g, "\\:");
}

/** Shared stock-clip cache: one copy per unique source URL across all jobs. */
async function downloadShotToCache(url: string, type: "video" | "image"): Promise<string> {
  const dir = stockCacheDir();
  await mkdir(dir, { recursive: true });
  const key = createHash("sha1").update(url).digest("hex");
  const ext = type === "image" ? ".jpg" : ".mp4";
  const cached = path.join(dir, `${key}${ext}`);
  if (await stat(cached).then((s) => s.isFile()).catch(() => false)) {
    log.debug({ url, cached }, "stock clip cache hit");
    return cached;
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(25000) });
  if (!response.ok) throw new Error(`asset HTTP ${response.status}`);
  const size = Number(response.headers.get("content-length") || 0);
  if (size > 80 * 1024 * 1024) throw new Error("asset exceeds 80 MB");
  const data = Buffer.from(await response.arrayBuffer());
  if (!data.length || data.length > 80 * 1024 * 1024) throw new Error("asset is empty or too large");
  await writeFile(cached, data);
  void pruneStockCache().catch(() => undefined); // LRU cap, non-blocking
  return cached;
}

async function fileExistsFast(p: string): Promise<boolean> {
  return stat(p).then((s) => s.isFile()).catch(() => false);
}

/** Renders ONE broll shot: crop to 9:16, punch-in zoom, uniform grade, vignette. */
async function renderShotClip(
  shot: TimelineShot,
  media: { file: string; type: "video" | "image" },
  duration: number,
  width: number,
  height: number,
  fps: number,
  zoom: number,
  outPath: string,
): Promise<void> {
  const args = ["-y", "-hide_banner", "-loglevel", "error", "-threads", "4"];
  if (media.type === "image") {
    args.push("-loop", "1", "-framerate", String(fps), "-i", media.file);
  } else {
    args.push("-stream_loop", "-1", "-i", media.file);
  }
  const sw = Math.round(width * zoom);
  const sh = Math.round(height * zoom);
  const vf = [
    `scale=${sw}:${sh}:force_original_aspect_ratio=increase`,
    `crop=${width}:${height}`,
    "setsar=1",
    `fps=${fps}`,
    "eq=contrast=1.05:saturation=1.08",
    "vignette=PI/6",
    "format=yuv420p",
  ].join(",");
  args.push("-map", "0:v:0", "-an", "-vf", vf, "-t", String(duration), "-r", String(fps));
  args.push("-c:v", "libx264", "-preset", "veryfast", "-crf", "23", outPath);
  await execFileAsync("ffmpeg", args, { timeout: 10 * 60_000 });
}

/** Card background: heavy blur + darken so white outlined text stays readable. */
async function renderCardBackgroundFromClip(
  clipPath: string,
  duration: number,
  width: number,
  height: number,
  fps: number,
  outPath: string,
): Promise<void> {
  const args = [
    "-y", "-hide_banner", "-loglevel", "error", "-threads", "4",
    "-stream_loop", "-1", "-i", clipPath,
    "-vf",
    `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},` +
      `boxblur=10:2,eq=brightness=-0.2:saturation=0.85,vignette=PI/6,setsar=1,fps=${fps},format=yuv420p`,
    "-t", String(duration), "-an",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
    outPath,
  ];
  await execFileAsync("ffmpeg", args, { timeout: 10 * 60_000 });
}

/** Renders a card background: two-color dark gradient (or solid + vignette). */
async function renderCardBackground(
  duration: number,
  width: number,
  height: number,
  fps: number,
  palette: { bg0: string; bg1: string },
  outPath: string,
): Promise<void> {
  const base = ["-y", "-hide_banner", "-loglevel", "error", "-threads", "4"];
  try {
    // gradients source (ffmpeg >= 4.4; present in the worker image)
    const args = [
      ...base,
      "-f", "lavfi",
      "-i", `gradients=s=${width}x${height}:c0=${palette.bg0}:c1=${palette.bg1}:type=linear:speed=0.00001:rate=${fps}`,
      "-t", String(duration),
      "-vf", `vignette=PI/6,format=yuv420p,fps=${fps}`,
      "-an",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
      outPath,
    ];
    await execFileAsync("ffmpeg", args, { timeout: 5 * 60_000 });
  } catch {
    // Older builds without `gradients`: solid color + thin vignette.
    const args = [
      ...base,
      "-f", "lavfi",
      "-i", `color=c=${palette.bg0}:s=${width}x${height}:r=${fps}`,
      "-t", String(duration),
      "-vf", `vignette=PI/6,format=yuv420p`,
      "-an",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
      outPath,
    ];
    await execFileAsync("ffmpeg", args, { timeout: 5 * 60_000 });
  }
}

async function listMusicFiles(): Promise<string[]> {
  const dir = path.join(env.storageRoot, "music");
  const entries = await readdir(dir).catch(() => [] as string[]);
  return entries
    .filter((f) => /\.(mp3|wav)$/i.test(f))
    .map((f) => path.join(dir, f))
    .sort();
}

function pickMusic(jobId: string, files: string[]): string | null {
  if (files.length === 0) return null;
  let h = 0;
  for (let i = 0; i < jobId.length; i++) h = (Math.imul(31, h) + jobId.charCodeAt(i)) | 0;
  return files[Math.abs(h) % files.length];
}

/**
 * Tahap E (preset gaya): pilihan musik dari preset.
 * "none" -> tanpa musik; "auto"/tanpa pilihan -> perilaku lama (hash job);
 * nama file -> dipakai bila ada di storage/music, kalau tidak fallback auto.
 * Murni (diuji tanpa FFmpeg).
 */
export function resolveMusicFile(choice: string | undefined, files: string[], jobId: string): string | null {
  if (choice === "none") return null;
  if (choice && choice !== "auto") {
    const target = files.find((f) => path.basename(f).toLowerCase() === choice.toLowerCase());
    if (target) return target;
  }
  return pickMusic(jobId, files);
}

/** Gaya subtitle dari preset (diuji murni via buildSceneAss di ass.ts). */
export function subtitleStyleFor(timeline: Timeline): { fontSizeScale?: number; position?: "bottom" | "top" } {
  return timeline.renderConfig?.subtitle ?? {};
}

/* ===========================================================================
 * Fase 3 refactor (perilaku TIDAK berubah): pipeline per-scene FFmpeg dan
 * perakitan final diekstrak verbatim dari renderTimelineWithFfmpeg supaya
 * jalur hybrid/motion bisa memakai helper yang SAMA — perintah ffmpeg untuk
 * RENDERER=ffmpeg tetap identik byte-per-byte dengan sebelum refactor.
 * =========================================================================== */

interface FfmpegSceneState {
  globalShotIdx: number;
  gradientCardUsed: boolean;
  firstCardBgClip: string | null;
}

interface FfmpegSceneCtx {
  workDir: string;
  pal: { bg0: string; bg1: string; accent: string };
  subtitleStyle: { fontSizeScale?: number; position?: "bottom" | "top" };
  state: FfmpegSceneState;
}

/** Pre-scan lama: klip card-bg pertama yang bisa diunduh menjadi fallback
 * untuk kartu gradien tambahan (maks 1 gradien polos tetap jujur). */
async function preScanFirstCardBgClip(timeline: Timeline): Promise<string | null> {
  let firstCardBgClip: string | null = null;
  for (const scene of timeline.scenes) {
    for (const shot of scene.shots) {
      if (shot.isCardBg && shot.assetUrl && !firstCardBgClip) {
        try {
          firstCardBgClip = await downloadShotToCache(shot.assetUrl, shot.assetType);
        } catch {
          firstCardBgClip = null;
        }
      }
      if (firstCardBgClip) break;
    }
    if (firstCardBgClip) break;
  }
  return firstCardBgClip;
}

/** SATU scene lewat jalur FFmpeg v2 (shots -> concat -> ASS burn -> mux
 * narasi). Diambil verbatim dari loop renderTimelineWithFfmpeg. */
async function renderFfmpegSceneSegment(timeline: Timeline, scene: TimelineScene, ctx: FfmpegSceneCtx): Promise<string> {
  const { workDir, pal, subtitleStyle, state } = ctx;
  const sceneDurS = Number((scene.endSecond - scene.startSecond).toFixed(3));
  const assPath = path.join(workDir, `scene-${scene.sceneIndex}.ass`);
  await writeFile(assPath, buildSceneAss(scene, timeline.width, timeline.height, pal, subtitleStyle), "utf-8");

  const shotFiles: string[] = [];
  for (const shot of scene.shots) {
    const shotDurS = Math.max(0.5, Number((shot.endSecond - shot.startSecond).toFixed(3)));
    const shotOut = path.join(workDir, `shot-${scene.sceneIndex}-${shot.shotIndex}.mp4`);
    const zoom = state.globalShotIdx % 2 === 1 ? 1.08 : 1.0;
    let media: { file: string; type: "video" | "image" } | null = null;

    if (shot.assetLocalPath && (await fileExistsFast(shot.assetLocalPath))) {
      media = { file: shot.assetLocalPath, type: "video" };
    } else if (shot.assetUrl && /^https?:\/\//i.test(shot.assetUrl)) {
      try {
        media = { file: await downloadShotToCache(shot.assetUrl, shot.assetType), type: shot.assetType };
      } catch (err) {
        log.warn({ sceneIndex: scene.sceneIndex, shot: shot.shotIndex, err: String(err) }, "shot download failed; card background used");
      }
    }

    try {
      if (media && shot.isCardBg) {
        // Card over a blurred, darkened clip (spec T3c).
        await renderCardBackgroundFromClip(media.file, shotDurS, timeline.width, timeline.height, timeline.fps, shotOut);
      } else if (media) {
        await renderShotClip(shot, media, shotDurS, timeline.width, timeline.height, timeline.fps, zoom, shotOut);
      } else if (shot.isCardBg) {
        // No clip for this card: plain gradient, but at most ONE per video
        // — later ones reuse the first resolvable card clip if any.
        if (state.gradientCardUsed && state.firstCardBgClip) {
          await renderCardBackgroundFromClip(state.firstCardBgClip, shotDurS, timeline.width, timeline.height, timeline.fps, shotOut);
        } else {
          state.gradientCardUsed = true;
          await renderCardBackground(shotDurS, timeline.width, timeline.height, timeline.fps, pal, shotOut);
        }
      } else {
        await renderCardBackground(shotDurS, timeline.width, timeline.height, timeline.fps, pal, shotOut);
      }
    } catch (err) {
      log.warn({ sceneIndex: scene.sceneIndex, shot: shot.shotIndex, err: String(err) }, "shot render failed; solid background used");
      await renderCardBackground(shotDurS, timeline.width, timeline.height, timeline.fps, pal, shotOut);
    }

    shotFiles.push(shotOut);
    state.globalShotIdx++;
  }

  // Concatenate the scene's shots (hard cuts), then burn the scene ASS and
  // mux the narration at the exact scene offset.
  const sceneRaw = path.join(workDir, `scene-raw-${scene.sceneIndex}.mp4`);
  const shotList = path.join(workDir, `concat-shots-${scene.sceneIndex}.txt`);
  await writeFile(shotList, shotFiles.map((f) => `file '${path.resolve(f).replace(/\\/g, "/")}'`).join("\n"));
  await execFileAsync(
    "ffmpeg",
    ["-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", shotList, "-c", "copy", sceneRaw],
    { timeout: 10 * 60_000 },
  );

  const hasRealAudio = /\.(wav|mp3|m4a)$/i.test(scene.voiceOverPath) && (await fileExistsFast(scene.voiceOverPath));
  const sceneFinal = path.join(workDir, `scene-${scene.sceneIndex}.mp4`);
  const sceneArgs = [
    "-y", "-hide_banner", "-loglevel", "error", "-threads", "4",
    "-i", sceneRaw,
  ];
  if (hasRealAudio) {
    sceneArgs.push("-i", scene.voiceOverPath);
  } else {
    sceneArgs.push("-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo");
  }
  sceneArgs.push(
    "-map", "0:v:0", "-map", "1:a:0",
    "-vf", `ass='${escFilterPath(assPath)}'`,
    "-af", `apad=whole_dur=${sceneDurS}`,
    "-t", String(sceneDurS),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
    "-c:a", "aac", "-ar", "44100", "-ac", "2",
    "-pix_fmt", "yuv420p",
    sceneFinal,
  );
  await execFileAsync("ffmpeg", sceneArgs, { timeout: 10 * 60_000 });

  return sceneFinal;
}

/** Perakitan final: concat scene, fade global, music bed, loudnorm + guard
 * black frame. Diambil verbatim dari renderTimelineWithFfmpeg; mengembalikan
 * file musik yang dipakai (null bila tanpa musik) untuk log pemanggil.
 * `blackGuard=false` HANYA untuk jalur motion: tema `dark` template motion
 * memang nyaris hitam (#0E0F14) sehingga blackdetect memberi false positive —
 * guard itu adalah invarian jalur FFmpeg, bukan jalur motion. */
async function assembleFinalVideo(
  timeline: Timeline,
  sceneFinalFiles: string[],
  workDir: string,
  outputPath: string,
  opts: { blackGuard?: boolean; audioOut?: { plan: AudioPlan | null } } = {},
): Promise<string | null> {
  const concatListPath = path.join(workDir, "concat.txt");
  await writeFile(concatListPath, sceneFinalFiles.map((f) => `file '${path.resolve(f).replace(/\\/g, "/")}'`).join("\n"));

  const totalS = timeline.totalDurationSeconds;
  /* Tahap E: musik dari preset ("none"/file eksplisit), fallback perilaku lama. */
  const legacyMusic = resolveMusicFile(timeline.renderConfig?.music, await listMusicFiles(), timeline.videoJobId);
  /* Bed audio deterministik: musik (library, ducking dari token VO) + SFX dari gerak.
     Gagal membangun bed tidak menggagalkan render: VO tetap keluar. */
  let plan: AudioPlan | null = null;
  try {
    plan = await buildAudioBeds({
      videoJobId: timeline.videoJobId,
      totalDurationS: totalS,
      scenes: timeline.scenes.map((sc) => ({
        sceneIndex: sc.sceneIndex,
        offsetMs: Math.round(sc.startSecond * 1000),
        durationMs: Math.round((sc.endSecond - sc.startSecond) * 1000),
        words: (sc.wordTimings ?? []).map((w) => ({ startMs: w.startMs, endMs: w.endMs ?? w.startMs + 250 })),
        storyboard: sc.storyboard,
      })),
      config: resolveAudioConfig(timeline.renderConfig?.audio),
      catalog: loadMotionCatalog(),
      workDir: path.join(workDir, "audio"),
      legacyChoice: timeline.renderConfig?.music,
      legacyMusicFile: legacyMusic,
      boundaries: timelineBoundaries(timeline),
    });
    for (const w of plan.warnings) log.warn({ videoJobId: timeline.videoJobId }, `audio: ${w}`);
  } catch (err) {
    log.warn({ videoJobId: timeline.videoJobId, err: String(err).slice(0, 300) }, "bed audio gagal; render tanpa musik/SFX");
    plan = null;
  }
  if (opts.audioOut) opts.audioOut.plan = plan;
  const musicFile = plan?.music ? plan.music.file : null;
  if (!plan?.music) log.info({ videoJobId: timeline.videoJobId }, "tanpa music bed (library & storage/music kosong, atau dimatikan)");

  const finalArgs = ["-y", "-hide_banner", "-loglevel", "error", "-threads", "4", "-f", "concat", "-safe", "0", "-i", concatListPath];
  const fc: string[] = [];
  const fadeIn = 0.2;
  const fadeOut = 0.3;
  fc.push(`[0:v]fade=t=in:st=0:d=${fadeIn},fade=t=out:st=${Math.max(0, totalS - fadeOut).toFixed(3)}:d=${fadeOut},format=yuv420p[v]`);

  const mixInputs = ["[0:a]"];
  for (const bed of [plan?.musicWav, plan?.sfxWav]) {
    if (!bed) continue;
    finalArgs.push("-i", bed);
    mixInputs.push(`[${mixInputs.length}:a]`);
  }
  if (mixInputs.length > 1) {
    fc.push(`${mixInputs.join("")}amix=inputs=${mixInputs.length}:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[a]`);
  } else {
    fc.push(`[0:a]loudnorm=I=-14:TP=-1.5:LRA=11[a]`);
  }
  finalArgs.push("-filter_complex", fc.join(";"), "-map", "[v]", "-map", "[a]");
  finalArgs.push("-t", String(totalS), "-r", String(timeline.fps));
  finalArgs.push("-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-ar", "44100", "-ac", "2", outputPath);
  await execFileAsync("ffmpeg", finalArgs, { timeout: 15 * 60_000 });

  // ---- Black-frame guard: fade windows are excluded, everything else fails.
  if (opts.blackGuard !== false) {
    const bd = await execFileAsync(
      "ffmpeg",
      ["-hide_banner", "-i", outputPath, "-vf", "blackdetect=d=0.08:pic_th=0.90:pix_th=0.10", "-an", "-f", "null", "-"],
      { timeout: 5 * 60_000, maxBuffer: 8 * 1024 * 1024 },
    ).catch((e) => e);
    const bdOut = String((bd as { stderr?: string }).stderr ?? "");
    const blacks = [...bdOut.matchAll(/black_start:([\d.]+)\s+black_end:([\d.]+)/g)]
      .map((m) => ({ start: parseFloat(m[1]), end: parseFloat(m[2]) }))
      .filter((b) => b.start > fadeIn + 0.15 && b.end < totalS - fadeOut - 0.2);
    if (blacks.length > 0) {
      throw new Error(`black frames detected outside fade windows: ${JSON.stringify(blacks)}`);
    }
  } else {
    log.info({ videoJobId: timeline.videoJobId }, "black-frame guard dilewati (jalur motion: tema dark = nyaris hitam, bukan frame kosong)");
  }

  await stat(outputPath);
  return musicFile;
}

/**
 * v2 renderer. Rhythm: hard cuts between shots, alternating 1.00 / 1.08
 * punch-in for broll; cards get subtle ASS scale animations. Uniform color
 * grade + thin vignette on every broll clip. Audio: per-scene narration muxed
 * at exact scene offsets, optional ducked music bed, loudnorm -14 LUFS,
 * global fade-in 0.2s / fade-out 0.3s. Verified black-frame-free.
 * (Fase 3: pipeline per-scene + perakitan final kini memakai helper bersama
 * dengan jalur hybrid/motion — perintah ffmpeg tidak berubah.)
 */
export async function renderTimelineWithFfmpeg(timeline: Timeline, outputPath: string): Promise<RenderResult> {
  const workDir = path.dirname(outputPath);
  await mkdir(workDir, { recursive: true });
  /* Tahap E: palet dari preset bila ada, selain itu tetap otomatis per job. */
  const pal = timeline.renderConfig?.palette ?? paletteForJob(timeline.videoJobId);
  const subtitleStyle = timeline.renderConfig?.subtitle ?? {};
  const sceneDetails: SceneRenderDetail[] = [];
  const sceneFinalFiles: string[] = [];
  const state: FfmpegSceneState = { globalShotIdx: 0, gradientCardUsed: false, firstCardBgClip: null };

  state.firstCardBgClip = await preScanFirstCardBgClip(timeline);

  for (const scene of timeline.scenes) {
    const sceneFinal = await renderFfmpegSceneSegment(timeline, scene, { workDir, pal, subtitleStyle, state });
    sceneDetails.push({
      sceneIndex: scene.sceneIndex,
      mediaSource: scene.sceneType === "broll" ? "downloaded" : "neutral_fallback",
      mediaPath: scene.sceneType === "broll" ? scene.shots.map((s) => s.assetUrl || "(bg)").join(" | ") : `card:${scene.sceneType}`,
    });
    sceneFinalFiles.push(sceneFinal);
  }

  const musicFile = await assembleFinalVideo(timeline, sceneFinalFiles, workDir, outputPath);

  const stats = await stat(outputPath);
  log.info(
    { videoJobId: timeline.videoJobId, sizeBytes: stats.size, scenes: sceneDetails.length, shots: state.globalShotIdx, music: musicFile ? path.basename(musicFile) : null },
    "v2 render complete",
  );

  return {
    outputPath,
    method: "ffmpeg-fallback",
    durationSeconds: timeline.totalDurationSeconds,
    scenes: sceneDetails,
  };
}

/* ===========================================================================
 * PROMPT-v2 Fase 3 — jalur hybrid/motion: scene motion dirender Remotion
 * PER SCENE (segmen video-only, durasi = durasi scene ±1 frame), di-cache
 * berdasarkan hash(props + versi skema + fps/resolusi/skala), lalu audio
 * narasi di-mux FFmpeg di offset scene; scene non-motion tetap FFmpeg;
 * sambung + musik + loudnorm lewat helper yang sama dengan jalur lama.
 * Kegagalan Remotion -> fallback kartu FFmpeg untuk scene itu (job jalan).
 * =========================================================================== */

/**
 * Thumbnail JPG (thumbnail.jpg di samping final.mp4): frame saat elemen scene
 * pertama sudah masuk penuh (± 1,2 dtk, dibatasi durasi scene). Gagal tidak
 * menggagalkan render.
 */
async function writeThumbnail(timeline: Timeline, outputPath: string): Promise<void> {
  try {
    const first = timeline.scenes[0];
    const dur = first ? first.endSecond - first.startSecond : 2;
    const at = Math.max(0.3, Math.min(1.2, dur * 0.6));
    await execFileAsync("ffmpeg", ["-y", "-loglevel", "error", "-ss", at.toFixed(2), "-i", outputPath, "-frames:v", "1", "-vf", "scale=540:-2", "-q:v", "3", path.join(path.dirname(outputPath), "thumbnail.jpg")], { timeout: 60_000 });
  } catch (err) {
    log.warn({ err: String(err) }, "thumbnail gagal (render tetap berhasil)");
  }
}

/**
 * Ekspor caption (captions.srt / captions.vtt) dari halaman caption yang SAMA
 * dengan yang tampil di video (resolved.pages), atau — untuk caption bar —
 * dari token VO dengan pemecahan standar. Gagal tidak menggagalkan render.
 */
async function writeCaptionExports(timeline: Timeline, outputPath: string): Promise<void> {
  try {
    const scenes: SceneCaptions[] = [];
    for (const sc of timeline.scenes) {
      const sb = sc.storyboard as { beat?: { voiceAssetId?: string }; voiceAssetId?: string; elements?: Array<Record<string, any>> } | undefined;
      const words = sc.wordTimings ?? [];
      if (!words.length) continue;
      const cap = sb?.elements?.find((e) => e.type === "caption");
      let pages = cap?.variant === "pages" ? (cap.resolved?.pages as CaptionPage[] | undefined) : undefined;
      if (!pages?.length) {
        const prefix = sb?.voiceAssetId ?? `vo${sc.sceneIndex}`;
        pages = buildCaptionPages(words.map((w, i) => ({ tokenId: `${prefix}:t${i}`, text: w.word ?? "", startMs: w.startMs, endMs: w.endMs ?? w.startMs + 250 })), { maxWords: 4, maxLines: 2 });
      }
      scenes.push({ offsetMs: Math.round(sc.startSecond * 1000), endMs: Math.round((sc.endSecond - sc.startSecond) * 1000), pages });
    }
    if (!scenes.length) return;
    const dir = path.dirname(outputPath);
    await writeFile(path.join(dir, "captions.srt"), pagesToSrt(scenes));
    await writeFile(path.join(dir, "captions.vtt"), pagesToVtt(scenes));
  } catch (err) {
    log.warn({ err: String(err).slice(0, 200) }, "ekspor caption gagal (render tetap berhasil)");
  }
}

/** Versi komposisi/renderer storyboard — naikkan bila tampilan atau motion berubah. */
export const STORYBOARD_RENDERER_VERSION = "storyboard-scene@3";

/**
 * Fase 6: manifest render (render-manifest.json) di samping final.mp4 —
 * hash storyboard per scene, kunci cache, versi renderer, dan cek durasi MP4
 * terhadap timeline (selisih > 0,25 dtk dicatat sebagai peringatan).
 */
async function writeRenderManifest(timeline: Timeline, outputPath: string, details: SceneRenderDetail[], audio: AudioPlan | null = null): Promise<void> {
  try {
    const accent = timeline.renderConfig?.palette?.accent ?? null;
    const scale = env.renderMotionDraft ? env.remotionDraftScale : 1;
    let finalDurationSeconds: number | null = null;
    try {
      const probe = await execFileAsync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", outputPath]);
      finalDurationSeconds = Number(String(probe.stdout).trim());
    } catch { /* ffprobe tidak tersedia: manifest tanpa durasi */ }
    const scenes = timeline.scenes.map((scene) => {
      const sb = isStoryboardScene(scene);
      return {
        sceneIndex: scene.sceneIndex,
        kind: sb ? "storyboard" : scene.motion ? "motion-template" : "ffmpeg",
        startSecond: scene.startSecond,
        endSecond: scene.endSecond,
        cacheKey: sb ? storyboardCacheKey(scene, accent, scale, boundariesForScene(timelineBoundaries(timeline), timeline.scenes.indexOf(scene)), {}, timeline.renderConfig?.theme) : scene.motion ? motionCacheKey(scene, accent, scale) : null,
        storyboardHash: sb ? createHash("sha256").update(canonicalize(roundNumbers(scene.storyboard))).digest("hex") : null,
      };
    });
    // Atribusi: preset gerak yang dipakai + sumber konsep/lisensinya (katalog).
    let motionAttribution: Array<{ id: string; version: string; conceptSource: string | null; licenseNote: string; scenes: number[] }> = [];
    let motionCatalogVersion: string | null = null;
    try {
      const catalog = loadMotionCatalog();
      motionCatalogVersion = catalog.catalogVersion;
      const used = new Map<string, Set<number>>();
      for (const sc of timeline.scenes) {
        const sb = sc.storyboard as { elements?: Array<{ enter?: { preset?: string }; actions?: Array<{ preset?: string }> }> } | undefined;
        for (const el of sb?.elements ?? []) {
          for (const id of [el.enter?.preset, ...(el.actions ?? []).map((a) => a.preset)]) {
            if (!id) continue;
            if (!used.has(id)) used.set(id, new Set());
            used.get(id)!.add(sc.sceneIndex);
          }
        }
      }
      motionAttribution = [...used.entries()].map(([id, scenes]) => {
        const p = catalog.presets.find((x) => x.id === id);
        return { id, version: p?.version ?? "unknown", conceptSource: p?.conceptSource ?? null, licenseNote: p?.licenseNote ?? "tidak ada di katalog", scenes: [...scenes].sort((a, b) => a - b) };
      }).sort((a, b) => a.id.localeCompare(b.id));
    } catch { /* katalog tak terbaca: manifest tetap ditulis tanpa atribusi */ }
    let provenance: Awaited<ReturnType<typeof collectProvenance>> | null = null;
    try { provenance = await collectProvenance(timeline.videoJobId); } catch { /* DB tak tersedia: manifest tetap ditulis */ }
    let licenses: unknown = null;
    try { licenses = JSON.parse(await readFile(path.resolve(process.cwd(), "config", "licenses.json"), "utf8")); } catch { /* opsional */ }
    const manifest = {
      videoJobId: timeline.videoJobId,
      provenance,
      licenses,
      motionCatalogVersion,
      motionAttribution,
      generatedAt: new Date().toISOString(),
      rendererVersion: STORYBOARD_RENDERER_VERSION,
      motionSchemaVersion: MOTION_SCHEMA_VERSION,
      fps: timeline.fps,
      canvas: { width: 1080, height: 1920 },
      draftScale: scale,
      timelineDurationSeconds: timeline.totalDurationSeconds,
      finalDurationSeconds,
      durationDriftSeconds: finalDurationSeconds == null ? null : Number((finalDurationSeconds - timeline.totalDurationSeconds).toFixed(3)),
      scenes,
      sceneDetails: details,
      audio: audio ? publicAudioPlan(audio) : null,
    };
    const manifestName = path.basename(outputPath) === "final.mp4" ? "render-manifest.json" : "preview-manifest.json";
    await writeFile(path.join(path.dirname(outputPath), manifestName), JSON.stringify(manifest, null, 2));
    if (manifest.durationDriftSeconds != null && Math.abs(manifest.durationDriftSeconds) > 0.25) {
      log.warn({ videoJobId: timeline.videoJobId, drift: manifest.durationDriftSeconds }, "durasi MP4 menyimpang dari timeline");
    }
  } catch (err) {
    log.warn({ err: String(err) }, "gagal menulis render-manifest.json (render tetap berhasil)");
  }
}

/** Scene dengan storyboard v2 yang sudah di-resolve punya visual utama dari storyboard. */
export function isStoryboardScene(scene: TimelineScene): boolean {
  const sb = scene.storyboard as { version?: unknown; elements?: unknown } | undefined;
  return Boolean(sb && String(sb.version) === "2.0" && Array.isArray(sb.elements) && sb.elements.length > 0);
}

/** Bulatkan angka (3 desimal) agar noise float (201.6 vs 201.60000000000002) tidak mengubah cache key. */
function roundNumbers(v: unknown): unknown {
  if (typeof v === "number") return Number.isInteger(v) ? v : Math.round(v * 1000) / 1000;
  if (Array.isArray(v)) return v.map(roundNumbers);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, roundNumbers(x)]));
  return v;
}

function hasScreenCallouts(storyboard: unknown): boolean {
  const els = (storyboard as { elements?: Array<{ type?: string; callouts?: unknown[] }> } | undefined)?.elements ?? [];
  return els.some((e) => e.type === "screen" && Array.isArray(e.callouts) && e.callouts.length > 0);
}

/** Cache key scene storyboard: snapshot + timing + versi renderer/komposisi (Fase 6). */
export function storyboardCacheKey(scene: TimelineScene, brandAccent: string | null, scale: number, boundaries: SceneBoundaries = {}, assetShas: Record<string, string> = {}, themeId?: string): string {
  // canonicalize: urutan key JSONB dari Postgres berbeda dari objek di memori; tanpa ini cache selalu miss.
  const payload = canonicalize({
    v: STORYBOARD_RENDERER_VERSION,
    storyboard: roundNumbers(scene.storyboard),
    words: (scene.wordTimings ?? []).map((w) => [w.startMs, w.endMs]),
    dur: Number((scene.endSecond - scene.startSecond).toFixed(3)),
    accent: brandAccent, width: 1080, height: 1920, fps: 30, scale,
    // transisi batas masuk ke key KEDUA klip bertetangga; tanpa transisi = key lama (cache lama tetap sah)
    ...(boundaries.boundaryIn || boundaries.boundaryOut ? { boundaries } : {}),
    // isi aset (sha256) menentukan piksel klip; ganti gambar = render ulang klip itu saja
    ...(Object.keys(assetShas).length ? { assetShas } : {}),
    // kursor+klik hanya mengubah scene yang punya aset layar ber-callout; key lain tidak ikut berubah
    ...(hasScreenCallouts(scene.storyboard) ? { cursor: 2 } : {}),
    // tema warna hanya masuk key bila bukan bawaan; key lama tetap sah
    ...(themeId && themeId !== "krem-oranye" ? { theme: themeId } : {}),
  });
  return createHash("sha1").update(payload).digest("hex");
}

const boundaryCache = new WeakMap<Timeline, Boundary[]>();
/** Rencana batas antar beat untuk timeline ini (deterministik, di-memo per objek timeline). */
export function timelineBoundaries(timeline: Timeline): Boundary[] {
  let b = boundaryCache.get(timeline);
  if (!b) {
    b = planBoundaries(
      timeline.scenes.map((s) => (isStoryboardScene(s) ? (s.storyboard as { elements?: Array<{ type?: string; role?: string }> }) : undefined)),
      timeline.scenes.map((s) => Math.round((s.endSecond - s.startSecond) * 1000)),
    );
    boundaryCache.set(timeline, b);
  }
  return b;
}

/** Cache key scene motion: props + versi skema + dimensi/fps/skala (§2.3). */
export function motionCacheKey(scene: TimelineScene, brandAccent: string | null, scale: number): string {
  const payload = JSON.stringify({
    v: MOTION_SCHEMA_VERSION,
    spec: scene.motion,
    accent: brandAccent,
    width: 1080,
    height: 1920,
    fps: 30,
    scale,
  });
  return createHash("sha1").update(payload).digest("hex");
}

/** Path CLI Remotion (JS bin di remotion/node_modules) — dijalankan lewat
 * `node` langsung: execFile ke npx.cmd di Windows melempar EINVAL (kebijakan
 * shell .cmd Node >= 20) dan shell:true rawan escaping argumen. */
async function remotionCliCommand(): Promise<string> {
  const cli = path.resolve(process.cwd(), "remotion", "node_modules", "@remotion", "cli", "remotion-cli.js");
  if (await fileExistsFast(cli)) return cli;
  throw new Error("remotion CLI tidak ditemukan (npm install di remotion/)");
}

/** Render SATU scene motion: segmen Remotion (cache) + mux audio narasi.
 * Melempar Error bila Remotion gagal -> pemanggil melakukan fallback FFmpeg. */
async function renderMotionSceneSegment(timeline: Timeline, scene: TimelineScene, workDir: string, motionDirOverride?: string): Promise<string> {
  // Storyboard v2 = sumber visual UTAMA scene (bukan overlay): dirender oleh
  // composition StoryboardScene, tanpa template motion lama/footage.
  const sbScene = isStoryboardScene(scene);
  const spec = sbScene ? null : parseMotionSpec(scene.motion);
  if (!sbScene && !spec) throw new Error(`scene ${scene.sceneIndex} motion spec tidak valid`);

  const brandAccent = timeline.renderConfig?.palette?.accent ?? null;
  const scale = env.renderMotionDraft ? env.remotionDraftScale : 1;
  const sceneDurS = Number((scene.endSecond - scene.startSecond).toFixed(3));
  const durationInFrames = Math.max(1, Math.round(sceneDurS * timeline.fps));

  const motionDir = motionDirOverride ?? path.join(workDir, "motion");
  await mkdir(motionDir, { recursive: true });
  const sceneOrder = timeline.scenes.findIndex((s) => s.sceneIndex === scene.sceneIndex);
  const boundaries: SceneBoundaries = sbScene ? boundariesForScene(timelineBoundaries(timeline), sceneOrder) : {};
  const assets = sbScene ? await loadAssetsForStoryboards([scene.storyboard]) : {};
  const assetShas = Object.fromEntries(Object.entries(assets).map(([id, a]) => [id, a.sha256]));
  const key = sbScene ? storyboardCacheKey(scene, brandAccent, scale, boundaries, assetShas, timeline.renderConfig?.theme) : motionCacheKey(scene, brandAccent, scale);
  const segVideo = path.join(motionDir, `${key}.mp4`);

  if (env.remotionCache && (await fileExistsFast(segVideo))) {
    log.info({ sceneIndex: scene.sceneIndex, key }, "motion segment cache HIT");
    void incMetric("render_cache_hit");
  } else {
    void incMetric("render_cache_miss");
    const cli = await remotionCliCommand();
    const propsPath = path.join(motionDir, `${key}.props.json`);
    await writeFile(
      propsPath,
      JSON.stringify(sbScene ? { storyboard: scene.storyboard, brandAccent, wordTimings: scene.wordTimings, durationInFrames, assets, themeId: timeline.renderConfig?.theme, ...boundaries } : { specJson: scene.motion, brandAccent, wordTimings: scene.wordTimings, durationInFrames, storyboard: scene.storyboard }, null, 2),
    );
    // CLI Remotion dijalankan dengan cwd=remotion/ -> path props & output
    // HARUS absolut (path relatif repo tidak resolve di dalam folder itu).
    const args = [
      cli, "render", "src/index.tsx", sbScene ? "StoryboardScene" : "MotionScene", path.resolve(segVideo),
      `--props=${path.resolve(propsPath)}`,
      "--codec=h264",
      `--concurrency=${env.remotionConcurrency}`,
      `--timeout=${env.remotionTimeoutS * 1000}`,
    ];
    if (scale < 1) args.push(`--scale=${scale}`);
    if (env.remotionBrowserExecutable) args.push(`--browser-executable=${env.remotionBrowserExecutable}`);
    const t0 = Date.now();
    let viaApi = false;
    if (sbScene) {
      try {
        // Bundle bersama (sekali per proses) -> scene berikutnya tanpa overhead bundling.
        await renderCompositionToMp4({
          compositionId: "StoryboardScene",
          inputProps: { storyboard: scene.storyboard, brandAccent, wordTimings: scene.wordTimings, durationInFrames, assets, themeId: timeline.renderConfig?.theme, ...boundaries },
          outputLocation: path.resolve(segVideo),
          scale,
        });
        viaApi = true;
      } catch (err) {
        log.warn({ sceneIndex: scene.sceneIndex, err: String(err) }, "render via bundle bersama gagal; fallback CLI");
      }
    }
    if (!viaApi) {
      await execFileAsync(process.execPath, args, {
        cwd: path.resolve(process.cwd(), "remotion"),
        timeout: env.remotionTimeoutS * 1000 + 60_000,
        maxBuffer: 32 * 1024 * 1024,
      });
    }
    const st = await stat(segVideo);
    if (st.size === 0) throw new Error("Remotion produced an empty segment");
    log.info(
      { sceneIndex: scene.sceneIndex, template: spec?.template ?? "storyboard", key, frames: durationInFrames, ms: Date.now() - t0, scale },
      "motion segment rendered",
    );
  }

  // Mux audio narasi pada offset scene (identik kontrak jalur FFmpeg).
  // PENTING: video segmen Remotion WAJIB di-re-encode (bukan -c:v copy).
  // Segmen Remotion keluar sebagai yuvj420p (full-range, timebase 1/90000)
  // sedangkan scene FFmpeg yuv420p (limited, timebase 1/15360); concat
  // demuxer + copy menghasilkan bitstream rusak — frame scene motion
  // ter-decode dengan PIKSEL scene sebelumnya (CTA + maskot tidak pernah
  // tampil di final.mp4, visual scene terakhir "nyangkut" sampai habis).
  const sceneFinal = path.join(workDir, `scene-${scene.sceneIndex}.mp4`);
  const hasRealAudio = /\.(wav|mp3|m4a)$/i.test(scene.voiceOverPath) && (await fileExistsFast(scene.voiceOverPath));
  const muxArgs = ["-y", "-hide_banner", "-loglevel", "error", "-threads", "4", "-i", segVideo];
  if (hasRealAudio) {
    muxArgs.push("-i", scene.voiceOverPath);
  } else {
    muxArgs.push("-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo");
  }
  muxArgs.push(
    "-map", "0:v:0", "-map", "1:a:0",
    "-vf", "format=yuv420p",
    "-af", `apad=whole_dur=${sceneDurS}`,
    "-t", String(sceneDurS),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
    "-video_track_timescale", "15360",
    "-c:a", "aac", "-ar", "44100", "-ac", "2",
    "-pix_fmt", "yuv420p",
    sceneFinal,
  );
  await execFileAsync("ffmpeg", muxArgs, { timeout: 10 * 60_000 });
  return sceneFinal;
}

/**
 * Jalur RENDERER=hybrid|motion. Scene motion -> Remotion per-scene (cache,
 * draft scale, fallback FFmpeg per scene bila gagal); scene lain -> pipeline
 * FFmpeg yang sama dengan jalur lama; perakitan final identik.
 */
export async function renderTimelineWithMotion(timeline: Timeline, outputPath: string, opts: { motionDir?: string } = {}): Promise<RenderResult> {
  const workDir = path.dirname(outputPath);
  await mkdir(workDir, { recursive: true });
  const pal = timeline.renderConfig?.palette ?? paletteForJob(timeline.videoJobId);
  const subtitleStyle = timeline.renderConfig?.subtitle ?? {};
  const sceneDetails: SceneRenderDetail[] = [];
  const sceneFinalFiles: string[] = [];
  const state: FfmpegSceneState = { globalShotIdx: 0, gradientCardUsed: false, firstCardBgClip: null };
  state.firstCardBgClip = await preScanFirstCardBgClip(timeline);

  // Scene storyboard dirender paralel (browser terpisah per scene): capture frame
  // terikat per-browser (~160 ms/frame) sehingga paralel antar scene yang memberi
  // percepatan (5 scene: 100 dtk → 36 dtk di mesin uji). Hasil/galat dipakai loop di bawah.
  const prerendered = new Map<number, { seg?: string; err?: unknown }>();
  {
    const queue = timeline.scenes.filter((s) => isStoryboardScene(s));
    let next = 0;
    const worker = async () => {
      for (;;) {
        const scene = queue[next++];
        if (!scene) return;
        try { prerendered.set(scene.sceneIndex, { seg: await renderMotionSceneSegment(timeline, scene, workDir, opts.motionDir) }); }
        catch (err) { prerendered.set(scene.sceneIndex, { err }); }
      }
    };
    const lanes = Math.min(env.remotionSceneParallel, queue.length);
    if (lanes > 0) await Promise.all(Array.from({ length: lanes }, worker));
  }

  for (const scene of timeline.scenes) {
    if (isStoryboardScene(scene) || parseMotionSpec(scene.motion)) {
      try {
        const pre = prerendered.get(scene.sceneIndex);
        if (pre?.err) throw pre.err;
        const seg = pre?.seg ?? (await renderMotionSceneSegment(timeline, scene, workDir, opts.motionDir));
        sceneFinalFiles.push(seg);
        sceneDetails.push({
          sceneIndex: scene.sceneIndex,
          mediaSource: "neutral_fallback",
          mediaPath: isStoryboardScene(scene) ? "storyboard" : `motion:${scene.motion?.template}`,
        });
        log.info({ sceneIndex: scene.sceneIndex, template: scene.motion?.template }, "scene rendered via Remotion motion template");
        continue;
      } catch (err) {
        log.warn(
          { sceneIndex: scene.sceneIndex, err: String(err) },
          "Remotion motion render FAILED; fallback kartu FFmpeg untuk scene ini (job tetap jalan)",
        );
      }
    }
    const sceneFinal = await renderFfmpegSceneSegment(timeline, scene, { workDir, pal, subtitleStyle, state });
    sceneDetails.push({
      sceneIndex: scene.sceneIndex,
      mediaSource: scene.sceneType === "broll" ? "downloaded" : "neutral_fallback",
      mediaPath: scene.sceneType === "broll" ? scene.shots.map((s) => s.assetUrl || "(bg)").join(" | ") : `card:${scene.sceneType}`,
    });
    sceneFinalFiles.push(sceneFinal);
  }

  const audioOut: { plan: AudioPlan | null } = { plan: null };
  await assembleFinalVideo(timeline, sceneFinalFiles, workDir, outputPath, { blackGuard: false, audioOut });
  await writeRenderManifest(timeline, outputPath, sceneDetails, audioOut.plan);
  if (path.basename(outputPath) === "final.mp4") {
    await writeThumbnail(timeline, outputPath);
    await writeCaptionExports(timeline, outputPath);
  }

  const stats = await stat(outputPath);
  log.info(
    { videoJobId: timeline.videoJobId, sizeBytes: stats.size, scenes: sceneDetails.length, method: "motion-hybrid" },
    "motion render complete",
  );
  return {
    outputPath,
    method: "motion-hybrid",
    durationSeconds: timeline.totalDurationSeconds,
    scenes: sceneDetails,
  };
}
