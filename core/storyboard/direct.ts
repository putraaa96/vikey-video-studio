import { z } from "zod";
import { applyCtaCopy, type CtaScreenCopy } from "./cta-copy.js";
import { metaphorsForPrompt, metaphorHint } from "./metaphors.js";
import { PATTERN_IDS, PatternChoiceSchema, buildPattern, choiceIntegrityIssue, patternCatalogForPrompt, assetCatalogForPrompt, rankAssetsForBeat, type PromptAsset, type IntentElement, type PatternChoice, type PatternId } from "./patterns.js";
import { enforceArcVariety, scenePrimary } from "./variety.js";
import { describeProp, sceneVocabularyForPrompt } from "./scene.js";

/**
 * Penyutradaraan beat (Fase 5): perencana busur cerita + gerbang
 * "visual menjelaskan kalimat". Murni terhadap fungsi `llm` yang disuntik,
 * sehingga dipakai agent produksi (runAgent) maupun skrip uji tanpa DB.
 */

export type Llm = <T>(promptName: string, vars: Record<string, unknown>, schema: z.ZodType<T, z.ZodTypeDef, unknown>, maxOutputTokens: number) => Promise<T>;

export const ArcSchema = z.object({
  beats: z.array(z.object({
    index: z.number().int().min(1),
    role: z.enum(["hook", "problem", "solution", "step", "proof", "cta"]),
    show: z.string().min(1).max(160),
    pattern: z.enum(PATTERN_IDS),
  }).strict()).min(1).max(40),
}).strict();
export type Arc = z.infer<typeof ArcSchema>;

export const JudgeSchema = z.object({
  score: z.number().int().min(1).max(5),
  understandableWithoutAudio: z.boolean(),
  issues: z.array(z.string().max(160)).max(3).default([]),
  fix: z.string().max(200).default(""),
}).strict();
export type Judge = z.infer<typeof JudgeSchema>;

/* ───────────── Fase 4: concept + composition SATU panggilan ───────────── */

export const CombinedConceptSchema = z.object({
  noun: z.string().min(1).max(60),
  verb: z.string().max(60).nullable(),
  metaphor: z.string().min(1).max(200),
  keywordTokenId: z.string().regex(/^[a-z0-9][a-z0-9-]*:t\d+$/),
  stickerMoment: z.object({ variant: z.enum(["sticker", "stamp"]), text: z.string().max(40), subtext: z.string().max(60).nullable() }).nullable(),
}).strict();
export type CombinedConcept = z.infer<typeof CombinedConceptSchema>;

export const CombinedChoiceSchema = z.object({ concept: CombinedConceptSchema, choice: PatternChoiceSchema }).strict();
export type CombinedChoice = z.infer<typeof CombinedChoiceSchema>;

/** Mode juri: conditional (default) = hanya beat berisiko; always/off untuk A/B. */
export function judgeMode(): "always" | "conditional" | "off" {
  const raw = (process.env.STORYBOARD_JUDGE ?? "conditional").toLowerCase();
  return raw === "always" || raw === "off" ? raw : "conditional";
}

/**
 * Scene Composer (pola `scene`, prompt arc v4 + composition v6). Nyala secara bawaan sejak
 * uji live T4 disetujui (2026-10-14, docs/scene-composer-plan.md); STORYBOARD_SCENE=0 kembali
 * ke arc v3 + composition v5.
 */
export function sceneComposerEnabled(): boolean {
  return process.env.STORYBOARD_SCENE !== "0";
}

/**
 * Kritik integritas untuk percobaan ulang. Isian `scene` yang salah satu bagiannya keliru
 * (mis. angka karangan) diperbaiki di pola yang sama — "pola ditolak" membuat model
 * kabur ke pola diam (T4 live: phone+send jatuh ke icon-scene).
 */
export function integrityCritique(pattern: string, issue: string): string {
  return pattern === "scene"
    ? `Isian pola "scene" ditolak: ${issue}. TETAP pakai pola "scene" dan perbaiki hanya bagian itu.`
    : `Pola "${pattern}" ditolak: ${issue}.`;
}

/** Fase 4: concept+composition digabung SATU panggilan per beat (default). */
export function storyboardCombinedEnabled(): boolean {
  return (process.env.STORYBOARD_COMBINED ?? "1") !== "0";
}

const ROLE_FALLBACK = ["hook", "problem", "step", "step", "step", "proof", "cta"] as const;

export async function planArc(llm: Llm, beats: string[], opts: { assetsAvailable?: boolean; assets?: PromptAsset[] } = {}): Promise<Arc> {
  const numbered = beats.map((b, i) => { const hint = metaphorHint(b); return `${i + 1}. ${b}${hint.length ? ` [metafora: ${hint.join(", ")}]` : ""}`; }).join("\n");
  const noScreen = (p: PatternId): PatternId => (p === "screen-demo" && !opts.assetsAvailable ? "statement" : p);
  try {
    const arc0 = await llm(sceneComposerEnabled() ? "storyboard-arc-v4" : "storyboard-arc-v3", { beats: numbered, total: beats.length, catalog: patternCatalogForPrompt({ assetsAvailable: opts.assetsAvailable, scene: sceneComposerEnabled() }), assets: assetCatalogForPrompt(rankAssetsForBeat(opts.assets ?? [], beats.join(" "), 12)), ...(scenePrimary() ? { scenePrimary: true } : {}) }, ArcSchema, 1500);
    // icon-scene hanya untuk beat yang punya kandidat metafora kurasi; selain itu jatuh ke statement (kartu/angka = tipografi)
    const noIcon = (p: PatternId, index: number): PatternId => (p === "icon-scene" && !metaphorHint(beats[index - 1] ?? "").length ? "statement" : p);
    const arc = { beats: arc0.beats.map((b) => ({ ...b, pattern: noIcon(noScreen(b.pattern as PatternId), b.index) })) } as Arc;
    // jumlah dan urutan harus cocok; jika tidak, pakai fallback heuristik
    if (arc.beats.length === beats.length && arc.beats.every((b, i) => b.index === i + 1)) {
      const varied = enforceArcVariety(arc.beats.map((b) => b.pattern as PatternId));
      return { beats: arc.beats.map((b, i) => ({ ...b, pattern: varied[i] })) };
    }
  } catch (err) {
    // Jangan diam: tanpa log, rencana busur heuristik (statement berputar) tak terbedakan dari hasil LLM (T6 2026-10-14).
    console.warn(`[storyboard] planArc gagal, pakai rencana heuristik: ${String(err).slice(0, 200)}`);
  }
  const rotated = enforceArcVariety(beats.map((_, i): PatternId => (i === beats.length - 1 ? "cta" : "statement")));
  return { beats: beats.map((_, i) => ({ index: i + 1, role: i === beats.length - 1 ? "cta" : ROLE_FALLBACK[Math.min(i, ROLE_FALLBACK.length - 2)], show: "", pattern: rotated[i] })) };
}

/** Deskripsi teks dari apa yang tampil di layar, untuk dinilai juri. */
export function describeScreen(elements: IntentElement[]): string {
  const lines: string[] = [];
  for (const el of elements) {
    const e = el as Record<string, any>;
    switch (e.type) {
      case "heading": lines.push(`judul: "${e.text}"`); break;
      case "card": lines.push(`kartu "${e.title ?? ""}"${e.mono?.length ? ` berisi [${e.mono.join(" | ")}]` : ""}${e.bars ? " (placeholder konten)" : ""}${e.variant === "accent" ? " (disorot)" : ""}`); break;
      case "chatWindow": lines.push(`jendela chat "${e.title}"`); break;
      case "chatBubble": lines.push(`bubble chat ${e.side === "out" ? "keluar" : "masuk"}: ${e.kind === "video" ? `video ${e.duration ?? ""}` : `"${e.text}"`}`); break;
      case "button": lines.push(`tombol "${e.label}"`); break;
      case "sticker": lines.push(`${e.variant === "stamp" ? "stempel" : "stiker"} "${e.text}"${e.subtext ? ` (${e.subtext})` : ""}`); break;
      case "connector": lines.push(`garis penghubung ${e.from?.id} → ${e.to?.id}`); break;
      case "text": lines.push(`teks kecil: "${e.text}"`); break;
      case "caption": lines.push(e.variant === "pages" ? "caption: halaman 2-5 kata mengikuti suara" : "caption: seluruh kalimat VO ditampilkan di bawah"); break;
      case "barChart": lines.push(`grafik batang: ${(e.items ?? []).map((i: { label: string; value: number }) => `${i.label}=${i.value}`).join(", ")}`); break;
      case "hero": lines.push(`ikon garis "${String(e.icon ?? "").replace(/^ph:/, "")}"${e.color === "accent" ? " (disorot sebagai masalah)" : ""}${e.loop && e.loop !== "none" ? ` bergerak ${e.loop}` : ""}`); break;
      case "wordLabel": lines.push(`kata kunci kecil: ${(e.words ?? []).map((w: { text: string }) => `"${w.text}"`).join(" → ")}`); break;
      case "checklist": lines.push(`daftar centang: ${(e.items ?? []).map((i: { text: string }) => `"${i.text}"`).join(", ")}`); break;
      case "prop": lines.push(describeProp(e)); break;
      default: break;
    }
  }
  return lines.map((l) => `- ${l}`).join("\n");
}

export type DirectInput = {
  beat: string;
  /** v2 terpisah: konsep dari panggilan storyboard-concept-v1. Gabungan (v3): tidak perlu. */
  concept?: unknown;
  summary: string;
  beatNumber: number;
  beatTotal: number;
  arc?: Arc["beats"][number];
  previousPatterns: string[];
  tokens: Array<{ tokenId: string; text?: string }>;
  /** aset layar yang tersedia (seluruh library); disaring per beat sebelum masuk prompt */
  assets?: PromptAsset[];
  keywordTokenId?: string;
  tagText?: string;
  captionMode?: "bar" | "pages";
  /** pola yang tidak boleh dipilih (tetangga / sudah 2×); pilihan LLM yang melanggar dicoba ulang */
  forbidPatterns?: string[];
  /** salinan layar CTA dari data pengguna (jenis CTA + nama akun); menimpa handle/tombol/teks kecil hasil LLM */
  ctaCopy?: CtaScreenCopy;
  /** catatan revisi (mis. SEMANTIC_STALE): masuk critique percobaan pertama */
  revisionNote?: string;
  /** skor minimal agar visual diterima */
  minScore?: number;
  maxAttempts?: number;
};

export type DirectResult = { choice: PatternChoice; elements: IntentElement[]; judge: Judge | null; attempts: number; accepted: boolean };

export async function directBeat(llm: Llm, input: DirectInput): Promise<DirectResult> {
  const minScore = input.minScore ?? 4;
  const maxAttempts = input.maxAttempts ?? 2;
  let critique = "";
  let best: DirectResult | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const candidates = rankAssetsForBeat(input.assets ?? [], input.beat);
    const assetMap = Object.fromEntries(candidates.map((a) => [a.id, { device: a.device, regions: a.regions }]));
    const rawChoice = await llm("storyboard-composition-v2", {
      beat: input.beat, concept: JSON.stringify(input.concept), summary: input.summary, catalog: patternCatalogForPrompt({ assetsAvailable: candidates.length > 0 }),
      assets: assetCatalogForPrompt(candidates),
      beatNumber: input.beatNumber, beatTotal: input.beatTotal,
      role: input.arc?.role ?? "step", show: input.arc?.show ?? "", suggestedPattern: input.arc?.pattern ?? "",
      previousPatterns: input.previousPatterns.slice(-2).join(", ") || "(belum ada)", critique,
    }, PatternChoiceSchema, 900);
    const choice = input.ctaCopy ? applyCtaCopy(rawChoice, input.ctaCopy) : rawChoice;
    const integrity = choiceIntegrityIssue(choice, input.beat, assetMap);
    if (integrity && attempt < maxAttempts) {
      critique = integrityCritique(choice.pattern, integrity);
      continue;
    }
    if (integrity && choice.pattern === "screen-demo") throw new Error(`screen-demo ditolak: ${integrity}`);
    const elements = buildPattern(choice, { tokens: input.tokens, keywordTokenId: input.keywordTokenId, tagText: input.tagText, captionMode: input.captionMode, assets: assetMap });
    const forbidden = (input.forbidPatterns ?? []).includes(choice.pattern) && attempt < maxAttempts;
    if (forbidden) {
      critique = `Pola "${choice.pattern}" tidak boleh dipakai di beat ini (sama dengan beat tetangga atau sudah dipakai 2×). Pilih pola lain yang tetap menjelaskan kalimat.`;
      continue;
    }
    let judge: Judge | null = null;
    try {
      judge = await llm("storyboard-judge-v1", { beat: input.beat, role: input.arc?.role ?? "step", show: input.arc?.show ?? "", pattern: choice.pattern, screen: describeScreen(elements) }, JudgeSchema, 500);
    } catch { /* juri gagal: terima pilihan apa adanya */ }
    const accepted = !judge || (judge.score >= minScore && judge.understandableWithoutAudio);
    const result: DirectResult = { choice, elements, judge, attempts: attempt, accepted };
    if (!best || (judge?.score ?? 5) > (best.judge?.score ?? 5)) best = result;
    if (accepted) return { ...result, attempts: attempt };
    critique = `Percobaan sebelumnya memakai pola "${choice.pattern}" dan dinilai ${judge?.score}/5. Masalah: ${(judge?.issues ?? []).join("; ")}. Perbaikan: ${judge?.fix ?? ""}`;
  }
  return { ...best!, attempts: maxAttempts, accepted: false };
}

export type CombinedResult = DirectResult & { concept: CombinedConcept };

/**
 * Fase 4 — concept + composition dalam SATU panggilan LLM per beat
 * (prompt storyboard-composition-v5). Judge menjadi BERSYARAT:
 *   - "always"      : dinilai tiap percobaan (perilaku lama);
 *   - "conditional" : hanya percobaan ulang / pola berisiko
 *                     (screen-demo, statement);
 *   - "off"         : tidak pernah (percobaan; gate resolver/lint tetap jalan).
 * Path aman (pola dari busur, build sukses, percobaan pertama) lolos tanpa
 * panggilan juri — panggilan per beat turun dari 3-5 menjadi 1-2.
 */
export async function directBeatCombined(llm: Llm, input: DirectInput): Promise<CombinedResult> {
  const minScore = input.minScore ?? 4;
  const maxAttempts = input.maxAttempts ?? 2;
  const mode = judgeMode();
  let critique = input.revisionNote ? `REVISI WAJIB: ${input.revisionNote}` : "";
  let best: CombinedResult | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const candidates = rankAssetsForBeat(input.assets ?? [], input.beat);
    const assetMap = Object.fromEntries(candidates.map((a) => [a.id, { device: a.device, regions: a.regions }]));
    const scene = sceneComposerEnabled();
    const raw = await llm(scene ? "storyboard-composition-v6" : "storyboard-composition-v5", {
      beat: input.beat, tokens: input.tokens, summary: input.summary, metaphors: metaphorsForPrompt(input.beat), catalog: patternCatalogForPrompt({ assetsAvailable: candidates.length > 0, scene }),
      ...(scene ? { sceneVocabulary: sceneVocabularyForPrompt() } : {}),
      // Bawaan: blok {{#scenePrimary}} menjadikan scene pola utama. STORYBOARD_SCENE=mixed: blok hilang (campuran lama).
      ...(scenePrimary() ? { scenePrimary: true } : {}),
      assets: assetCatalogForPrompt(candidates),
      beatNumber: input.beatNumber, beatTotal: input.beatTotal,
      role: input.arc?.role ?? "step", show: input.arc?.show ?? "", suggestedPattern: input.arc?.pattern ?? "",
      previousPatterns: input.previousPatterns.slice(-2).join(", ") || "(belum ada)", critique,
    }, CombinedChoiceSchema, scene ? 1600 : 1100);
    const concept = raw.concept;
    const choice = input.ctaCopy ? applyCtaCopy(raw.choice, input.ctaCopy) : raw.choice;
    const integrity = choiceIntegrityIssue(choice, input.beat, assetMap);
    if (integrity && attempt < maxAttempts) {
      critique = integrityCritique(choice.pattern, integrity);
      continue;
    }
    if (integrity && choice.pattern === "screen-demo") throw new Error(`screen-demo ditolak: ${integrity}`);
    const elements = buildPattern(choice, { tokens: input.tokens, keywordTokenId: concept.keywordTokenId, tagText: input.tagText, captionMode: input.captionMode, assets: assetMap });
    const forbidden = (input.forbidPatterns ?? []).includes(choice.pattern) && attempt < maxAttempts;
    if (forbidden) {
      critique = `Pola "${choice.pattern}" tidak boleh dipakai di beat ini (sama dengan beat tetangga, sudah dipakai 2×, atau visual lama yang identik). Pilih pola lain yang tetap menjelaskan kalimat.`;
      continue;
    }
    const wantJudge = mode === "always" || (mode === "conditional" && (attempt > 1 || choice.pattern === "screen-demo" || choice.pattern === "statement"));
    let judge: Judge | null = null;
    if (wantJudge) {
      try {
        judge = await llm("storyboard-judge-v1", { beat: input.beat, role: input.arc?.role ?? "step", show: input.arc?.show ?? "", pattern: choice.pattern, screen: describeScreen(elements) }, JudgeSchema, 500);
      } catch { /* juri gagal: terima pilihan apa adanya */ }
    }
    const accepted = !judge || (judge.score >= minScore && judge.understandableWithoutAudio);
    const result: CombinedResult = { choice, elements, judge, attempts: attempt, accepted, concept };
    if (!best || (judge?.score ?? 5) > (best.judge?.score ?? 5)) best = result;
    if (accepted) return { ...result, attempts: attempt };
    critique = `Percobaan sebelumnya memakai pola "${choice.pattern}" dan dinilai ${judge?.score ?? "?"}/5. Masalah: ${(judge?.issues ?? []).join("; ")}. Perbaikan: ${judge?.fix ?? ""}`;
  }
  return { ...best!, attempts: maxAttempts, accepted: false };
}
