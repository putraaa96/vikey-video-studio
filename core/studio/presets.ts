import { z } from "zod";
import { AudioConfigSchema } from "../audio/config.js";
import { THEME_IDS } from "../storyboard/themes.js";
import { prisma } from "../db.js";
import { childLogger } from "../logger/index.js";

/**
 * Tahap E lapisan Studio: preset gaya.
 *
 * KONTRAK PENTING: preset HANYA menyentuh lapisan render/timeline/voice
 * (palet kartu, musik, parameter Piper, bias jenis scene kartu, gaya
 * subtitle). Tidak ada prompt agent yang diubah — karena keluaran agent
 * tidak terpengaruh, WORKFLOW_VERSION/SCHEMA_VERSION tidak perlu naik;
 * versi config preset sendiri (presetVersion) tercatat di snapshot job
 * untuk reproduksibilitas.
 */

const log = childLogger("studio-presets");

export const PRESET_VERSION = 1;

const HEX = /^#[0-9a-fA-F]{6}$/;

export const StylePresetConfigSchema = z
  .object({
    presetVersion: z.literal(PRESET_VERSION).default(PRESET_VERSION),
    /* null/auto = palet deterministik bawaan (paletteForJob). */
    palette: z
      .object({
        bg0: z.string().regex(HEX),
        bg1: z.string().regex(HEX),
        accent: z.string().regex(HEX),
      })
      .nullable()
      .optional(),
    /* "auto" = hash job (perilaku lama), "none" = tanpa musik, atau nama
       file .mp3/.wav di storage/music. */
    music: z.union([z.literal("auto"), z.literal("none"), z.string().min(1).max(200)]).optional(),
    /* Override parsial parameter Piper (default tetap dari env). */
    voice: z
      .object({
        lengthScale: z.number().min(0.5).max(1.6).optional(),
        noiseScale: z.number().min(0.1).max(1.5).optional(),
        noiseW: z.number().min(0.1).max(1.5).optional(),
        sentenceSilence: z.number().min(0).max(2).optional(),
      })
      .optional(),
    /* Gaya subtitle kata-per-kata. */
    subtitle: z
      .object({
        fontSizeScale: z.number().min(0.8).max(1.4).optional(),
        position: z.enum(["bottom", "top"]).optional(),
      })
      .optional(),
    /* Bias jenis scene KARTU di lapisan timeline (bukan prompt):
       scene kartu tengah (bukan hook/penutup) dinormalisasi ke tipe ini. */
    sceneTypeBias: z.enum(["auto", "textcard", "list"]).optional(),
    /* Gaya caption storyboard: bar (bar gelap per beat) | pages (halaman 2–5 kata, gaya TikTok).
       Kosong = env CAPTION_STYLE (default bar). */
    captionStyle: z.enum(["bar", "pages"]).optional(),
    /* Tema warna + pola latar storyboard (core/storyboard/themes.ts). Kosong = krem-oranye. */
    theme: z.enum(THEME_IDS).optional(),
    /* Audio: musik (library, ducking dari token VO) + SFX dari gerak. Kosong = default AudioConfig. */
    audio: AudioConfigSchema.optional(),
  })
  .strict();

export type StylePresetConfig = z.infer<typeof StylePresetConfigSchema>;

/* ---------- Preset bawaan (jelas berbeda satu sama lain) ------------------- */

export interface BuiltInPreset {
  key: string;
  name: string;
  description: string;
  config: StylePresetConfig;
}

export const BUILT_IN_PRESETS: BuiltInPreset[] = [
  {
    key: "klasik",
    name: "Klasik (otomatis)",
    description: "Perilaku bawaan: palet otomatis per video, musik acak dari storage/music, suara standar Piper.",
    config: { presetVersion: PRESET_VERSION, palette: null, music: "auto", sceneTypeBias: "auto" },
  },
  {
    key: "senja-hangat",
    name: "Senja Hangat",
    description: "Kartu gradasi cokelat-oranye dengan aksen amber, narasi sedikit lebih lambat, subtitle lebih besar.",
    config: {
      presetVersion: PRESET_VERSION,
      palette: { bg0: "#3a1c14", bg1: "#7a3b1e", accent: "#ffb703" },
      music: "auto",
      voice: { lengthScale: 1.05, sentenceSilence: 0.15 },
      subtitle: { fontSizeScale: 1.15, position: "bottom" },
      sceneTypeBias: "auto",
    },
  },
  {
    key: "teks-tegas",
    name: "Teks Tegas",
    description: "Biru gelap kontras tinggi, tanpa musik, narasi lebih cepat, subtitle paling besar, kartu teks lebih sering.",
    config: {
      presetVersion: PRESET_VERSION,
      palette: { bg0: "#0a1930", bg1: "#1f3b73", accent: "#7ef0ff" },
      music: "none",
      voice: { lengthScale: 0.92 },
      subtitle: { fontSizeScale: 1.25, position: "bottom" },
      sceneTypeBias: "textcard",
    },
  },
];

/* ---------- Upsert bawaan + resolver -------------------------------------- */

let builtInsEnsured = false;

/** Idempoten: pastikan preset bawaan ada di DB (untuk konsistensi lintas proses). */
export async function ensureBuiltInPresets(): Promise<void> {
  if (builtInsEnsured) return;
  for (const p of BUILT_IN_PRESETS) {
    await prisma.stylePreset.upsert({
      where: { key: p.key },
      create: { key: p.key, name: p.name, description: p.description, configJson: p.config as object, isBuiltIn: true },
      update: {
        name: p.name,
        description: p.description,
        configJson: p.config as object,
        isBuiltIn: true,
      },
    });
  }
  builtInsEnsured = true;
}

export interface ResolvedPreset {
  key: string | null;
  name: string | null;
  config: StylePresetConfig;
}

/** Preset default = perilaku lama (tanpa override). */
export function defaultPreset(): ResolvedPreset {
  return { key: null, name: null, config: { presetVersion: PRESET_VERSION } };
}

/** Validasi config mentah (dari DB atau body custom). */
export function parsePresetConfig(raw: unknown): StylePresetConfig {
  const parsed = StylePresetConfigSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`konfigurasi preset tidak valid: ${parsed.error.issues[0]?.message ?? "unknown"}`);
  }
  return parsed.data;
}

/** Parse snapshot yang tersimpan di job (toleran: snapshot rusak = default). */
export function parsePresetSnapshot(raw: unknown): StylePresetConfig {
  try {
    return parsePresetConfig(raw);
  } catch {
    return defaultPreset().config;
  }
}

/**
 * Resolve preset by key (bawaan maupun custom dari DB).
 * Key tidak dikenal -> null (pemanggil memutuskan: 400 untuk API baru,
 * default untuk data lama).
 */
export async function resolveStylePreset(key: string): Promise<ResolvedPreset | null> {
  await ensureBuiltInPresets();
  const row = await prisma.stylePreset.findUnique({ where: { key } });
  if (!row) return null;
  try {
    return { key: row.key, name: row.name, config: parsePresetConfig(row.configJson) };
  } catch (err) {
    log.warn({ key, err: String(err) }, "preset di DB tidak valid; memakai konfigurasi default");
    return defaultPreset();
  }
}

/* ---------- Helper murni (diuji tanpa DB/FFmpeg) --------------------------- */

/** Rasio jenis scene: hitung komposisi kartu untuk preview/inspeksi. */
export function sceneTypeCounts(types: string[]): Record<string, number> {
  return types.reduce((acc, t) => {
    acc[t] = (acc[t] ?? 0) + 1;
    return acc;
  }, {} as Record<string, number>);
}
