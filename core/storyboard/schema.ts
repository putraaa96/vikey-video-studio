import { z } from "zod";
import { isHeroIconId } from "./hero-icons.js";
import { PROP_KINDS } from "./props.js";

/**
 * Storyboard v2 — kontrak data.
 *
 * Aliran: LLM mengisi `layout` (intent) → resolver mengisi `resolved` (koordinat)
 * → lint → approval → LOCKED. Remotion hanya membaca `resolved` + cue token.
 *
 * Semua objek .strict(): field yang salah ketik / dikarang LLM langsung ditolak.
 */

export const SCHEMA_VERSION = "2.0" as const;

/* ───────────── primitif ───────────── */

const Id = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,47}$/, "id: huruf kecil, angka, minus (maks 48 karakter)");

export const TokenIdSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*:t\d+$/, "tokenId harus berbentuk <voiceAssetId>:t<index>");

const Hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "warna hex 6 digit");

/** Warna = hex langsung ATAU nama token dari style bible (mis. "accent", "chatOut"). */
const ColorRef = z.union([Hex, z.string().regex(/^[a-z][a-zA-Z0-9]*$/, "nama token warna")]);

const TokenRef = z
  .object({
    tokenId: TokenIdSchema,
    offsetMs: z.number().int().min(-2000).max(2000).default(0),
  })
  .strict();

/* ───────────── gerak ───────────── */

export const MotionPreset = z.enum([
  "none",
  "fade",
  "slideFromBottom",
  "slideFromLeft",
  "slideFromRight",
  "tiltSettle", // masuk dari bawah 40px + miring 3°, expo-out
  "drawLine", // konektor menggambar diri
  "stampHit", // stempel menghantam + getar kecil
  "popIn",
  "pulse",
  "press",
  "glow",
  "alignLock", // dua kartu bergeser lalu terkunci sejajar
  "shake",
  // Fase 5 — katalog config/motion-presets.json
  "stagger",
  "maskReveal",
  "wordStagger",
  "underlineDraw",
  "lightSweep",
  "perspectiveTilt",
  "countUp",
  "wordPop",
  // Scene Composer — aksi perubahan keadaan pada elemen `prop` (core/storyboard/props.ts)
  "exit",
  "moveTo",
  "strike",
  "rise",
  "fall",
  "countTo",
  "tick",
  "skip",
  "send",
  "unread",
  "reply",
  "typing",
  "offline",
  "check",
  "fill",
  "empty",
  "stampOn",
  "mood",
]);

const MotionShape = {
  preset: MotionPreset,
  at: TokenRef,
  durationMs: z.number().int().min(0).max(3000).default(450),
  params: z.record(z.string(), z.number()).optional(),
};

/** Gerak masuk elemen. */
const Motion = z.object(MotionShape).strict();

/** Gerak tambahan setelah masuk. `target` = nama bagian di dalam elemen (mis. "ticks"). */
const Action = z.object({ ...MotionShape, target: z.string().max(32).optional() }).strict();

/* ───────────── layout ───────────── */

/** Intent dari LLM. Jika elemen punya parentId, zona/align dibaca relatif terhadap parent. */
const Layout = z
  .object({
    zone: z.enum(["upper", "middle", "lower", "full"]).optional(),
    align: z.enum(["left", "center", "right"]).default("center"),
    below: Id.optional(),
    rightOf: Id.optional(),
    widthPct: z.number().min(10).max(100).optional(),
    tiltDeg: z.number().min(-15).max(15).optional(),
    /** geser kanan (px) dari tepi aman untuk align "left"; memusatkan kelompok elemen */
    insetX: z.number().int().min(0).max(400).optional(),
    /** jarak `below` khusus (px), menggantikan bible.spacing.belowPx — dipakai pola scene untuk memadatkan adegan yang nyaris muat */
    gapPx: z.number().int().min(20).max(120).optional(),
  })
  .strict()
  .refine((value) => !(value.below && value.rightOf), {
    message: "layout hanya boleh memiliki salah satu dari below atau rightOf",
  })
  .refine((value) => Boolean(value.zone) !== Boolean(value.below || value.rightOf), {
    message: "layout tanpa anchor wajib memiliki zone; layout dengan anchor tidak boleh memiliki zone",
  });

/** Hasil resolver — yang disimpan, di-lock, dan dibaca Remotion. */
const Resolved = z
  .object({
    x: z.number(),
    y: z.number(),
    width: z.number().positive(),
    height: z.number().positive(),
    rotation: z.number().default(0),
    fontSize: z.number().positive().optional(),
    fontSizeAuthored: z.number().positive().optional(),
    lineCount: z.number().int().positive().optional(),
    textWidth: z.number().nonnegative().optional(),
    textHeight: z.number().nonnegative().optional(),
    /** hanya elemen `prop` dengan `travelTo`: geseran (px) dari posisi diam ke tujuan (dihitung resolver) */
    travel: z.object({ dx: z.number(), dy: z.number() }).strict().optional(),
    /** hanya untuk konektor: titik jalur */
    points: z.array(z.object({ x: z.number(), y: z.number() }).strict()).min(2).optional(),
    /** hanya elemen `screen`: geometri hasil resolver (viewport di dalam bingkai + region yang dipakai) */
    screen: z
      .object({
        assetWidth: z.number().int().positive(),
        assetHeight: z.number().int().positive(),
        device: z.enum(["phone", "laptop", "browser", "none"]),
        inner: z.object({ x: z.number(), y: z.number(), w: z.number().positive(), h: z.number().positive() }).strict(),
        regions: z.array(z.object({ id: z.string(), label: z.string(), x: z.number(), y: z.number(), w: z.number().positive(), h: z.number().positive() }).strict()),
      })
      .strict()
      .optional(),
    /** hanya caption variant "pages": halaman hasil resolver (dihitung dari token VO) */
    pages: z
      .array(
        z
          .object({
            text: z.string(),
            tokenIds: z.array(TokenIdSchema).min(1),
            startMs: z.number().int().min(0),
            endMs: z.number().int().min(0),
            lines: z.number().int().min(1),
          })
          .strict(),
      )
      .optional(),
  })
  .strict();

/* ───────────── elemen ───────────── */

const CommonShape = {
  id: Id,
  role: z.enum(["content", "decor", "background"]),
  /** struktur datar: anak menunjuk parent lewat id (hindari rekursi di schema) */
  parentId: Id.optional(),
  zIndex: z.number().int().min(0).max(100),
  assetId: z.string().min(1).max(120).optional(),
  opacity: z.number().min(0).max(1).default(1),
  enter: Motion,
  actions: z.array(Action).max(6).default([]),
  resolved: Resolved.optional(),
};

const PlacedShape = {
  ...CommonShape,
  layout: Layout,
  /** true = user menggeser manual; resolver tidak boleh menimpa `resolved` */
  layoutDetached: z.boolean().default(false),
};

const Accent = z.array(z.string().min(1)).max(4).default([]);

const Heading = z
  .object({
    ...PlacedShape,
    type: z.literal("heading"),
    text: z.string().min(1).max(80),
    accent: Accent,
    fontSize: z.number().int().min(32).max(160).default(110),
    color: ColorRef.default("ink"),
    maxLines: z.number().int().min(1).max(4).default(3),
    /** perataan teks di dalam kotaknya (kosong = kiri, perilaku lama) */
    textAlign: z.enum(["left", "center"]).optional(),
  })
  .strict();

/** Caption = potongan VO. Teksnya harus cocok dengan token beat (dicek lint). */
const Caption = z
  .object({
    ...PlacedShape,
    type: z.literal("caption"),
    startTokenId: TokenIdSchema,
    endTokenId: TokenIdSchema,
    accent: Accent,
    fontSize: z.number().int().min(32).max(80).default(44),
    /** bar = satu bar per beat (default, moodboard); pages = halaman 2–5 kata gaya TikTok */
    variant: z.enum(["bar", "pages"]).optional(),
    pages: z
      .object({
        maxWords: z.number().int().min(2).max(5).default(4),
        maxLines: z.number().int().min(1).max(2).default(2),
        /** highlight = kata yang diucapkan beraksen; none = tanpa sorotan. Heuristic alignment → none otomatis. */
        activeWord: z.enum(["highlight", "none"]).default("highlight"),
        keywordTokenId: TokenIdSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

const Text = z
  .object({
    ...PlacedShape,
    type: z.literal("text"),
    text: z.string().min(1).max(120),
    /** perataan teks (kosong = kiri, perilaku lama) */
    textAlign: z.enum(["left", "center"]).optional(),
    font: z.enum(["display", "mono"]).default("display"),
    fontSize: z.number().int().min(24).max(120).default(38),
    color: ColorRef.default("ink"),
    accent: Accent,
  })
  .strict();

const Tag = z
  .object({
    ...PlacedShape,
    type: z.literal("tag"),
    text: z.string().min(1).max(24),
    fontSize: z.number().int().min(20).max(48).default(30),
  })
  .strict();

const Card = z
  .object({
    ...PlacedShape,
    type: z.literal("card"),
    variant: z.enum(["default", "accent"]).default("default"),
    title: z.string().max(40).optional(),
    mono: z.array(z.string().max(48)).max(4).default([]),
    /** jumlah bar abu-abu (placeholder teks) */
    bars: z.number().int().min(0).max(8).default(0),
    /** perataan isi kartu (kosong = kiri); "center" juga memusatkan isi secara vertikal */
    textAlign: z.enum(["left", "center"]).optional(),
  })
  .strict();

const ChatWindow = z
  .object({
    ...PlacedShape,
    type: z.literal("chatWindow"),
    title: z.string().max(40),
    subtitle: z.string().max(24).optional(),
    avatarLetter: z.string().length(1).optional(),
    composerPlaceholder: z.string().max(24).default("Pesan"),
  })
  .strict();

const ChatBubble = z
  .object({
    ...PlacedShape,
    type: z.literal("chatBubble"),
    side: z.enum(["in", "out"]),
    kind: z.enum(["text", "video"]).default("text"),
    text: z.string().max(120).optional(),
    duration: z.string().max(8).optional(),
    time: z.string().max(8).optional(),
    ticks: z.boolean().default(false),
    color: ColorRef.optional(),
  })
  .strict();

const Button = z
  .object({
    ...PlacedShape,
    type: z.literal("button"),
    label: z.string().min(1).max(24),
    variant: z.enum(["primary", "pill", "icon"]).default("primary"),
    color: ColorRef.optional(),
  })
  .strict();

const Sticker = z
  .object({
    ...PlacedShape,
    type: z.literal("sticker"),
    variant: z.enum(["sticker", "stamp"]).default("sticker"),
    text: z.string().min(1).max(24),
    subtext: z.string().max(32).optional(),
    color: ColorRef.default("sticker"),
    rotationDeg: z.number().min(-20).max(20).default(0),
  })
  .strict();

/** Objek hero: ikon SVG besar (metafora visual). Ikon dari daftar tertutup hero-icons.ts. */
const Hero = z
  .object({
    ...PlacedShape,
    type: z.literal("hero"),
    icon: z.string().refine(isHeroIconId, "ikon hero tidak dikenal (harus id dari hero-icons.ts)"),
    /** sisi kotak ikon (px). Batas atas menjaga SVG tajam & tidak menutupi heading. */
    sizePx: z.number().int().min(160).max(760).default(480),
    color: ColorRef.default("ink"),
    /** gerak kecil berulang setelah masuk (transform saja): spin | bob | pulse */
    loop: z.enum(["none", "spin", "bob", "pulse"]).default("none"),
  })
  .strict();

/** Kata kunci kecil yang berganti mengikuti kata yang diucapkan (satu kata aktif sekaligus). */
const WordLabel = z
  .object({
    ...PlacedShape,
    type: z.literal("wordLabel"),
    words: z.array(z.object({ text: z.string().min(1).max(24), at: TokenIdSchema }).strict()).min(1).max(4),
    color: ColorRef.default("ink"),
  })
  .strict();

const Mascot = z
  .object({
    ...PlacedShape,
    type: z.literal("mascot"),
    assetId: z.string().min(1).max(120),
    state: z.enum(["idle", "talking", "pointing", "celebrate", "thinking"]).default("idle"),
    expression: z.string().max(40).optional(),
    pose: z.string().max(40).optional(),
  })
  .strict();

/** Aset layar (screenshot/mock UI) dalam bingkai perangkat; kamera memfokus region pada cue token. */
const Screen = z
  .object({
    ...PlacedShape,
    type: z.literal("screen"),
    assetId: z.string().min(1).max(120),
    device: z.enum(["phone", "laptop", "browser", "none"]).default("browser"),
    focus: z
      .array(z.object({ regionId: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/), at: TokenIdSchema, scale: z.number().min(1).max(3).optional() }).strict())
      .max(4)
      .default([]),
    callouts: z
      .array(z.object({ regionId: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/), text: z.string().min(1).max(28), at: TokenIdSchema }).strict())
      .max(3)
      .default([]),
  })
  .strict();

/** Grafik batang: tiap batang tumbuh pada cue token-nya. Nilai HARUS diucapkan di VO beat (lint). */
const BarChart = z
  .object({
    ...PlacedShape,
    type: z.literal("barChart"),
    title: z.string().max(40).optional(),
    unit: z.string().max(8).optional(),
    items: z
      .array(
        z
          .object({
            label: z.string().min(1).max(14),
            value: z.number().min(0).max(1_000_000_000),
            /** teks nilai di ujung batang; kosong = nilai + unit */
            display: z.string().max(14).optional(),
            at: TokenIdSchema,
          })
          .strict(),
      )
      .min(2)
      .max(5),
  })
  .strict();

/** Daftar centang: tiap butir tercentang pada cue token-nya. */
const Checklist = z
  .object({
    ...PlacedShape,
    type: z.literal("checklist"),
    title: z.string().max(40).optional(),
    items: z.array(z.object({ text: z.string().min(1).max(40), at: TokenIdSchema }).strict()).min(2).max(5),
  })
  .strict();

/**
 * Benda Scene Composer (pola `scene`): satu tipe, sub-jenis lewat `kind`. Kejadian pada benda
 * = `actions` (preset katalog); progres bagian dibaca komponen Prop.tsx lewat `target`.
 */
const Prop = z
  .object({
    ...PlacedShape,
    type: z.literal("prop"),
    kind: z.enum(PROP_KINDS),
    text: z.string().min(1).max(40).optional(),
    label: z.string().min(1).max(28).optional(),
    tone: z.enum(["neutral", "good", "bad"]).default("neutral"),
    /** hanya kind "icon": ikon dari daftar tertutup hero-icons.ts (mis. "ph:megaphone") */
    icon: z.string().refine(isHeroIconId, "ikon tidak dikenal (harus id dari hero-icons.ts)").optional(),
    rows: z.array(z.object({ label: z.string().min(1).max(24), value: z.string().min(1).max(16) }).strict()).max(4).default([]),
    messages: z.array(z.object({ side: z.enum(["in", "out"]), text: z.string().min(1).max(60) }).strict()).max(3).default([]),
    /** nilai per bagian bergerak (kunci = target aksi), mis. { tick: "15 menit", stampOn: "Checkout" } */
    values: z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9]{0,15}$/), z.string().min(1).max(40)).default({}),
    /** angka awal hitung (rise/fall setelah replace); kosong = tanpa hitung */
    countFrom: z.number().optional(),
    /** id elemen tujuan aksi moveTo; resolver mengisi `resolved.travel` */
    travelTo: Id.optional(),
  })
  .strict();

/** Konektor menunjuk elemen lain; resolver menghitung `resolved.points`. */
const Connector = z
  .object({
    ...CommonShape,
    type: z.literal("connector"),
    from: z.object({ id: Id, anchor: z.enum(["top", "bottom", "left", "right", "center"]) }).strict(),
    to: z.object({ id: Id, anchor: z.enum(["top", "bottom", "left", "right", "center"]) }).strict(),
    shape: z.enum(["straight", "elbow", "curve"]).default("elbow"),
    color: ColorRef.default("accent"),
    widthPx: z.number().min(2).max(16).default(6),
  })
  .strict();

export const ElementSchema = z.discriminatedUnion("type", [
  Heading,
  Caption,
  Text,
  Tag,
  Card,
  ChatWindow,
  ChatBubble,
  Button,
  Sticker,
  Mascot,
  Hero,
  WordLabel,
  BarChart,
  Checklist,
  Screen,
  Prop,
  Connector,
]);

/* ───────────── storyboard (satu beat) ───────────── */

const Canvas = z
  .object({
    width: z.literal(1080),
    height: z.literal(1920),
    fps: z.number().int().min(24).max(60),
  })
  .strict();

/** Hasil tahap "konsep" (sebelum komposisi): kenapa visual ini menjelaskan kalimatnya. */
const Concept = z
  .object({
    noun: z.string().max(60),
    verb: z.string().max(60).optional(),
    metaphor: z.string().max(200),
    keywordTokenId: TokenIdSchema.optional(),
  })
  .strict();

export const StoryboardSchema = z
  .object({
    version: z.literal(SCHEMA_VERSION),
    sceneId: Id,
    voiceAssetId: z.string().regex(/^[a-z0-9]+$/),
    /** "<id>@<version>" dari style bible */
    styleBibleId: z.string(),
    canvas: Canvas,
    beat: z
      .object({
        index: z.number().int().min(1),
        label: z.string().max(60).optional(),
        startTokenId: TokenIdSchema,
        endTokenId: TokenIdSchema,
        vo: z.string().min(1),
      })
      .strict(),
    concept: Concept.optional(),
    background: z
      .object({
        color: ColorRef,
        pattern: z.enum(["dots", "none"]).default("dots"),
        driftPct: z.number().min(0).max(10).default(2),
      })
      .strict(),
    transitionOut: z
      .object({ preset: z.enum(["fade", "none"]), durationMs: z.number().int().min(0).max(1000) })
      .strict()
      .optional(),
    elements: z.array(ElementSchema).min(1).max(30),
  })
  .strict();

/* ───────────── style bible & voice asset ───────────── */

export const StyleBibleSchema = z
  .object({
    id: z.string(),
    version: z.string(),
    canvas: Canvas,
    safe: z
      .object({ top: z.number(), bottom: z.number(), left: z.number(), right: z.number() })
      .strict(),
    verification: z.object({ safeArea: z.enum(["unverified", "verified"]) }).strict().optional(),
    zones: z.record(z.enum(["upper", "middle", "lower", "full"]), z.object({ y: z.number(), height: z.number().positive() }).strict()).optional(),
    colors: z.record(z.string(), Hex),
    fonts: z.record(
      z.string(),
      z.object({ family: z.string(), weight: z.number().int(), file: z.string().optional(), sha256: z.string().optional() }).strict(),
    ),
    type: z.record(z.string(), z.number()),
    motion: z.record(z.string(), z.unknown()),
    rules: z
      .object({
        maxStickersPerBeat: z.number().int(),
        maxElementsPerBeat: z.number().int(),
        minContentFontPx: z.number().int(),
      })
      .strict(),
    spacing: z.object({
      belowPx: z.number().nonnegative(),
      rightOfPx: z.number().nonnegative(),
      captionAfterAnchorPx: z.number().nonnegative(),
      captionAfterAnchorMinPx: z.number().nonnegative(),
      parentPaddingPx: z.number().nonnegative(),
      cardInnerPaddingPx: z.number().nonnegative(),
    }).strict().optional(),
    /** token yang nilainya asumsi (tidak tertulis eksplisit di moodboard) */
    assumed: z.array(z.string()).default([]),
  })
  .strict();

export const VoiceAssetSchema = z
  .object({
    voiceAssetId: z.string(),
    synthetic: z.boolean().optional(),
    tokens: z
      .array(
        z
          .object({
            tokenId: TokenIdSchema,
            index: z.number().int().min(0),
            text: z.string(),
            startMs: z.number().int().min(0),
            endMs: z.number().int().min(0),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export type Storyboard = z.infer<typeof StoryboardSchema>;
export type Element = z.infer<typeof ElementSchema>;
export type StyleBible = z.infer<typeof StyleBibleSchema>;
export type VoiceAsset = z.infer<typeof VoiceAssetSchema>;
