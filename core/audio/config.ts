import { z } from "zod";

/**
 * Konfigurasi audio per video (preset job → renderConfig.audio).
 * Level dan kedalaman ducking disimpan sebagai parameter (dituning dengan
 * telinga), bukan konstanta. Tidak masuk hash storyboard: mengganti musik/SFX
 * hanya memicu assembly ulang, bukan render ulang klip.
 */
export const MUSIC_MOODS = ["calm", "upbeat", "focus", "warm", "dramatic", "playful"] as const;
export type MusicMood = (typeof MUSIC_MOODS)[number];

export const AudioConfigSchema = z
  .object({
    music: z
      .object({
        /** "none" (bawaan: video tanpa musik) | "auto" = pilih dari library (mood/hash job) | id trek di library */
        track: z.union([z.literal("auto"), z.literal("none"), z.string().min(1).max(80)]).default("none"),
        mood: z.enum(MUSIC_MOODS).optional(),
        /** relatif terhadap trek yang dinormalkan ke -16 LUFS (≈ VO) */
        gainDb: z.number().min(-40).max(-6).default(-20),
        duck: z
          .object({
            dbWhileVO: z.number().min(-24).max(0).default(-10),
            attackMs: z.number().int().min(10).max(1000).default(150),
            releaseMs: z.number().int().min(50).max(2000).default(400),
            /** celah antar kata < nilai ini tidak melepas ducking (hindari "memompa") */
            mergeGapMs: z.number().int().min(0).max(1500).default(350),
          })
          .strict()
          .default({}),
        fadeInMs: z.number().int().min(0).max(3000).default(300),
        fadeOutMs: z.number().int().min(0).max(5000).default(1200),
      })
      .strict()
      .default({}),
    sfx: z
      .object({
        enabled: z.boolean().default(true),
        maxPerBeat: z.number().int().min(0).max(6).default(3),
        minGapMs: z.number().int().min(50).max(2000).default(200),
        /** pengali level seluruh SFX (dB) di atas gain per-preset */
        gainDb: z.number().min(-24).max(12).default(0),
      })
      .strict()
      .default({}),
  })
  .strict();

export type AudioConfig = z.infer<typeof AudioConfigSchema>;

/** Gabungkan override preset (parsial) dengan default + env (AUDIO_SFX=0 mematikan SFX). */
export function resolveAudioConfig(override?: unknown, env: NodeJS.ProcessEnv = process.env): AudioConfig {
  const parsed = AudioConfigSchema.parse(override ?? {});
  if (override === undefined || (override as { sfx?: { enabled?: unknown } })?.sfx?.enabled === undefined) {
    if (env.AUDIO_SFX === "0" || env.AUDIO_SFX === "false") parsed.sfx.enabled = false;
  }
  return parsed;
}
