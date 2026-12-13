import { z } from "zod";

// ---------------------------------------------------------------------------
// PROMPT-v2 Fase 2 — satu sumber skema zod untuk SEMUA props template motion.
// Diimpor identik oleh backend (root workspace, tsx/tsc NodeNext lewat
// `../remotion/src/templates/schema.js`) DAN oleh Remotion (webpack, import
// tanpa ekstensi). LLM tidak pernah menghasilkan layout bebas: ia memilih
// template + mengisi props di sini, dan props luar daftar DITOLAK (.strict()).
// Aturan §4.2: angka/teks harus datang dari brief/naskah; skema hanya
// memvalidasi bentuk, bukan kebenaran data.
// ---------------------------------------------------------------------------

/** Naikkan bila bentuk props berubah supaya cache render per-scene (§2.3,
 * hash props + versi template + fps/resolusi/skala) basi secara eksplisit.
 * v2 (Fase 3): + `mascot` pada spec (on/off), + `actionCue` di phone_mock. */
export const MOTION_SCHEMA_VERSION = 2;

export const MOTION_TEMPLATE_IDS = [
  "kinetic_text",
  "phone_mock",
  "ui_cards",
  "checklist",
  "cta_card",
  "before_after",
  "stat_counter",
] as const;

export const MotionTemplateIdSchema = z.enum(MOTION_TEMPLATE_IDS);
export type MotionTemplateId = z.infer<typeof MotionTemplateIdSchema>;

export const MotionThemeNameSchema = z.enum(["light", "accent", "dark"]);
export type MotionThemeName = z.infer<typeof MotionThemeNameSchema>;

/** Pose & ekspresi maskot bawaan (dipakai penuh di Fase 3). */
export const MotionPoseSchema = z.enum(["idle", "wave", "point", "thumbsup", "think"]);
export type MotionPose = z.infer<typeof MotionPoseSchema>;

export const MotionExpressionSchema = z.enum(["neutral", "happy", "surprised"]);
export type MotionExpression = z.infer<typeof MotionExpressionSchema>;

// ---------------------------------------------------------------------------
// Props per template — semua .strict() (props liar ditolak).
// ---------------------------------------------------------------------------

/** Scene hook: teks kinetik, kata `emphasis` tampil serif miring + aksen. */
export const KineticTextPropsSchema = z
  .object({
    text: z.string().min(1).max(280),
    emphasis: z.array(z.string().min(1).max(40)).max(8).default([]),
  })
  .strict();
export type KineticTextProps = z.infer<typeof KineticTextPropsSchema>;

/** Scene demo: bingkai HP berisi layar UI sederhana + tombol aksi. */
export const PhoneMockPropsSchema = z
  .object({
    header: z.string().min(1).max(40),
    subheader: z.string().max(60).optional(),
    rows: z
      .array(
        z
          .object({
            title: z.string().min(1).max(40),
            tag: z.string().max(12).optional(),
          })
          .strict(),
      )
      .min(2)
      .max(4),
    actionLabel: z.string().min(1).max(24),
    // Frasa pemicu pergerakan kursor ke tombol; tidak ada -> fallback
    // proporsional pada rentang suara (Fase 3).
    actionCue: z.string().min(1).max(80).optional(),
  })
  .strict();
export type PhoneMockProps = z.infer<typeof PhoneMockPropsSchema>;

/** Scene manfaat: 1-3 kartu gaya dashboard + HudLabel. */
export const UiCardsPropsSchema = z
  .object({
    cards: z
      .array(
        z
          .object({
            hud: z.string().max(24).optional(),
            title: z.string().min(1).max(40),
            items: z.array(z.string().min(1).max(60)).max(4).default([]),
            // HANYA diisi dari brief/naskah (§4.2); template tidak mengarang angka.
            bigNumber: z.string().max(12).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(3),
  })
  .strict();
export type UiCardsProps = z.infer<typeof UiCardsPropsSchema>;

/** Scene poin-poin: item tercentang bertahap sesuai cue. */
export const ChecklistPropsSchema = z
  .object({
    title: z.string().max(60).optional(),
    items: z
      .array(
        z
          .object({
            text: z.string().min(1).max(60),
            // Frasa pemicu di narasi; tidak ketemu -> fallback + cueMissing (Fase 3).
            cue: z.string().min(1).max(80).optional(),
          })
          .strict(),
      )
      .min(2)
      .max(5),
    actionLabel: z.string().min(1).max(24).default("Simpan"),
  })
  .strict();
export type ChecklistProps = z.infer<typeof ChecklistPropsSchema>;

/** Penutup: wordmark brand + tagline + CTA dari brief. */
export const CtaCardPropsSchema = z
  .object({
    brandName: z.string().min(1).max(30),
    tagline: z.string().max(80).optional(),
    points: z.array(z.string().min(1).max(60)).max(3).default([]),
    // CTA dari brief/script bisa sampai ~115 char (defaultCtaFromTopic) —
    // dilarang dipotong diam-diam oleh template.
    ctaText: z.string().min(1).max(120),
  })
  .strict();
export type CtaCardProps = z.infer<typeof CtaCardPropsSchema>;

// Template opsional (Fase 3: kerangka; skema bentuknya sudah dikunci di sini).

export const BeforeAfterPropsSchema = z
  .object({
    beforeLabel: z.string().max(24).default("Sebelum"),
    afterLabel: z.string().max(24).default("Sesudah"),
    beforeText: z.string().min(1).max(80),
    afterText: z.string().min(1).max(80),
  })
  .strict();
export type BeforeAfterProps = z.infer<typeof BeforeAfterPropsSchema>;

export const StatCounterPropsSchema = z
  .object({
    value: z.string().min(1).max(12),
    label: z.string().min(1).max(40),
    suffix: z.string().max(6).optional(),
  })
  .strict();
export type StatCounterProps = z.infer<typeof StatCounterPropsSchema>;

// ---------------------------------------------------------------------------
// Spec satu scene motion: template + props (union tertutup per template)
// + tema + slot maskot. Diembed opsional pada TimelineScene.motion (Fase 3).
// ---------------------------------------------------------------------------

const Variant = <Id extends MotionTemplateId, P extends z.ZodTypeAny>(id: Id, props: P) =>
  z
    .object({
      template: z.literal(id),
      props,
      theme: MotionThemeNameSchema.default("light"),
      mascotPose: MotionPoseSchema.optional(),
      mascotExpression: MotionExpressionSchema.optional(),
      // Fase 3 (§4.4): "off" -> maskot tidak dirender; default (on) memakai
      // DefaultMascot / aset pemilik bila manifest tersedia.
      mascot: z.boolean().default(true),
    })
    .strict();

export const MotionSpecSchema = z.discriminatedUnion("template", [
  Variant("kinetic_text", KineticTextPropsSchema),
  Variant("phone_mock", PhoneMockPropsSchema),
  Variant("ui_cards", UiCardsPropsSchema),
  Variant("checklist", ChecklistPropsSchema),
  Variant("cta_card", CtaCardPropsSchema),
  Variant("before_after", BeforeAfterPropsSchema),
  Variant("stat_counter", StatCounterPropsSchema),
]);
export type MotionSpec = z.infer<typeof MotionSpecSchema>;

/**Validasi cepat dari backend (production agent v4, Fase 3) & runtime Remotion. */
export function parseMotionSpec(raw: unknown): MotionSpec | null {
  const r = MotionSpecSchema.safeParse(raw);
  return r.success ? r.data : null;
}
