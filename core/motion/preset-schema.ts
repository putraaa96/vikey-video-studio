import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

/**
 * Katalog preset gerak (config/motion-presets.json) — satu-satunya daftar
 * preset yang sah. Enum `MotionPreset` di core/storyboard/schema.ts harus sama
 * persis dengan id katalog (dijaga scripts/test-motion-presets.ts).
 */
const ParamSchema = z.object({ default: z.number(), min: z.number(), max: z.number() }).strict()
  .refine((p) => p.min <= p.default && p.default <= p.max, "default harus berada di antara min dan max");

export const MotionPresetEntrySchema = z.object({
  id: z.string().regex(/^[a-z][A-Za-z0-9]*$/),
  kind: z.enum(["enter", "action"]),
  summary: z.string().min(3).max(160),
  targets: z.array(z.enum(["*", "heading", "caption", "text", "card", "chatWindow", "chatBubble", "button", "sticker", "tag", "connector", "barChart", "checklist", "screen", "hero", "wordLabel", "prop"])).min(1),
  durationMs: z.number().int().min(0).max(3000),
  easing: z.string().min(1).max(40),
  params: z.record(z.string(), ParamSchema),
  reducedMotion: z.enum(["static", "fade"]),
  /** bunyi SFX yang menyertai gerak ini (sintesis kode); kosong = senyap. Kepadatan dibatasi audio.sfx. */
  sfx: z.object({ sound: z.enum(["whoosh", "pop", "click", "thud", "swish"]), gainDb: z.number().min(-40).max(0) }).strict().optional(),
  /** slug kartu awesome-ai-motion yang dijadikan acuan konsep; null = karya sendiri */
  conceptSource: z.string().nullable(),
  licenseNote: z.string().min(2).max(200),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
}).strict();

export const MotionCatalogSchema = z.object({
  catalogVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  rendererVersion: z.string(),
  policy: z.string(),
  presets: z.array(MotionPresetEntrySchema).min(1),
}).strict().superRefine((cat, ctx) => {
  const seen = new Set<string>();
  cat.presets.forEach((p, i) => {
    if (seen.has(p.id)) ctx.addIssue({ code: "custom", path: ["presets", i, "id"], message: `id ganda: ${p.id}` });
    seen.add(p.id);
  });
});

export type MotionCatalog = z.infer<typeof MotionCatalogSchema>;
export type MotionPresetEntry = z.infer<typeof MotionPresetEntrySchema>;

let cached: MotionCatalog | null = null;
export function loadMotionCatalog(file = path.resolve(process.cwd(), "config", "motion-presets.json")): MotionCatalog {
  if (cached && file.endsWith("motion-presets.json")) return cached;
  const parsed = MotionCatalogSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  if (file.endsWith("motion-presets.json")) cached = parsed;
  return parsed;
}
