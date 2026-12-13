import { z } from "zod";
import { firstNumberIn, voiceMentionsNumber } from "./number-words.js";
import { HERO_ICONS, isHeroIconId } from "./hero-icons.js";
import { candidateIconNames } from "./metaphors.js";
import { SceneSlotsSchema, buildSceneElements, sceneIntegrityIssue } from "./scene.js";

/** Nama ikon hero tanpa prefiks vendor ("magnet", "rocket-launch") — daftar tertutup untuk LLM. */
export const HERO_ICON_NAMES_FOR_PROMPT: string[] = Object.keys(HERO_ICONS).map((k) => k.slice(3));

/**
 * Katalog POLA SCENE (Fase 5).
 *
 * LLM tidak lagi menyusun elemen lepas. Ia memilih satu pola yang
 * *menjelaskan* isi kalimat (chat, perbandingan, alur, serah-terima, CTA, …)
 * dan mengisi slot teks. Program (buildPattern) yang membuat elemen intent:
 * id, zIndex, layout, preset gerak, dan cue token. Semua pola dirancang dari
 * 9 beat golden "Bongkar Video Bot" dan lolos resolver+lint.
 *
 * LLM tidak pernah menulis: tokenId elemen, koordinat, preset, warna, ukuran.
 */

export type PatternToken = { tokenId: string; /** teks kata (untuk menaruh cue butir pada kata yang disebut) */ text?: string };
export type IntentElement = Record<string, unknown>;

const Short = (n: number) => z.string().min(1).max(n);
/** Fase 8 (live): model kadang mengirim string tunggal untuk list — coerse deterministik agar tidak memicu retry LLM berbayar. */
const asList = (v: unknown): unknown => {
  if (typeof v === "string") { const s = v.trim(); return s ? [s] : []; }
  if (v === null || v === undefined) return [];
  return v;
};
/** Teks hiasan yang sedikit kepanjangan dipotong di batas kata (bukan ditolak → tidak memicu retry LLM berbayar). */
const clipWords = (max: number) => (v: unknown): unknown => {
  if (typeof v !== "string" || v.length <= max) return v;
  const cut = v.slice(0, max + 1).replace(/\s+\S*$/, "").trim();
  return cut || v.slice(0, max);
};
/** Hiasan opsional (jam bubble): terlalu panjang -> dibuang, bukan menggagalkan beat ("besok siang", T6 2026-10-14). */
const dropIfLonger = (max: number) => (v: unknown): unknown => (typeof v === "string" && v.trim().length > max ? undefined : v);
const Accent = z.preprocess(asList, z.array(Short(24)).max(2).default([]));
const Heading = z.object({ text: Short(40), accent: Accent }).strict();
const Mono = z.preprocess(asList, z.array(Short(36)).max(3).default([]));

export const PATTERN_IDS = ["chat-demo", "compare-cards", "step-strip", "flow-cards", "handoff", "cta", "statement", "data-bars", "checklist", "screen-demo", "icon-scene", "scene"] as const;
export type PatternId = (typeof PATTERN_IDS)[number];

export const PATTERNS = {
  "chat-demo": {
    description: "Seseorang berinteraksi dengan bot/aplikasi lewat chat: kirim pesan, kirim video, bot membalas, tombol ditekan.",
    useWhen: "kalimat menyebut mengirim, membalas, memulai, menekan tombol, atau 'di <aplikasi chat>'",
    slots: z.object({
      heading: Heading,
      chat: z.object({ title: Short(28), subtitle: z.preprocess(clipWords(16), Short(16)).optional() }).strict(),
      messages: z.array(z.union([
        z.object({ side: z.enum(["in", "out"]), text: Short(70), time: z.preprocess(dropIfLonger(8), Short(8).optional()) }).strict(),
        z.object({ side: z.enum(["in", "out"]), video: Short(8), time: z.preprocess(dropIfLonger(8), Short(8).optional()) }).strict(),
      ])).min(1).max(2),
      button: Short(18).optional(),
    }).strict(),
  },
  "compare-cards": {
    description: "Dua kartu berdampingan: A vs B, sebelum/sesudah, referensi/hasil, klaim/fakta. Opsional garis penghubung dan stempel/stiker.",
    useWhen: "kalimat membandingkan, membedakan, menyebut meleset/mendekati, atau dua hal yang berhubungan",
    slots: z.object({
      heading: Heading,
      left: z.object({ title: Short(20), mono: Mono, bars: z.number().int().min(0).max(6).default(4) }).strict(),
      right: z.object({ title: Short(20), mono: Mono, bars: z.number().int().min(0).max(6).default(4), emphasis: z.boolean().default(false) }).strict(),
      link: z.boolean().default(false),
      stamp: z.object({ text: Short(20), subtext: Short(28).optional(), tone: z.enum(["ok", "note"]).default("note") }).strict().optional(),
    }).strict(),
  },
  "step-strip": {
    description: "Beberapa potongan/langkah berurutan yang menyatu ke satu hasil (video dipecah jadi segmen, daftar langkah).",
    useWhen: "kalimat menyebut dipecah, per bagian, segmen, tahap, daftar langkah",
    slots: z.object({
      heading: Heading,
      steps: z.array(Short(4)).min(2).max(4),
      result: z.object({ title: Short(20), mono: Mono }).strict(),
    }).strict(),
  },
  "flow-cards": {
    description: "Dua atau tiga kartu bertingkat yang dihubungkan garis: input → proses → output.",
    useWhen: "kalimat menyebut memilih, memproses, menghasilkan, alur dari A ke B ke C",
    slots: z.object({
      heading: Heading,
      nodes: z.array(z.object({ title: Short(20), mono: Mono }).strict()).min(2).max(3),
    }).strict(),
  },
  handoff: {
    description: "Sesuatu dipindahkan dari satu tempat ke tempat lain: kartu sumber terbang ke kartu tujuan, dengan tip di atas.",
    useWhen: "kalimat menyebut pindahin, tempel, salin, bawa ke, upload ke",
    slots: z.object({
      heading: Heading,
      tip: Short(24),
      target: z.object({ title: Short(20), mono: Mono }).strict(),
      source: z.object({ title: Short(20), mono: Mono }).strict(),
    }).strict(),
  },
  cta: {
    description: "Ajakan bertindak: nama akun (HANYA bila diberikan; jangan mengarang), tombol besar, teks kecil. Semua rata tengah.",
    useWhen: "beat penutup: coba sekarang, daftar, ikuti, kunjungi",
    slots: z.object({
      heading: Heading,
      handle: Short(24).optional(),
      button: Short(24),
      disclaimer: Short(70).optional(),
    }).strict(),
  },
  statement: {
    description: "Pernyataan umum tanpa objek konkret: judul, satu kartu inti, stiker opsional. Pola cadangan.",
    useWhen: "hanya bila tidak ada pola lain yang cocok",
    slots: z.object({
      heading: Heading,
      card: z.object({ title: Short(24), mono: Mono }).strict(),
      sticker: z.object({ text: Short(20), subtext: Short(28).optional(), variant: z.enum(["sticker", "stamp"]).default("sticker") }).strict().optional(),
      /** angka besar yang dihitung naik (mis. "939 token"); wajib mengandung digit */
      stat: Short(24).optional(),
    }).strict(),
  },
  "icon-scene": {
    description: "Adegan ikon garis tipis (1-3 ikon) yang tersusun bertahap mengikuti kata yang diucapkan, dengan satu kata kunci kecil; tanpa judul dan kartu. Ikon dipilih dari daftar tertutup.",
    useWhen: "beat abstrak, emosional, atau situasi sehari-hari/metafora tanpa UI, angka inti, perbandingan, atau langkah yang bisa diperagakan; JANGAN dipakai untuk beat dengan angka inti, tool nyata, atau chat",
    slots: z.object({
      layers: z.array(z.object({
        /** nama ikon dari daftar tertutup (mis. "magnet", "heart-break") */
        icon: z.string().refine((n) => isHeroIconId(`ph:${n}`), "ikon tidak ada di daftar tertutup"),
        /** kata dari VO yang memunculkan ikon ini (urut sesuai VO) */
        word: Short(24),
        /** kata kunci kecil di bawah saat ikon ini muncul (opsional) */
        label: Short(20).optional(),
        /** true = elemen masalah/penolakan (diberi warna aksen) */
        problem: z.boolean().default(false),
        loop: z.enum(["none", "spin", "bob", "pulse"]).default("none"),
      }).strict()).min(1).max(3),
    }).strict(),
  },
  "data-bars": {
    description: "Angka dibandingkan sebagai batang yang tumbuh berurutan (2–5 nilai): sebelum/sesudah, per periode, per pilihan.",
    useWhen: "kalimat menyebut BEBERAPA angka/persen/jumlah yang dibandingkan; setiap angka harus diucapkan di kalimat",
    slots: z.object({
      heading: Heading,
      unit: Short(8).optional(),
      bars: z.array(z.object({ label: Short(14), value: z.number().min(0).max(1_000_000_000), display: Short(14).optional() }).strict()).min(2).max(5),
    }).strict(),
  },
  "screen-demo": {
    description: "Menampilkan aset layar NYATA (screenshot dashboard/aplikasi) dalam bingkai perangkat; kamera memperbesar bagian yang sedang disebut dan callout menandai fitur.",
    useWhen: "kalimat menyebut tool/fitur/menu yang ADA di daftar aset (mis. dashboard iklan); jangan dipakai bila tidak ada aset relevan",
    slots: z.object({
      heading: Heading,
      /** WAJIB salah satu id dari daftar ASET yang diberikan */
      assetId: Short(60),
      /** bagian (regionId dari aset) yang diperbesar berurutan sesuai kalimat; 0-3 */
      focus: z.array(z.object({ region: Short(32), word: Short(24).optional() }).strict()).max(3).default([]),
      /** label singkat pada bagian aset; 0-2 */
      callouts: z.array(z.object({ region: Short(32), text: Short(28) }).strict()).max(2).default([]),
    }).strict(),
  },
  scene: {
    description: "Adegan rakitan BENDA + KEJADIAN (Scene Composer): harga dicoret lalu naik, chat tak dibalas sementara waktu berjalan, pembeli pindah ke toko sebelah. Tiap kejadian terjadi saat katanya diucapkan.",
    useWhen: "kalimat menceritakan PERUBAHAN KEADAAN atau sebab-akibat (naik/turun/jadi, menunggu lalu pergi, diganti, pindah) yang tidak bisa diperagakan pola lain",
    slots: SceneSlotsSchema,
  },
  checklist: {
    description: "Daftar 2–5 butir yang dicentang berurutan saat disebut: syarat, manfaat, fitur, langkah singkat.",
    useWhen: "kalimat menyebut beberapa hal sekaligus (syarat, manfaat, fitur) tanpa urutan waktu yang kuat",
    slots: z.object({
      heading: Heading,
      items: z.array(Short(40)).min(2).max(5),
    }).strict(),
  },
} as const;

export const PatternChoiceSchema = z.discriminatedUnion("pattern", [
  z.object({ pattern: z.literal("chat-demo"), slots: PATTERNS["chat-demo"].slots }).strict(),
  z.object({ pattern: z.literal("compare-cards"), slots: PATTERNS["compare-cards"].slots }).strict(),
  z.object({ pattern: z.literal("step-strip"), slots: PATTERNS["step-strip"].slots }).strict(),
  z.object({ pattern: z.literal("flow-cards"), slots: PATTERNS["flow-cards"].slots }).strict(),
  z.object({ pattern: z.literal("handoff"), slots: PATTERNS.handoff.slots }).strict(),
  z.object({ pattern: z.literal("cta"), slots: PATTERNS.cta.slots }).strict(),
  z.object({ pattern: z.literal("statement"), slots: PATTERNS.statement.slots }).strict(),
  z.object({ pattern: z.literal("data-bars"), slots: PATTERNS["data-bars"].slots }).strict(),
  z.object({ pattern: z.literal("checklist"), slots: PATTERNS.checklist.slots }).strict(),
  z.object({ pattern: z.literal("screen-demo"), slots: PATTERNS["screen-demo"].slots }).strict(),
  z.object({ pattern: z.literal("icon-scene"), slots: PATTERNS["icon-scene"].slots }).strict(),
  z.object({ pattern: z.literal("scene"), slots: PATTERNS.scene.slots }).strict(),
]);
export type PatternChoice = z.infer<typeof PatternChoiceSchema>;

/* ───────────── builder ───────────── */

const TILT = { fromY: 40, tiltDeg: 3 };

export type BuildContext = {
  tokens: PatternToken[];
  /** token kata kunci dari concept (untuk stempel/stiker); default: tengah beat */
  keywordTokenId?: string;
  /** label tag kecil kiri-bawah (mis. nama produk); kosong = tanpa tag */
  tagText?: string;
  /** metadata aset layar yang boleh dipakai pola screen-demo */
  assets?: Record<string, { device: string; regions: Array<{ id: string; label: string }> }>;
  /** gaya caption: bar (default, bar gelap di bawah konten) | pages (halaman 2–5 kata di band tetap) */
  captionMode?: "bar" | "pages";
  /** objek hero (ikon SVG besar) dari resolver visual; saat ini dipakai pola statement */
  hero?: { icon: string; sizePx?: number };
};

export function buildPattern(choice: PatternChoice, ctx: BuildContext): IntentElement[] {
  const n = ctx.tokens.length;
  if (!n) throw new Error("buildPattern: beat tanpa token");
  const cue = (f: number) => ctx.tokens[Math.min(n - 1, Math.max(0, Math.round(f * (n - 1))))].tokenId;
  const keyword = ctx.keywordTokenId ?? cue(0.5);
  const first = ctx.tokens[0].tokenId, last = ctx.tokens[n - 1].tokenId;
  const at = (tokenId: string, offsetMs = 0) => ({ tokenId, ...(offsetMs ? { offsetMs } : {}) });

  const els: IntentElement[] = [];
  const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  /** token yang menyebut salah satu kata (urut dari awal beat); kosong → posisi relatif */
  const tokenFor = (words: string[], fallbackFrac: number): string => {
    const wanted = words.map(norm).filter(Boolean);
    const hit = ctx.tokens.find((t) => t.text && wanted.some((w) => norm(t.text!) === w || (w.length >= 5 && norm(t.text!).startsWith(w.slice(0, 5)))));
    return hit ? hit.tokenId : cue(fallbackFrac);
  };
  const numberCandidates = (v: number): string[] => [String(v)];
  const headingAccent = (h: { text: string; accent: string[] }) => h.accent.filter((a) => h.text.toLowerCase().includes(a.toLowerCase()));
  const heading = (h: { text: string; accent: string[] }, mode: "words" | "mask" = "words", centered = false): IntentElement => {
    const accent = headingAccent(h);
    const useWords = mode === "words" && h.text.trim().split(/\s+/).length <= 5;
    return {
      type: "heading", id: "title", role: "content", zIndex: 10, layout: { zone: "upper", align: centered ? "center" : "left" }, ...(centered ? { textAlign: "center" } : {}), text: h.text, accent,
      enter: useWords ? { preset: "wordStagger", durationMs: 620, at: at(first) } : { preset: "maskReveal", durationMs: 1050, at: at(first) },
      ...(accent.length ? { actions: [{ preset: "underlineDraw", durationMs: 1350, at: at(cue(0.3)) }] } : {}),
    };
  };
  const card = (id: string, z: number, layout: Record<string, unknown>, extra: Record<string, unknown>, tokenId: string, offsetMs = 0, preset: "tiltSettle" | "stagger" | "maskReveal" | "perspectiveTilt" = "tiltSettle"): IntentElement => {
    const enter = preset === "tiltSettle" ? { preset, durationMs: 450, at: at(tokenId, offsetMs), params: TILT }
      : preset === "stagger" ? { preset, durationMs: 550, at: at(tokenId, offsetMs) }
      : preset === "maskReveal" ? { preset, durationMs: 1050, at: at(tokenId, offsetMs) }
      : { preset, durationMs: 450, at: at(tokenId, offsetMs) };
    return { type: "card", id, role: "content", zIndex: z, layout, variant: "default", enter, ...extra };
  };
  const connector = (id: string, from: [string, string], to: [string, string], tokenId: string, shape = "elbow"): IntentElement =>
    ({ type: "connector", id, role: "content", zIndex: 15, from: { id: from[0], anchor: from[1] }, to: { id: to[0], anchor: to[1] }, shape, color: "accent", widthPx: 6, enter: { preset: "drawLine", durationMs: 500, at: at(tokenId) } });
  const caption = (below: string, accent: string[]): IntentElement => ctx.captionMode === "pages"
    ? { type: "caption", id: "caption", role: "content", zIndex: 45, layout: { align: "center", zone: "lower" }, accent: [], startTokenId: first, endTokenId: last, variant: "pages", fontSize: 64, pages: { maxWords: 4, maxLines: 2, activeWord: "highlight", keywordTokenId: keyword }, enter: { preset: "fade", durationMs: 200, at: at(first) } }
    : ({ type: "caption", id: "caption", role: "content", zIndex: 45, layout: { align: "center", below }, accent, startTokenId: first, endTokenId: last, enter: { preset: "fade", durationMs: 300, at: at(first) }, ...(n >= 3 ? { actions: [{ preset: "wordPop", durationMs: 160, at: at(first) }] } : {}) });
  const tag = (): IntentElement[] => ctx.tagText
    ? [{ type: "tag", id: "tag", role: "decor", zIndex: 5, layout: { zone: "lower", align: "left" }, text: ctx.tagText, enter: { preset: "fade", durationMs: 300, at: at(first) } }]
    : [];

  switch (choice.pattern) {
    case "chat-demo": {
      const s = choice.slots;
      els.push(heading(s.heading));
      els.push({ type: "chatWindow", id: "chat", role: "content", zIndex: 20, layout: { align: "center", below: "title" }, title: s.chat.title, ...(s.chat.subtitle ? { subtitle: s.chat.subtitle } : {}), avatarLetter: s.chat.title.slice(0, 1).toUpperCase(), composerPlaceholder: "Pesan", enter: { preset: "maskReveal", durationMs: 1050, at: at(first, 100) } });
      let prev: string | undefined;
      // Jendela chat 780px: pesan video (330px) + tombol tidak muat bersama pesan kedua.
      const hasVideo = s.messages.some((m) => "video" in m);
      const messages = s.button && hasVideo ? s.messages.slice(0, 1) : s.messages;
      messages.forEach((m, i) => {
        const id = `msg-${i + 1}`;
        const layout = prev ? { align: m.side === "out" ? "right" : "left", below: prev, widthPct: "video" in m ? 48 : 75 } : { zone: "upper", align: m.side === "out" ? "right" : "left", widthPct: "video" in m ? 48 : 60 };
        els.push({ type: "chatBubble", id, role: "content", parentId: "chat", zIndex: 30 + i, layout, side: m.side, kind: "video" in m ? "video" : "text", ...("video" in m ? { duration: m.video } : { text: m.text }), ...(m.time ? { time: m.time, ticks: m.side === "out" } : {}), color: m.side === "out" ? "chatOut" : "paper", enter: { preset: m.side === "out" ? "slideFromRight" : "popIn", durationMs: 350, at: at(cue(0.2 + i * 0.25)) } });
        prev = id;
      });
      if (s.button) els.push({ type: "button", id: "btn", role: "content", parentId: "chat", zIndex: 40, layout: { zone: "lower", align: "center", widthPct: 55 }, label: s.button, variant: "primary", color: "chat", enter: { preset: "fade", durationMs: 250, at: at(cue(0.7)) }, actions: [{ preset: "pulse", durationMs: 600, at: at(cue(0.85)) }, { preset: "lightSweep", durationMs: 1500, at: at(cue(0.8)) }] });
      els.push(caption("chat", []));
      break;
    }
    case "compare-cards": {
      const s = choice.slots;
      els.push(heading(s.heading, "mask"));
      els.push(card("card-left", 20, { align: "left", below: "title", widthPct: 46 }, { title: s.left.title, mono: s.left.mono, bars: s.left.bars }, cue(0.1), 0, "stagger"));
      els.push(card("card-right", 21, { align: "right", rightOf: "card-left", widthPct: 44 }, { title: s.right.title, mono: s.right.mono, bars: s.right.bars, variant: s.right.emphasis ? "accent" : "default" }, cue(0.1), 150, "stagger"));
      if (s.link) els.push(connector("conn", ["card-left", "right"], ["card-right", "left"], cue(0.5), "straight"));
      let anchor = "card-left";
      if (s.stamp) {
        const ok = s.stamp.tone === "ok";
        els.push({ type: "sticker", id: "stamp", role: "content", zIndex: 40, layout: { align: "center", below: "card-left", tiltDeg: -5 }, variant: ok ? "stamp" : "sticker", text: s.stamp.text, ...(s.stamp.subtext ? { subtext: s.stamp.subtext } : {}), color: ok ? "ok" : "sticker", rotationDeg: -5, enter: { preset: ok ? "stampHit" : "popIn", durationMs: 300, at: at(keyword) } });
        anchor = "stamp";
      }
      els.push(caption(anchor, []));
      break;
    }
    case "step-strip": {
      const s = choice.slots;
      els.push(heading(s.heading));
      s.steps.forEach((label, i) => {
        els.push(card(`step-${i + 1}`, 20 + i, i === 0 ? { align: "left", below: "title", widthPct: 20 } : { align: "left", rightOf: `step-${i}`, widthPct: 20 }, { title: label, bars: 2 }, cue(0.1 + (0.5 * i) / Math.max(1, s.steps.length - 1)), 0, "stagger"));
      });
      els.push(card("result", 30, { align: "left", below: "step-1", widthPct: 60 }, { title: s.result.title, mono: s.result.mono.slice(0, 1), variant: "accent" }, cue(0.8), 150));
      els.push(connector("conn", ["step-1", "bottom"], ["result", "top"], cue(0.8)));
      els.push(caption("result", []));
      break;
    }
    case "flow-cards": {
      const s = choice.slots;
      els.push(heading(s.heading, "mask"));
      const aligns = ["left", "right", "left"];
      s.nodes.forEach((node, i) => {
        els.push(card(`node-${i + 1}`, 20 + i, { align: aligns[i], below: i === 0 ? "title" : `node-${i}`, widthPct: 59 }, { title: node.title, mono: node.mono.slice(0, s.nodes.length > 2 ? 1 : 2) }, cue(0.1 + (0.6 * i) / s.nodes.length), 0, i === s.nodes.length - 1 && s.nodes.length >= 3 ? "perspectiveTilt" : "stagger"));
        if (i > 0) els.push(connector(`conn-${i}`, [`node-${i}`, "bottom"], [`node-${i + 1}`, "top"], cue(0.1 + (0.6 * i) / s.nodes.length)));
      });
      els.push(caption(`node-${s.nodes.length}`, []));
      break;
    }
    case "handoff": {
      const s = choice.slots;
      els.push(heading(s.heading));
      els.push({ type: "sticker", id: "tip", role: "content", zIndex: 40, layout: { align: "center", below: "title", widthPct: 70, tiltDeg: -2 }, variant: "sticker", text: s.tip, color: "sticker", rotationDeg: -2, enter: { preset: "popIn", durationMs: 250, at: at(first) } });
      els.push(card("target", 20, { align: "center", below: "tip" }, { title: s.target.title, mono: s.target.mono.slice(0, 1) }, cue(0.5), 0, "maskReveal"));
      els.push(card("source", 22, { align: "center", below: "target", widthPct: 60 }, { title: s.source.title, mono: s.source.mono.slice(0, 1), variant: "accent" }, cue(0.4)));
      els.push(connector("conn", ["source", "top"], ["target", "bottom"], cue(0.7), "straight"));
      els.push(caption("source", []));
      break;
    }
    case "cta": {
      const s = choice.slots;
      els.push(heading(s.heading, "mask", true));
      // kartu nama akun hanya bila diberikan (tidak pernah dikarang); semua rata tengah
      if (s.handle) els.push(card("handle", 20, { align: "center", below: "title", widthPct: 80 }, { title: s.handle, textAlign: "center" }, cue(0.2)));
      els.push({ type: "button", id: "btn", role: "content", zIndex: 30, layout: { align: "center", below: s.handle ? "handle" : "title", widthPct: 70 }, label: s.button, variant: "primary", color: "accent", enter: { preset: "popIn", durationMs: 300, at: at(cue(0.3)) }, actions: [{ preset: "lightSweep", durationMs: 1500, at: at(cue(0.45)) }, { preset: "pulse", durationMs: 800, at: at(cue(0.7)) }] });
      let anchor = "btn";
      if (s.disclaimer) {
        els.push({ type: "text", id: "disclaimer", role: "content", zIndex: 35, layout: { align: "center", below: "btn", widthPct: 85 }, textAlign: "center", text: s.disclaimer, font: "display", fontSize: 32, color: "muted", accent: [], enter: { preset: "fade", durationMs: 300, at: at(cue(0.5)) } });
        anchor = "disclaimer";
      }
      els.push(caption(anchor, []));
      break;
    }
    case "data-bars": {
      const s = choice.slots;
      els.push(heading(s.heading, "mask"));
      const nb = s.bars.length;
      const items = s.bars.map((b, i) => ({
        label: b.label,
        value: b.value,
        ...(b.display ? { display: b.display } : {}),
        at: tokenFor([b.label, ...numberCandidates(b.value)], 0.15 + (0.6 * i) / Math.max(1, nb - 1)),
      }));
      els.push({ type: "barChart", id: "chart", role: "content", zIndex: 20, layout: { align: "center", below: "title" }, ...(s.unit ? { unit: s.unit } : {}), items, enter: { preset: "tiltSettle", durationMs: 450, at: at(first, 100), params: TILT } });
      els.push(caption("chart", []));
      break;
    }
    case "checklist": {
      const s = choice.slots;
      els.push(heading(s.heading));
      const ni = s.items.length;
      const items = s.items.map((text, i) => ({ text, at: tokenFor(text.split(/\s+/).filter((w) => w.length >= 4), 0.15 + (0.65 * i) / Math.max(1, ni - 1)) }));
      els.push({ type: "checklist", id: "list", role: "content", zIndex: 20, layout: { align: "center", below: "title" }, items, enter: { preset: "tiltSettle", durationMs: 450, at: at(first, 100), params: TILT } });
      els.push(caption("list", []));
      break;
    }
    case "screen-demo": {
      const s = choice.slots;
      const asset = ctx.assets?.[s.assetId];
      if (!asset) throw new Error(`screen-demo: aset "${s.assetId}" tidak tersedia`);
      const labelWords = (rid: string) => (asset.regions.find((r) => r.id === rid)?.label ?? "").split(/\s+/).filter((w) => w.length >= 4);
      const nf = Math.max(1, s.focus.length);
      const focus = s.focus.map((f, i) => ({ regionId: f.region, at: tokenFor([...(f.word ? [f.word] : []), ...labelWords(f.region)], 0.15 + (0.55 * i) / nf) }));
      const callouts = s.callouts.map((c, i) => {
        const linked = focus.find((f) => f.regionId === c.region);
        return { regionId: c.region, text: c.text, at: linked ? linked.at : tokenFor(labelWords(c.region), 0.4 + 0.2 * i) };
      });
      els.push(heading(s.heading, "mask"));
      els.push({ type: "screen", id: "screen", role: "content", zIndex: 20, layout: { align: "center", below: "title" }, assetId: s.assetId, device: asset.device, focus, callouts, enter: { preset: "maskReveal", durationMs: 1050, at: at(first, 100) } });
      els.push(caption("screen", []));
      break;
    }
    case "icon-scene": {
      const L = choice.slots.layers;
      const sizes = L.length === 1 ? [460] : L.length === 2 ? [400, 280] : [300, 240, 240];
      const GAP = 36;
      // kelompok dipusatkan di lebar konten (1080 - 2×66 = 948): inset kiri = sisa/2
      const groupW = sizes.reduce((a, b) => a + b, 0) + GAP * (L.length - 1);
      const inset = Math.max(0, Math.round((948 - groupW) / 2));
      const words: Array<{ text: string; at: string }> = [];
      L.forEach((l, i) => {
        const layout = i === 0 ? (L.length === 1 ? { zone: "middle", align: "center" } : { zone: "middle", align: "left", insetX: inset }) : { align: "left", rightOf: `hero-${i - 1}` };
        const trigger = i === 0 ? first : tokenFor([l.word], 0.15 + (0.55 * i) / Math.max(1, L.length - 1));
        els.push({ type: "hero", id: `hero-${i}`, role: "content", zIndex: 15 + i, layout, icon: `ph:${l.icon}`, sizePx: sizes[i], color: l.problem ? "accent" : "ink", loop: l.loop, enter: { preset: "popIn", durationMs: 450, at: at(trigger) } });
        if (l.label) words.push({ text: l.label, at: trigger });
      });
      if (words.length) els.push({ type: "wordLabel", id: "keyword", role: "content", zIndex: 30, layout: { align: "center", below: "hero-0" }, words, enter: { preset: "fade", durationMs: 200, at: at(first) } });
      els.push(caption(words.length ? "keyword" : "hero-0", []));
      break;
    }
    case "scene": {
      els.push(...buildSceneElements(choice.slots, { tokens: ctx.tokens, at, heading: (h) => heading(h, "words"), caption: (below) => caption(below, []), pages: ctx.captionMode === "pages" }));
      break;
    }
    case "statement": {
      const s = choice.slots;
      els.push(heading(s.heading));
      let top = "title";
      if (ctx.hero) {
        els.push({ type: "hero", id: "hero", role: "content", zIndex: 15, layout: { align: "center", below: "title" }, icon: ctx.hero.icon, sizePx: ctx.hero.sizePx ?? (s.sticker ? 260 : s.stat ? 300 : 380), color: "accent", enter: { preset: "popIn", durationMs: 450, at: at(cue(0.1)) } });
        top = "hero";
      }
      if (s.stat && /\d/.test(s.stat)) {
        els.push({ type: "text", id: "stat", role: "content", zIndex: 18, layout: { align: "left", below: top }, text: s.stat, font: "display", fontSize: 96, color: "accent", accent: [], enter: { preset: "countUp", durationMs: 1650, at: at(cue(0.15)) } });
        top = "stat";
      }
      els.push(card("main", 20, { align: "left", below: top }, { title: s.card.title, mono: s.card.mono }, cue(0.2)));
      let anchor = "main";
      if (s.sticker) {
        const stamp = s.sticker.variant === "stamp";
        els.push({ type: "sticker", id: "sticker", role: "content", zIndex: 40, layout: { align: "center", below: "main", tiltDeg: -4 }, variant: s.sticker.variant, text: s.sticker.text, ...(s.sticker.subtext ? { subtext: s.sticker.subtext } : {}), color: stamp ? "ok" : "sticker", rotationDeg: -4, enter: { preset: stamp ? "stampHit" : "popIn", durationMs: 300, at: at(keyword) } });
        anchor = "sticker";
      }
      els.push(caption(anchor, []));
      break;
    }
  }
  els.push(...tag());
  return els;
}

/** Callout "berhubungan" bila satu kata bermakna (≥4 huruf) pada teksnya berawalan sama (4 huruf) dengan kata pada label/id bagian. */
export function calloutRelatesToRegion(text: string, region: { id: string; label: string }): boolean {
  const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4);
  const a = words(text);
  const b = [...words(region.label), ...words(region.id.replace(/-/g, " "))];
  return a.some((x) => b.some((y) => x.slice(0, 4) === y.slice(0, 4)));
}

/**
 * Integritas data pola: angka yang ditampilkan wajib diucapkan di VO beat.
 * Mengembalikan alasan (untuk kritik ke LLM) atau null bila aman.
 */
export function choiceIntegrityIssue(choice: PatternChoice, beatVo: string, assets?: BuildContext["assets"]): string | null {
  if (choice.pattern === "screen-demo") {
    const a = assets?.[choice.slots.assetId];
    if (!a) return `assetId "${choice.slots.assetId}" tidak ada di daftar aset; pilih id dari daftar atau pola lain`;
    const bad = [...choice.slots.focus.map((f) => f.region), ...choice.slots.callouts.map((c) => c.region)].filter((r) => !a.regions.some((x) => x.id === r));
    if (bad.length) return `region tidak ada pada aset ${choice.slots.assetId}: ${[...new Set(bad)].join(", ")}`;
    // Callout harus menamai bagian yang ditandainya (mencegah label yang menunjuk bagian lain).
    for (const c of choice.slots.callouts) {
      const region = a.regions.find((r) => r.id === c.region);
      if (region && !calloutRelatesToRegion(c.text, region)) return `callout "${c.text}" tidak berhubungan dengan bagian "${region.label}"; namai bagian itu (mis. "${region.label}") atau pilih bagian lain yang sesuai`;
    }
  }
  if (choice.pattern === "icon-scene") {
    const plain = (t: string) => ` ${t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
    const vo = plain(beatVo);
    const bad = choice.slots.layers.filter((l) => !vo.includes(plain(l.word)));
    if (bad.length) return `kata pemicu ikon tidak ada di VO: ${bad.map((l) => `"${l.word}"`).join(", ")}; pakai kata yang benar-benar diucapkan`;
    // kurasi: ikon HARUS dari kandidat metafora beat ini; tanpa kandidat -> pola lain (tipografi/kartu)
    const allowed = candidateIconNames(beatVo);
    if (!allowed.length) return "tidak ada kandidat metafora untuk beat ini; pilih pola lain (mis. statement)";
    const outside = choice.slots.layers.filter((l) => !allowed.includes(l.icon));
    if (outside.length) return `ikon ${outside.map((l) => `"${l.icon}"`).join(", ")} bukan kandidat metafora beat ini; pilih dari: ${allowed.join(", ")}`;
    if (new Set(choice.slots.layers.map((l) => l.icon)).size !== choice.slots.layers.length) return "ikon ganda dalam satu adegan; pakai ikon berbeda";
  }
  if (choice.pattern === "scene") {
    const issue = sceneIntegrityIssue(choice.slots, beatVo);
    if (issue) return issue;
  }
  if (choice.pattern === "data-bars") {
    const missing = choice.slots.bars.filter((b) => !voiceMentionsNumber(beatVo, b.value));
    if (missing.length) return `angka ${missing.map((b) => b.value).join(", ")} tidak diucapkan di VO; grafik hanya boleh memuat angka yang disebut VO`;
  }
  if (choice.pattern === "statement" && choice.slots.stat) {
    const n = firstNumberIn(choice.slots.stat);
    if (n !== null && !voiceMentionsNumber(beatVo, n)) return `angka "${choice.slots.stat}" tidak diucapkan di VO; jangan mengarang angka`;
  }
  return null;
}

/** Ringkasan katalog untuk prompt (deskripsi + kapan dipakai + bentuk slot). */
export function patternCatalogForPrompt(opts: { assetsAvailable?: boolean; scene?: boolean } = {}): string {
  return PATTERN_IDS.filter((id) => (id !== "screen-demo" || opts.assetsAvailable) && (id !== "scene" || opts.scene)).map((id) => {
    const p = PATTERNS[id];
    return `- ${id}: ${p.description}\n  pakai bila: ${p.useWhen}${id === "icon-scene" ? "\n  ikon: hanya dari KANDIDAT METAFORA beat ini (daftar terpisah di prompt)" : ""}`;
  }).join("\n");
}

export type PromptAsset = { id: string; title: string; tags: string[]; device: string; description?: string; regions: Array<{ id: string; label: string }> };

const wordsOf = (t: string) => t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3);

/** Urutkan aset menurut tumpang-tindih kata dengan beat (tag/judul/label region); ambil `limit` teratas. */
export function rankAssetsForBeat<T extends PromptAsset>(assets: T[], beatText: string, limit = 8): T[] {
  const beat = new Set(wordsOf(beatText));
  const hit = (w: string) => beat.has(w) || [...beat].some((b) => b.length >= 4 && w.length >= 4 && (b.startsWith(w.slice(0, 4)) || w.startsWith(b.slice(0, 4))));
  const score = (a: T) => {
    const words = new Set([...a.tags.flatMap((t) => wordsOf(t.replace(/-/g, " "))), ...wordsOf(a.title), ...wordsOf(a.description ?? ""), ...a.regions.flatMap((r) => wordsOf(r.label))]);
    let n = 0;
    for (const w of words) if (hit(w)) n++;
    return n;
  };
  return [...assets].map((a) => ({ a, s: score(a) })).sort((x, y) => y.s - x.s || x.a.id.localeCompare(y.a.id)).slice(0, limit).map((x) => x.a);
}

export function assetCatalogForPrompt(assets: PromptAsset[]): string {
  if (!assets.length) return "(tidak ada aset)";
  return assets.map((a) => `- id: ${a.id} | ${a.title} | tag: ${a.tags.join(", ")} | bagian: ${a.regions.map((r) => `${r.id} (${r.label})`).join(", ") || "-"}`).join("\n");
}
