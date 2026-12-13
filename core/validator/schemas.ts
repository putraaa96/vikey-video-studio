import { z } from "zod";
// Fase 3: skema props template motion SATU SUMBER dengan Remotion (file yang
// sama divalidasi backend dan renderer motion — tidak ada duplikasi bentuk).
import { MotionSpecSchema } from "../../remotion/src/templates/schema.js";
// Fase 1: parse JSON longgar (fence/prose/BOM/koma menggantung diperbaiki
// deterministik sebelum zod — mengurangi retry LLM yang terbuang).
import { parseJsonLoose, looseParseError } from "./json-repair.js";

// Schema version tag stored alongside every agent_output row and folded
// into the task fingerprint hash. Bump this whenever a shape below changes
// so old cached outputs are naturally invalidated instead of silently
// mismatching new code.
// v4.0 (PROMPT-v2 Fase 1): SceneCard.items menerima objek {text, cue?}
// (union dengan string lama) sehingga keluaran agent bisa membawa cue.
// v4.1 (PROMPT-v2 Fase 3): sceneType menerima "motion" + field opsional
// `motion` (template + props tervalidasi zod satu sumber dengan Remotion).
export const SCHEMA_VERSION = "4.1";

export const PlannerOutputSchema = z.object({
  workflowName: z.string().min(1),
  estimatedDurationSeconds: z.number().positive(),
  contentGoal: z.string().min(1),
  toneGuidance: z.string().min(1),
});
export type PlannerOutput = z.infer<typeof PlannerOutputSchema>;

export const ResearchOutputSchema = z.object({
  angle: z.string().min(1),
  hooks: z.array(z.string().min(1)).min(1),
  keyPoints: z.array(z.string().min(1)).min(1),
});
export type ResearchOutput = z.infer<typeof ResearchOutputSchema>;

export const ScriptOutputSchema = z.object({
  hook: z.string().min(1),
  narration: z.preprocess((val) => {
    if (!Array.isArray(val)) return val;
    // Bersihkan null / undefined dan trailing / padding empty elements.
    // Jika ada elemen bernilai null/undefined atau string kosong ("" / "   "),
    // buang elemen tersebut selama masih ada beat valid lain, ATAU biarkan lolos
    // string apa adanya jika itu whitespace agar guard assertion (assertTopicBoundScript)
    // dapat memeriksa dan menolak beat kosong secara eksplisit.
    return val
      .filter((item) => item !== null && item !== undefined)
      .filter((item, idx) => {
        // Jika elemen adalah string kosong di akhir array (misal slot beat ke-4 yang tak terisi / null / ""), buang
        if (typeof item === "string" && item.trim().length === 0 && idx >= 3) {
          return false;
        }
        return true;
      });
  }, z.array(z.string().min(1)).min(1)),
  cta: z.string().min(1),
});
export type ScriptOutput = z.infer<typeof ScriptOutputSchema>;

// Fase 3: "motion" ditambahkan ke SceneType; scene bertipe "motion" membawa
// field opsional `motion` (template + props .strict() satu sumber dengan
// Remotion). Job lama tanpa motion tetap valid (field opsional).
export const SceneTypeSchema = z.enum(["broll", "stat", "list", "textcard", "motion"]);
export type SceneType = z.infer<typeof SceneTypeSchema>;

// Canonical visual contract shared by storyboard approval and the Remotion
// renderer. Coordinates are design-space values (1080x1920 portrait) so the
// approval UI and render remain deterministic across screen sizes.
export const StoryboardElementSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.string().min(1).max(48),
  position: z.object({ x: z.number(), y: z.number() }).strict(),
  size: z.object({ width: z.number().nonnegative(), height: z.number().nonnegative() }).strict().optional(),
  text: z.string().max(500).optional(),
  color: z.string().max(32).optional(),
  fontFamily: z.string().max(80).optional(),
  assetId: z.string().max(120).optional(),
  animation: z.string().max(80).optional(),
  cue: z.string().max(120).optional(),
}).strict();
export type StoryboardElement = z.infer<typeof StoryboardElementSchema>;

export const StoryboardSchema = z.object({
  version: z.literal("1.0"),
  canvas: z.object({ width: z.literal(1080), height: z.literal(1920) }).strict(),
  layout: z.string().min(1).max(80),
  background: z.string().max(32).optional(),
  elements: z.array(StoryboardElementSchema).min(1).max(80),
}).strict();
export type Storyboard = z.infer<typeof StoryboardSchema>;
/** v2 contract used by the new motion-first pipeline; v1 remains accepted for migration. */

export const ShotSchema = z.object({
  visualDirection: z.string().default(""),
  assetQuery: z.string().min(1),
});
export type ShotOutput = z.infer<typeof ShotSchema>;

export const SceneCardSchema = z.object({
  big: z.string().optional(),
  label: z.string().optional(),
  // Fase 1: item list boleh string lama ATAU objek {text, cue?} — cue adalah
  // frasa pemicu yang dicari di narasi (cueStart) untuk penjadwalan overlay.
  items: z.array(z.union([z.string(), z.object({ text: z.string(), cue: z.string().optional() })])).optional(),
  text: z.string().optional(),
  // v3: optional background clip query for cards (rendered blurred+darkened).
  bgQuery: z.string().optional(),
});
export type SceneCard = z.infer<typeof SceneCardSchema>;

// ---------------------------------------------------------------------------
// Fase 1 — Brief opsional per job (CTA berbasis data, bukan karangan LLM).
// Job lama TANPA brief tetap jalan: CTA bawaan aman dibangun deterministik
// dari topik (defaultCtaFromTopic), bukan oleh model.
// ---------------------------------------------------------------------------
export const CtaTypeSchema = z.enum(["save", "follow", "comment", "link", "offer"]);
export type CtaType = z.infer<typeof CtaTypeSchema>;

// Semua field brief OPSIONAL: pesan utama bisa diisi tanpa CTA (CTA bawaan
// aman dari topik yang dipakai), audiens kini bersumber dari kolom top-level
// job.audience (brief.audience dipertahankan demi kompatibilitas job lama).
export const BriefSchema = z.object({
  audience: z.string().min(1).optional(),
  singleMessage: z.string().min(1).optional(),
  cta: z
    .object({
      type: CtaTypeSchema,
      text: z.string().min(1),
      offerId: z.string().optional(),
    })
    .optional(),
  brand: z.object({ name: z.string(), accent: z.string().optional() }).optional(),
});
export type Brief = z.infer<typeof BriefSchema>;

/** Resolved CTA instruction handed to the script agent (brief or default). */
export interface CtaInstruction {
  type: CtaType;
  text: string;
  offerId?: string;
}

const OFFER_WORDS = ["promo", "diskon", "gratis ongkir", "ongkir", "kode", "potongan", "harga", "voucher", "cashback"];

const TYPE_KEYWORDS: Record<Exclude<CtaType, "offer">, string[]> = {
  save: ["simpan", "save", "bookmark"],
  follow: ["ikuti", "follow"],
  comment: ["komen", "komentar", "comment", "tinggalkan"],
  link: ["link", "klik", "bio"],
};

/**
 * Deterministic CTA guard (PROMPT-v2 Fase 1). `brief` null = job tanpa brief:
 * aturan penawaran TETAP dipaksakan (model tidak boleh mengarang promo),
 * keselarasan tipe hanya dihakimi bila brief eksplisit ada. Melempar Error
 * dengan alasan yang bisa diumpankan balik ke percobaan berikutnya.
 */
export function validateCtaAgainstBrief(cta: string, brief: Brief | null): void {
  const text = (cta ?? "").trim();
  if (!text) throw new Error("CTA guard: cta kosong");
  const spec = brief?.cta ?? null;
  const hasOfferId = Boolean(spec?.offerId);

  if (spec?.type === "offer" && !hasOfferId) {
    throw new Error("CTA guard: cta.type 'offer' tanpa offerId dilarang");
  }
  if (!hasOfferId) {
    const lower = text.toLowerCase();
    const hit = OFFER_WORDS.find((w) => lower.includes(w));
    if (hit) {
      throw new Error(
        `CTA guard: teks CTA menyebut kata penawaran "${hit}" tanpa offerId di brief — angka/klaim/penawaran karangan dilarang`,
      );
    }
  }
  if (spec && spec.type !== "offer") {
    const lower = text.toLowerCase();
    const aligned = (TYPE_KEYWORDS[spec.type] ?? []).some((k) => lower.includes(k));
    if (!aligned) {
      throw new Error(
        `CTA guard: teks CTA tidak selaras dengan cta.type "${spec.type}" (harus mengandung: ${(TYPE_KEYWORDS[spec.type] ?? []).join(", ")})`,
      );
    }
  }
}

/**
 * CTA bawaan aman untuk job TANPA brief: tipe "save", teks deterministik
 * dari topik — TIDAK pernah dibangun oleh LLM dan bebas kata penawaran.
 */
export function defaultCtaFromTopic(topic: string): CtaInstruction {
  const t = (topic ?? "").trim().replace(/\s+/g, " ").slice(0, 80) || "video ini";
  return { type: "save", text: `Simpan video ini biar nggak lupa: ${t}` };
}

// v2 production fields are OPTIONAL so legacy producers (repair path, mock
// fallbacks) stay valid; the production agent's validate guard enforces them
// for newly generated plans, and the renderer treats a missing sceneType as
// legacy single-shot broll.
//
// Toleransi LLM: model kadang mengirim "motion": null, "card": null,
// "shots": [] atau elemen shots null untuk scene non-broll/non-motion.
// .optional() tidak menerima null, jadi kita normalisasi SEBELUM validasi:
// nilai null/empty dihapus sehingga field kembali "tidak ada" (opsional).
// Jika penghapusannya melanggar refine (sceneType "motion" tanpa spec),
// guard/retry menangkapnya dengan pesan yang jelas.
function normalizeScene(val: unknown): unknown {
  if (typeof val !== "object" || val === null) return val;
  const v = { ...(val as Record<string, unknown>) };
  if (v.motion === null || v.motion === undefined) delete v.motion;
  if (v.card === null || v.card === undefined) delete v.card;
  if (v.sceneType === null || v.sceneType === undefined) delete v.sceneType;
  if (Array.isArray(v.shots)) {
    v.shots = v.shots.filter((s) => s !== null && s !== undefined);
    if ((v.shots as unknown[]).length === 0) delete v.shots;
  } else if (v.shots === null) {
    delete v.shots;
  }
  return v;
}

export const SceneSchema = z.preprocess(
  normalizeScene,
  z.object({
    startSecond: z.number().nonnegative(),
    endSecond: z.number().positive(),
    visualDirection: z.string().min(1),
    voiceOver: z.string().min(1),
    textOverlay: z.string().default(""),
    assetQuery: z.string().default(""),
    sceneType: SceneTypeSchema.optional(),
    shots: z.array(ShotSchema).min(1).max(3).optional(),
    card: SceneCardSchema.optional(),
    // Fase 3: scene motion (template + props tervalidasi zod satu sumber
    // dengan Remotion). Opsional — tanpa ini scene dirender jalur lama.
    motion: MotionSpecSchema.optional(),
    storyboard: StoryboardSchema.optional(),
  })
    .refine((s) => s.endSecond > s.startSecond, {
      message: "endSecond must be greater than startSecond",
    })
    .refine(
      // Scene bertipe "motion" wajib membawa spec; scene non-motion tidak
      // seharusnya membawanya (mencegah props motion dibiarkan di scene broll).
      (s) => (s.sceneType === "motion") === (s.motion !== undefined),
      { message: 'sceneType "motion" requires a "motion" spec (and vice versa)' },
    ),
);
export type SceneOutput = z.infer<typeof SceneSchema>;

export const ProductionOutputSchema = z.object({
  duration: z.number().positive(),
  scenes: z.array(SceneSchema).min(1),
});
export type ProductionOutput = z.infer<typeof ProductionOutputSchema>;

export const SceneReviewSchema = z.object({
  scene_id: z.number(),
  pacing: z.preprocess(clampScore, z.number().min(0).max(10)),
  issue: z.string(),
  action: z.enum(["keep", "repair"]),
});

/** Fase 1: skor di luar 0-10 di-clamp deterministik — dulu memicu retry LLM
 * penuh hanya karena model memberi 11/10 (kasus nyata Rp11/attempt). */
function clampScore(v: unknown): unknown {
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) return v;
  return Math.min(10, Math.max(0, Math.round(n * 10) / 10));
}

export const ReviewOutputSchema = z.object({
  hook_strength: z.preprocess(clampScore, z.number().min(0).max(10)),
  pacing: z.preprocess(clampScore, z.number().min(0).max(10)),
  visual_sync: z.preprocess(clampScore, z.number().min(0).max(10)),
  factual_accuracy: z.preprocess(clampScore, z.number().min(0).max(10)),
  overall_score: z.preprocess(clampScore, z.number().min(0).max(10)),
  decision: z.enum(["APPROVED", "NEEDS_REPAIR"]),
  scene_reviews: z.array(SceneReviewSchema),
});
export type ReviewOutput = z.infer<typeof ReviewOutputSchema>;

export const RepairOutputSchema = SceneSchema;
export type RepairOutput = z.infer<typeof RepairOutputSchema>;

export const CreateVideoRequestSchema = z.object({
  title: z.string().min(1),
  audience: z.string().optional(),
  duration: z.union([z.literal("auto"), z.string(), z.number()]).optional().default("auto"),
  topic: z.string().min(1).optional(),
  // Fase 1: brief opsional (CTA berbasis data). Job tanpa brief tetap jalan.
  brief: BriefSchema.optional(),
  // Opsi maskot (form Buat). Default true = maskot tampil di scene motion;
  // false = SEMUA scene motion dirender tanpa maskot.
  useMascot: z.boolean().optional().default(true),
  // Skit Studio: "SKIT" = skit komedi dua tokoh; wajib `skit.patternId`.
  jobType: z.enum(["STANDARD", "SKIT"]).optional().default("STANDARD"),
  skit: z.object({ patternId: z.number().int(), premise: z.string().trim().max(400).optional() }).optional(),
}).refine((v) => v.jobType !== "SKIT" || v.skit !== undefined, { message: "job SKIT butuh skit.patternId", path: ["skit"] });
export type CreateVideoRequest = z.infer<typeof CreateVideoRequestSchema>;

/** Parses raw LLM text as JSON and validates against a schema, throwing a
 * descriptive error the caller can use to trigger a retry/repair path.
 * Fase 1: parse longgar (fence/prose/BOM/koma menggantung diperbaiki
 * deterministik) supaya JSON "hampir valid" tidak memicu retry LLM berbayar. */
export function parseAndValidate<T>(schema: z.ZodType<T, any, any>, rawText: string): T {
  const parsed = parseJsonLoose(rawText);
  if (!parsed.ok) {
    throw new Error(looseParseError(parsed, rawText));
  }
  const result = schema.safeParse(parsed.value);
  if (!result.success) {
    throw new Error(`Schema validation failed: ${result.error.message}`);
  }
  return result.data;
}
