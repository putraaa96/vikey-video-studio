import { prisma } from "../../core/db.js";
import { childLogger } from "../../core/logger/index.js";
import { generateVoice, probeAudioDurationMs } from "../voice-engine/index.js";
import { pronunciationFingerprintFor } from "../voice-engine/normalize.js";
import { createHash } from "node:crypto";
import { readFile as readFileFs, writeFile as writeFileFs, access as accessFs } from "node:fs/promises";

const voiceTextHash = (text: string) => createHash("sha256").update(text).digest("hex");
/** Identitas suara: penyedia + suara ikut hash agar ganti penyedia tidak memakai WAV suara lain. */
const voiceIdentityHash = (text: string) =>
  createHash("sha256").update(`${env.voiceProvider}|${env.voiceProvider === "edge" ? env.edgeTtsVoice + "|" + env.edgeTtsRate + "|p" + env.edgeTtsMaxPauseS + (env.edgeTtsTempoTarget > 0 ? "|t" + env.edgeTtsTempoTarget + "/" + env.edgeTtsTempoMax : "") : ""}|${text}|${pronunciationFingerprintFor(text)}`).digest("hex");

/**
 * Fase 6/7: re-render (revisi visual/motion) TIDAK boleh men-sintesis ulang VO.
 * Suara scene dipakai ulang bila file masih ada dan hash teksnya (sidecar
 * `<file>.vo-sha256`) sama dengan voiceOver saat ini; selain itu dibuat ulang.
 */
async function reuseOrGenerateVoice(
  scene: { voiceOver: string; voiceAssetPath?: string | null },
  voiceProfile: Parameters<typeof generateVoice>[1],
  videoJobId: string,
): Promise<Awaited<ReturnType<typeof generateVoice>>> {
  const wanted = voiceIdentityHash(scene.voiceOver);
  const legacy = voiceTextHash(scene.voiceOver); // sidecar lama (teks saja): WAV yang sudah ada tetap dipakai
  const existing = scene.voiceAssetPath;
  if (existing) {
    try {
      await accessFs(existing);
      const stored = (await readFileFs(`${existing}.vo-sha256`, "utf8")).trim();
      // Sidecar lama (teks saja) hanya diterima untuk Piper; suara Edge harus cocok dengan identitas + kamus ucapan.
      if (stored === wanted || (env.voiceProvider !== "edge" && stored === legacy)) {
        const ms = await probeAudioDurationMs(existing);
        if (ms !== null) return { filePath: existing, durationMs: ms } as Awaited<ReturnType<typeof generateVoice>>;
      }
    } catch { /* tidak bisa dipakai ulang: buat baru */ }
  }
  const voice = await generateVoice(scene.voiceOver, voiceProfile, videoJobId);
  try { await writeFileFs(`${voice.filePath}.vo-sha256`, wanted); } catch { /* sidecar opsional */ }
  return voice;
}
import { WordTiming } from "./word-timings.js";
import { alignSceneWords } from "./aligner.js";
import { env } from "../../core/env.js";
import type { StylePresetConfig } from "../../core/studio/presets.js";
// Fase 3: skema + tema motion SATU SUMBER dengan Remotion (modul murni,
// tanpa dependensi bundler Remotion).
import { parseMotionSpec } from "../../remotion/src/templates/schema.js";
import type { MotionSpec } from "../../remotion/src/templates/schema.js";
import { themeForSceneIndex } from "../../remotion/src/design/tokens.js";

const log = childLogger("timeline");

export interface TimelineClip {
  sceneIndex: number;
  startSecond: number;
  endSecond: number;
  assetUrl: string;
  assetType: "video" | "image";
  voiceOverPath: string;
  textOverlay: string;
  assetLocalPath?: string;
  assetProvider?: string;
}

/** One visual segment inside a scene: broll scenes have 1-3, cards have 1. */
export interface TimelineShot {
  shotIndex: number;
  startSecond: number;
  endSecond: number; // global seconds (absolute in the video)
  visualDirection: string;
  assetUrl: string;
  assetLocalPath?: string;
  assetProvider?: string;
  assetType: "video" | "image";
  queryUsed: string;
  matchLevel?: string;
  searchTier?: string;
  isNeutralFallback?: boolean;
  isCardBg?: boolean; // blurred/darkened background segment behind card text
}

export interface TimelineScene {
  sceneIndex: number;
  /* Fase 3: "motion" = scene dirender template motion (RENDERER hybrid/motion). */
  sceneType: "broll" | "stat" | "list" | "textcard" | "motion";
  startSecond: number;
  endSecond: number;
  voiceOver: string;
  voiceOverPath: string;
  textOverlay: string;
  wordTimings: WordTiming[]; // scene-relative ms windows for karaoke subtitles
  alignmentSource?: "whisper" | "heuristic";
  /* Fase 0: rentang SUARA scene-relatif (WAV ter-trim). Kata pertama tidak
     boleh sebelum voiceStartMs, kata terakhir tidak melewati voiceEndMs. */
  voiceStartMs?: number;
  voiceEndMs?: number;
  card?: { big?: string; label?: string; items?: Array<string | { text: string; cue?: string }>; text?: string };
  /* Fase 3: spec motion (template + props tervalidasi zod satu sumber).
     Theme sudah di-resolve deterministik di sini (spec tanpa theme ->
     themeForSceneIndex). undefined = scene dirender jalur FFmpeg lama. */
  motion?: MotionSpec;
  storyboard?: Record<string, unknown>;
  shots: TimelineShot[];
}

export interface TimelineRenderConfig {
  /* Palet kartu eksplisit dari preset (null = otomatis per job). */
  palette?: { bg0: string; bg1: string; accent: string } | null;
  /* "auto" | "none" | nama file di storage/music. */
  music?: string;
  /* Gaya subtitle kata-per-kata. */
  subtitle?: { fontSizeScale?: number; position?: "bottom" | "top" };
  /* Gaya caption storyboard (bar | pages). */
  captionStyle?: "bar" | "pages";
  /* Tema warna storyboard (id di core/storyboard/themes.ts); kosong = bawaan. */
  theme?: string;
  /* Konfigurasi audio (musik + SFX); kosong = default. */
  audio?: import("../../core/audio/config.js").AudioConfig;
}

export interface Timeline {
  videoJobId: string;
  fps: number;
  width: number;
  height: number;
  totalDurationSeconds: number;
  clips: TimelineClip[]; // legacy flat view (renderWithFfmpegFallback fixture path)
  scenes: TimelineScene[]; // v2: shots + cards + karaoke timings
  /* Tahap E: konfigurasi render dari preset gaya (tidak ada = perilaku lama). */
  renderConfig?: TimelineRenderConfig;
}

export type VoiceDurationSource =
  | "probed" // real duration read from the generated WAV via ffprobe
  | "engine_estimate" // WAV missing/unreadable: fell back to the engine's estimate
  | "min_fallback"; // both probe and estimate unavailable: minimum duration + gap

export interface SceneTiming {
  sceneIndex: number;
  durationS: number;
  source: VoiceDurationSource;
  reason?: string; // set when the WAV could not be probed
}

/**
 * Resolves one scene's duration from the actual narration audio.
 * P1 step 4 rule: duration = WAV duration + consistent tail gap, clamped to
 * a minimum. A missing/corrupt/unprovable WAV is handled explicitly (with
 * reason) instead of silently assuming a fixed scene length.
 */
export function resolveSceneDuration(
  probedMs: number | null,
  engineEstimateMs: number | null,
  reason: string,
): SceneTiming {
  const gap = env.sceneTailGapS;
  const minS = env.sceneMinDurationS;

  if (probedMs !== null && probedMs > 0) {
    return {
      sceneIndex: -1,
      durationS: Math.max(minS, probedMs / 1000 + gap),
      source: "probed",
    };
  }

  if (engineEstimateMs !== null && engineEstimateMs > 0) {
    return {
      sceneIndex: -1,
      durationS: Math.max(minS, engineEstimateMs / 1000 + gap),
      source: "engine_estimate",
      reason,
    };
  }

  return {
    sceneIndex: -1,
    durationS: minS + gap,
    source: "min_fallback",
    reason,
  };
}

/**
 * Pure sequential layout: clip i starts exactly where clip i-1 ended.
 * No gaps, no overlaps. Scene 0 always starts at 0.
 */
export function computeSequentialBounds(timings: Array<{ sceneIndex: number; durationS: number }>): Array<{ sceneIndex: number; startSecond: number; endSecond: number }> {
  const bounds: Array<{ sceneIndex: number; startSecond: number; endSecond: number }> = [];
  let cursor = 0;
  for (const t of timings) {
    const start = Number(cursor.toFixed(3));
    const end = Number((cursor + t.durationS).toFixed(3));
    bounds.push({ sceneIndex: t.sceneIndex, startSecond: start, endSecond: end });
    cursor = end;
  }
  return bounds;
}

/**
 * Tahap E (preset gaya): bias jenis scene KARTU di lapisan timeline.
 * Scene kartu "tengah" (bukan scene pertama/hook maupun terakhir/CTA) yang
 * bertipe stat/list/textcard dinormalisasi ke tipe pilihan preset. Konten
 * kartu diisi dari narasi yang sudah ada (tanpa panggilan LLM/prompt).
 * Murni: array input tidak dimutasi.
 */
export function applySceneTypeBias<
  T extends { sceneIndex: number; sceneType: string | null; card?: { big?: string; label?: string; items?: string[]; text?: string }; voiceOver: string },
>(scenes: T[], bias: "auto" | "textcard" | "list"): T[] {
  if (bias === "auto" || scenes.length < 3) return scenes;
  const firstWords = (t: string, n: number) => t.split(/\s+/).slice(0, n).join(" ");
  return scenes.map((s, i) => {
    const isMiddleCard = i > 0 && i < scenes.length - 1 && ["stat", "list", "textcard"].includes(s.sceneType ?? "");
    if (!isMiddleCard || s.sceneType === bias) return s;
    if (bias === "textcard") {
      return {
        ...s,
        sceneType: "textcard",
        card: { ...s.card, text: s.card?.text || firstWords(s.voiceOver, 8) },
      } as T;
    }
    // bias "list": susun item dari narasi (pecah kalimat/coma, maks 3).
    const items = s.card?.items?.length
      ? s.card.items
      : s.voiceOver
          .split(/[,.;!?]\s*/)
          .map((x) => x.trim())
          .filter(Boolean)
          .slice(0, 3);
    return {
      ...s,
      sceneType: "list",
      card: { ...s.card, items: items.length ? items : [firstWords(s.voiceOver, 4), "inti pesan", "langkah praktis"] },
    } as T;
  });
}

/**
 * Builds the render-ready timeline (v2): resolves each Scene's shots (broll)
 * or card plan, generates (or reuses) a voice-over per scene, measures the
 * REAL audio duration (P1 step 4), lays out scene + shot bounds sequentially,
 * and computes karaoke word timings per scene from its narration.
 *
 * Tahap E: `preset` (opsional) mengarahkan override suara Piper + bias jenis
 * scene kartu + membawa config render (palet/musik/subtitle) ke renderer.
 */
export async function buildTimeline(videoJobId: string, preset?: StylePresetConfig): Promise<Timeline> {
  const scenes = await prisma.scene.findMany({
    where: { videoJobId },
    include: { asset: true },
    orderBy: { sceneIndex: "asc" },
  });

  const bias = preset?.sceneTypeBias ?? "auto";
  const voiceProfile = preset?.voice ? { piper: preset.voice } : {};

  const timelineScenes: TimelineScene[] = [];
  const timings: Array<{ sceneIndex: number; durationS: number; probedMs: number | null }> = [];
  const voicePaths: string[] = [];

  for (const scene of applySceneTypeBias(scenes, bias)) {
    const voice = await reuseOrGenerateVoice(scene, voiceProfile, videoJobId);
    voicePaths.push(voice.filePath);
    const probedMs = await probeAudioDurationMs(voice.filePath);

    let timing: SceneTiming;
    if (probedMs !== null) {
      timing = resolveSceneDuration(probedMs, null, "");
    } else {
      const reason = `WAV not probeable at ${voice.filePath} (missing/corrupt), using engine estimate instead`;
      log.warn({ videoJobId, sceneIndex: scene.sceneIndex, reason }, "voice duration fell back to engine estimate");
      timing = resolveSceneDuration(null, voice.durationMs, reason);
    }
    timings.push({ sceneIndex: scene.sceneIndex, durationS: timing.durationS, probedMs });
  }

  const bounds = computeSequentialBounds(timings);

  for (const [i, scene] of scenes.entries()) {
    const bound = bounds[i];
    const voiceAssetPath = voicePaths[i];
    const sceneType = (scene.sceneType as TimelineScene["sceneType"]) ?? "broll";
    const sceneDurS = bound.endSecond - bound.startSecond;

    /* Fase 0: kata dijadwalkan pada rentang SUARA (durasi WAV ter-trim),
       bukan rentang scene (scene = suara + tail gap). Aligner dipilih env
       WORD_ALIGNER; whisper tak tersedia -> fallback heuristic + log. */
    const alignment = await alignSceneWords({
      text: scene.voiceOver,
      voiceDurMs: timings[i]?.probedMs ?? null,
      sceneDurMs: Math.round(sceneDurS * 1000),
      voicePath: voiceAssetPath,
    });
    if (alignment.fellBack) {
      log.warn({ videoJobId, sceneIndex: scene.sceneIndex }, "word alignment fell back to heuristic-trimmed");
    }

    const raw = (scene.shotsJson ?? {}) as {
      shots?: Array<Record<string, unknown>>;
      card?: Record<string, unknown>;
      cardBg?: Record<string, unknown>;
      cardTail?: Record<string, unknown>;
      motion?: unknown;
    };
    const storyboard = (scene.storyboardJson && typeof scene.storyboardJson === "object"
      ? scene.storyboardJson
      : undefined) as TimelineScene["storyboard"];
    /* Kartu hasil bias preset (bila ada) menimpa kartu mentah dari DB. */
    const card = (scene as { card?: TimelineScene["card"] }).card ?? (raw.card as TimelineScene["card"]);

    /* Fase 3: spec motion (dari production v4 via shots_json.motion).
       Tidak valid -> log + diabaikan (scene dirender jalur FFmpeg lama),
       job tidak gagal. Theme yang tidak diisi agent diselang-seling
       deterministik per index scene (ganti suasana seperti referensi). */
    let motion: MotionSpec | undefined;
    if (raw.motion) {
      const parsed = parseMotionSpec(raw.motion);
      if (parsed) {
        const rawTheme = (raw.motion as { theme?: MotionSpec["theme"] }).theme;
        motion = { ...parsed, theme: rawTheme ?? themeForSceneIndex(scene.sceneIndex) };
      } else {
        log.warn({ videoJobId, sceneIndex: scene.sceneIndex }, "motion spec tidak valid; scene dirender jalur FFmpeg");
      }
    }

    let shots: TimelineShot[] = [];
    if (sceneType === "motion") {
      /* Scene motion: tanpa shot b-roll. SATU kartu gradien polos tetap
         disiapkan sebagai fallback jalur FFmpeg (RENDERER=ffmpeg atau gagal
         Remotion -> kartu + subtitle karaoke, tanpa layar kosong). */
      shots = [
        {
          shotIndex: 0,
          startSecond: bound.startSecond,
          endSecond: bound.endSecond,
          visualDirection: scene.visualDirection,
          assetUrl: "",
          assetType: "video",
          queryUsed: "",
          isCardBg: true,
          isNeutralFallback: true,
        },
      ];
    } else if (sceneType === "broll") {
      const stored = (raw.shots ?? []).slice(0, 3);
      const shotList = stored.length > 0
        ? stored
        : [{ visualDirection: scene.visualDirection, assetQuery: scene.assetQuery, queryUsed: scene.assetQuery, provider: scene.asset?.provider, sourceUrl: scene.asset?.sourceUrl, matchLevel: undefined, searchTier: undefined }];
      const perShotS = sceneDurS / shotList.length;
      shots = shotList.map((sh, k) => ({
        shotIndex: k,
        startSecond: Number((bound.startSecond + k * perShotS).toFixed(3)),
        endSecond: Number((bound.startSecond + (k + 1) * perShotS).toFixed(3)),
        visualDirection: String(sh.visualDirection ?? ""),
        assetUrl: String(sh.sourceUrl ?? ""),
        assetProvider: sh.provider ? String(sh.provider) : undefined,
        assetType: "video" as const,
        queryUsed: String(sh.queryUsed ?? sh.assetQuery ?? ""),
        matchLevel: sh.matchLevel ? String(sh.matchLevel) : undefined,
        searchTier: sh.searchTier ? String(sh.searchTier) : undefined,
        isNeutralFallback: Boolean(sh.isNeutralFallback) || !sh.sourceUrl,
      }));
    } else {
      // Card scene: typography over a blurred/darkened clip (max ~4s); if the
      // narration runs longer, a resolved broll tail shot fills the rest so
      // there is no static screen for more than 4 seconds.
      const cardBg = raw.cardBg as Record<string, unknown> | undefined;
      const cardTail = raw.cardTail as Record<string, unknown> | undefined;
      const cardEndS = bound.startSecond + Math.min(4, sceneDurS);
      shots = [
        {
          shotIndex: 0,
          startSecond: bound.startSecond,
          endSecond: Number(cardEndS.toFixed(3)),
          visualDirection: scene.visualDirection,
          assetUrl: String(cardBg?.sourceUrl ?? ""),
          assetProvider: cardBg?.provider ? String(cardBg.provider) : undefined,
          assetType: "video",
          queryUsed: String(cardBg?.queryUsed ?? cardBg?.assetQuery ?? ""),
          matchLevel: cardBg?.matchLevel ? String(cardBg.matchLevel) : undefined,
          searchTier: cardBg?.searchTier ? String(cardBg.searchTier) : undefined,
          isCardBg: true,
          isNeutralFallback: !cardBg?.sourceUrl,
        },
      ];
      if (sceneDurS > 4.05 && cardTail?.sourceUrl) {
        shots.push({
          shotIndex: 1,
          startSecond: Number(cardEndS.toFixed(3)),
          endSecond: bound.endSecond,
          visualDirection: String(cardTail.visualDirection ?? "pelengkap kartu"),
          assetUrl: String(cardTail.sourceUrl),
          assetProvider: cardTail.provider ? String(cardTail.provider) : undefined,
          assetType: "video",
          queryUsed: String(cardTail.queryUsed ?? cardTail.assetQuery ?? ""),
          matchLevel: cardTail.matchLevel ? String(cardTail.matchLevel) : undefined,
          searchTier: cardTail.searchTier ? String(cardTail.searchTier) : undefined,
          isNeutralFallback: false,
        });
      }
    }

    timelineScenes.push({
      sceneIndex: scene.sceneIndex,
      sceneType,
      startSecond: bound.startSecond,
      endSecond: bound.endSecond,
      voiceOver: scene.voiceOver,
      voiceOverPath: voiceAssetPath,
      textOverlay: scene.textOverlay ?? "",
      wordTimings: alignment.wordTimings,
      alignmentSource: alignment.alignmentSource,
      voiceStartMs: alignment.voiceStartMs,
      voiceEndMs: alignment.voiceEndMs,
      card,
      ...(motion ? { motion } : {}),
      ...(storyboard ? { storyboard } : {}),
      shots,
    });

    // Persist recomputed timings so DB stays consistent with what renders.
    await prisma.scene.update({
      where: { id: scene.id },
      data: {
        startSecond: bound.startSecond,
        endSecond: bound.endSecond,
        voiceAssetPath: voiceAssetPath,
      },
    });
  }

  const totalDurationSeconds = bounds.length ? bounds[bounds.length - 1].endSecond : 0;

  log.info(
    {
      videoJobId,
      sceneCount: timelineScenes.length,
      shotCount: timelineScenes.reduce((a, s) => a + s.shots.length, 0),
      totalDurationSeconds,
    },
    "timeline v2 built (narration-driven durations, per-shot broll, karaoke timings)",
  );

  return {
    videoJobId,
    fps: 30,
    width: 1080,
    height: 1920, // vertical short-form format (TikTok/Reels/Shorts)
    totalDurationSeconds,
    clips: [], // v2 renders from `scenes`; legacy fixture tests build clips themselves
    scenes: timelineScenes,
    ...(preset
      ? {
          renderConfig: {
            palette: preset.palette ?? null,
            music: preset.music ?? "auto",
            subtitle: preset.subtitle,
            ...(preset.captionStyle ? { captionStyle: preset.captionStyle } : {}),
            ...(preset.theme ? { theme: preset.theme } : {}),
            ...(preset.audio ? { audio: preset.audio } : {}),
          } satisfies TimelineRenderConfig,
        }
      : {}),
  };
}
