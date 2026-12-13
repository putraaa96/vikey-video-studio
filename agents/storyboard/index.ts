import { z } from "zod";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { runAgent } from "../../core/orchestrator/run-agent.js";
import { prisma } from "../../core/db.js";
import { StoryboardSchema, StyleBibleSchema, VoiceAssetSchema } from "../../core/storyboard/schema.js";
import { loadStoryboardFonts, createFontkitMetrics } from "../../core/storyboard/font-metrics.js";
import { commitStoryboardVersion } from "../../core/storyboard/commit.js";
import { scriptBeatHashOf, extractConcept, type FreshnessRef } from "../../core/storyboard/freshness.js";
import { costGuard } from "../../core/cost/guard.js";
import { logJobEvent } from "../../core/studio/job-logs.js";
import type { Timeline } from "../../video/timeline/index.js";
import { directBeat, directBeatCombined, storyboardCombinedEnabled, planArc, type Llm } from "../../core/storyboard/direct.js";
import { forbiddenPatternsFor, patternVariety } from "../../core/storyboard/variety.js";
import { layoutFallbacks } from "../../core/storyboard/layout-fallback.js";
import type { PatternChoice } from "../../core/storyboard/patterns.js";
import { env } from "../../core/env.js";
import { loadScreenLibrary } from "../../core/assets/screens.js";
import { ensureMockScreens } from "../../core/assets/mock-screens.js";
import { ctaScreenCopy } from "../../core/storyboard/cta-copy.js";
import { BriefSchema, defaultCtaFromTopic } from "../../core/validator/schemas.js";


const TokenId = z.string().regex(/^[a-z0-9][a-z0-9-]*:t\d+$/);
const ConceptSchema = z.object({ noun: z.string().min(1).max(60), verb: z.string().max(60).nullable(), metaphor: z.string().min(1).max(200), keywordTokenId: TokenId, stickerMoment: z.object({ variant: z.enum(["sticker", "stamp"]), text: z.string().max(40), subtext: z.string().max(60).nullable() }).nullable() }).strict();
const Layout = z.object({ zone: z.enum(["upper", "middle", "lower", "full"]).optional(), align: z.enum(["left", "center", "right"]), below: z.string().optional(), rightOf: z.string().optional(), widthPct: z.number().min(20).max(100).optional() }).strict().refine((x) => !(x.below && x.rightOf)).refine((x) => Boolean(x.zone) !== Boolean(x.below || x.rightOf));
const Enter = z.object({ preset: z.enum(["fade", "slideFromBottom", "tiltSettle", "popIn", "stampHit"]), at: z.object({ tokenId: TokenId, offsetMs: z.number().int().min(-500).max(1000).default(0) }).strict() }).strict();
const Common = { id: z.string().regex(/^[a-z][a-z0-9-]{0,47}$/), role: z.enum(["content", "decor"]), zIndex: z.number().int().min(0).max(100), layout: Layout, enter: Enter };
const CompositionSchema = z.object({ elements: z.array(z.discriminatedUnion("type", [
  z.object({ ...Common, type: z.literal("heading"), text: z.string().min(1).max(100), accent: z.array(z.string()).default([]) }).strict(),
  z.object({ ...Common, type: z.literal("caption"), startTokenId: TokenId, endTokenId: TokenId, accent: z.array(z.string()).default([]) }).strict(),
  z.object({ ...Common, type: z.literal("card"), variant: z.enum(["default", "accent"]), title: z.string().min(1).max(60), mono: z.array(z.string().max(60)).max(3).default([]) }).strict(),
  z.object({ ...Common, type: z.literal("sticker"), variant: z.enum(["sticker", "stamp"]), text: z.string().max(40), subtext: z.string().max(60).nullable().optional(), color: z.enum(["ink", "accent", "accentSoft", "paper", "bar", "sticker", "muted", "ok"]), tiltDeg: z.number().min(-12).max(12).optional() }).strict(),
])).min(2).max(14) }).strict();

const durationFor = (preset: string) => preset === "stampHit" ? 350 : preset === "tiltSettle" ? 450 : 300;
export async function runStoryboardPipeline(videoJobId: string, timeline: Timeline, opts: { onlyScenes?: number[] } = {}): Promise<Timeline> {
  const only = opts.onlyScenes ? new Set(opts.onlyScenes) : null;
  const bible = StyleBibleSchema.parse(JSON.parse(await readFile(path.resolve("core/storyboard/style-bible.example.json"), "utf8")));
  await loadStoryboardFonts(bible);
  const metrics = createFontkitMetrics(bible);
  const dbScenes = await prisma.scene.findMany({ where: { videoJobId }, orderBy: { sceneIndex: "asc" } });
  // Layar penutup (CTA): jenis CTA + nama akun dari brief pengguna; tanpa brief = CTA bawaan aman, tanpa kartu akun.
  const jobRow = await prisma.videoJob.findUnique({ where: { id: videoJobId }, select: { brief: true, topic: true } });
  const parsedBrief = BriefSchema.safeParse(jobRow?.brief ?? {});
  const briefData = parsedBrief.success ? parsedBrief.data : {};
  const ctaCopy = ctaScreenCopy(briefData.cta ?? defaultCtaFromTopic(jobRow?.topic ?? ""), briefData.brand?.name);
  const llm: Llm = async (promptName, vars, schema, maxOutputTokens) =>
    (await runAgent({ videoJobId, agentName: "production", promptVersion: promptName, input: vars, schema: schema as never, maxOutputTokens, stage: "storyboard" })).output as never;
  // Fase 0 (atribusi biaya): llm khusus per beat agar biaya concept/composition
  // dapat dipecah per sceneIndex di cost_events.metadata.
  const beatCallCounts: Record<number, number> = {};
  const llmFor = (sceneIndex: number): Llm => async (promptName, vars, schema, maxOutputTokens) => {
    beatCallCounts[sceneIndex] = (beatCallCounts[sceneIndex] ?? 0) + 1;
    return (await runAgent({ videoJobId, agentName: "production", promptVersion: promptName, input: vars, schema: schema as never, maxOutputTokens, stage: "storyboard", sceneIndex })).output as never;
  };
  const captionMode: "bar" | "pages" = timeline.renderConfig?.captionStyle ?? env.captionStyle;
  // Aset layar: mock bawaan (idempoten) + unggahan pengguna; LLM hanya memilih id dari daftar ini.
  try { await ensureMockScreens(); } catch (e) { console.warn(`[storyboard] mock layar gagal: ${String(e).slice(0, 120)}`); }
  const screenLib = await loadScreenLibrary().catch(() => ({ version: 1 as const, assets: [] }));
  const promptAssets = screenLib.assets.map((a) => ({ id: a.id, title: a.title, tags: a.tags, device: a.device, description: a.description, regions: a.regions.map((r) => ({ id: r.id, label: r.label })) }));
  const assetInfo = Object.fromEntries(screenLib.assets.map((a) => [a.id, { width: a.width, height: a.height, regions: a.regions }]));
  const arc = await planArc(llm, timeline.scenes.map((x) => x.voiceOver), { assetsAvailable: promptAssets.length > 0, assets: promptAssets });
  // Kecepatan (Fase 5/6): panggilan LLM per beat tidak saling bergantung — dijalankan
  // paralel (maks 4). Variasi pola memakai rencana busur (pola tetangga), bukan hasil beat sebelumnya.
  const llmLimit = 4;
  let llmActive = 0;
  const llmWaiters: Array<() => void> = [];
  const limited = async <T,>(fn: () => Promise<T>): Promise<T> => {
    while (llmActive >= llmLimit) await new Promise<void>((r) => llmWaiters.push(r));
    llmActive++;
    try { return await fn(); } finally { llmActive--; llmWaiters.shift()?.(); }
  };
  const summaryAll = timeline.scenes.map((x) => x.voiceOver).join(" ");
  const combined = storyboardCombinedEnabled();
  const prep = new Map<number, { concept: Promise<any>; directed: Promise<import("../../core/storyboard/direct.js").DirectResult> }>();
  timeline.scenes.forEach((scene, order) => {
    const dbScene = dbScenes.find((x) => x.sceneIndex === scene.sceneIndex);
    if (!dbScene || !scene.wordTimings.length) return;
    if (only && !only.has(scene.sceneIndex)) return;
    const voiceAssetId = `vo${scene.sceneIndex}`;
    const tokens = scene.wordTimings.map((w, index) => ({ tokenId: `${voiceAssetId}:t${index}`, index, text: w.word, startMs: w.startMs, endMs: w.endMs }));
    const neighbours = arc.beats.slice(Math.max(0, order - 2), order).map((b) => b.pattern);
    const forbidPatterns = forbiddenPatternsFor(arc.beats.map((b) => b.pattern), order);
    const beatOpts = {
      beat: scene.voiceOver, summary: summaryAll,
      beatNumber: scene.sceneIndex + 1, beatTotal: timeline.scenes.length, arc: arc.beats[order],
      previousPatterns: neighbours, forbidPatterns, captionMode, assets: promptAssets, tokens, ...(order === timeline.scenes.length - 1 ? { ctaCopy } : {}), ...(process.env.STORYBOARD_TAG ? { tagText: process.env.STORYBOARD_TAG } : {}),
    } as const;
    if (combined) {
      // Fase 4: concept + composition SATU panggilan (storyboard-composition-v5).
      const directed = limited(() => directBeatCombined(llmFor(scene.sceneIndex), beatOpts));
      directed.catch(() => undefined); // galat ditangani saat dipakai di loop
      prep.set(scene.sceneIndex, { concept: directed.then((d) => d.concept), directed });
      return;
    }
    const concept = limited(async () => (await runAgent({ videoJobId, agentName: "production", promptVersion: "storyboard-concept-v1", input: { beat: scene.voiceOver, tokens, summary: timeline.scenes.map((x) => x.voiceOver).join(" ") }, schema: ConceptSchema, maxOutputTokens: 500, stage: "storyboard", sceneIndex: scene.sceneIndex })).output);
    const directed = concept.then((c) => limited(() => directBeat(llmFor(scene.sceneIndex), {
      ...beatOpts, concept: c, keywordTokenId: c.keywordTokenId,
    })));
    concept.catch(() => undefined); directed.catch(() => undefined); // galat ditangani saat dipakai di loop
    prep.set(scene.sceneIndex, { concept, directed });
  });

  const previousPatterns: string[] = [];
  const unresolved: number[] = [];
  const allAssetMap = Object.fromEntries(promptAssets.map((a) => [a.id, { device: a.device, regions: a.regions }]));
  for (const scene of timeline.scenes) {
    const dbScene = dbScenes.find((x) => x.sceneIndex === scene.sceneIndex);
    if (!dbScene || !scene.wordTimings.length) continue;
    if (only && !only.has(scene.sceneIndex)) continue;
    const voiceAssetId = `vo${scene.sceneIndex}`;
    const tokens = scene.wordTimings.map((w, index) => ({ tokenId: `${voiceAssetId}:t${index}`, index, text: w.word, startMs: w.startMs, endMs: w.endMs }));
    const voice = VoiceAssetSchema.parse({ voiceAssetId, tokens });
    const concept = await prep.get(scene.sceneIndex)!.concept;
    const first = tokens[0].tokenId, last = tokens[tokens.length - 1].tokenId;
    let elements: Array<Record<string, unknown>>;
    let patternUsed: string | null = null;
    let choiceUsed: PatternChoice | null = null;
    try {
      const directed = await prep.get(scene.sceneIndex)!.directed;
      elements = directed.elements as Array<Record<string, unknown>>;
      patternUsed = directed.choice.pattern;
      choiceUsed = directed.choice;
      if (!directed.accepted) console.warn(`[storyboard] beat ${scene.sceneIndex} dinilai ${directed.judge?.score}/5 setelah ${directed.attempts} percobaan: ${(directed.judge?.issues ?? []).join("; ")}`);
    } catch (error) {
      // Fallback ke komposisi bebas v1 (hanya heading/card/sticker) agar job tidak gagal.
      console.warn(`[storyboard] pola gagal beat ${scene.sceneIndex}, fallback v1: ${error instanceof Error ? error.message : String(error)}`);
      const composition = (await runAgent({ videoJobId, agentName: "production", promptVersion: "storyboard-composition-v1", input: { concept, tokens }, schema: CompositionSchema, maxOutputTokens: 1800, stage: "storyboard", sceneIndex: scene.sceneIndex })).output;
      elements = composition.elements.map((el) => {
      const enter = { preset: el.enter.preset, durationMs: durationFor(el.enter.preset), at: el.enter.at };
      const base = { ...el, enter, actions: [] } as Record<string, unknown>;
      if (el.type === "caption") { base.startTokenId = first; base.endTokenId = last; }
      if (el.type === "sticker") {
        // Composition exposes a friendly top-level tiltDeg, while canonical
        // storyboard v2 stores placement rotation in layout.tiltDeg. Never
        // pass the composition-only field into the strict canonical schema.
        const tiltDeg = typeof el.tiltDeg === "number" ? el.tiltDeg : 0;
        base.layout = { ...el.layout, ...(tiltDeg !== 0 ? { tiltDeg } : {}) };
        base.rotationDeg = tiltDeg;
        delete base.tiltDeg;
        if (base.subtext === null) delete base.subtext;
      }
      return base;
      });
    }
    if (patternUsed) previousPatterns.push(patternUsed);
    try {
      // Fase 3: kesegaran per beat — hash teks + referensi versi sebelumnya.
      const scriptBeatHash = scriptBeatHashOf(scene.sceneIndex, scene.voiceOver);
      const latest = await prisma.storyboardVersion.findFirst({ where: { sceneId: dbScene.id }, orderBy: { version: "desc" } });
      const prevFreshness: FreshnessRef | null = latest ? { scriptBeatHash: latest.scriptBeatHash, pattern: latest.pattern, concept: extractConcept(latest.intentJson) } : null;
      let activeConcept = concept;
      // Setiap komit menulis satu baris versi (juga yang gagal): nomor harus naik tiap panggilan.
      let nextVersion = (latest?.version ?? 0) + 1;
      const commitBeat = (els: Array<Record<string, unknown>>, pattern: string | null) => prisma.$transaction((tx) => commitStoryboardVersion({
        db: tx, videoJobId, sceneId: dbScene.id, version: nextVersion++,
        value: StoryboardSchema.parse({ version: "2.0", sceneId: `scene-${scene.sceneIndex}`, voiceAssetId, styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas, beat: { index: scene.sceneIndex + 1, startTokenId: first, endTokenId: last, vo: scene.voiceOver }, concept: { noun: activeConcept.noun, ...(activeConcept.verb ? { verb: activeConcept.verb } : {}), metaphor: activeConcept.metaphor, keywordTokenId: activeConcept.keywordTokenId }, background: { color: "bg", pattern: "dots", driftPct: 2 }, elements: els }),
        context: { bible, voice, metrics, alignmentSource: scene.alignmentSource ?? "heuristic", assets: assetInfo },
        freshness: { scriptBeatHash, pattern, prev: prevFreshness },
      }));
      let committed = await commitBeat(elements, patternUsed);
      if (committed.result.reason === "SEMANTIC_STALE") {
        // Teks beat berubah tetapi concept+pattern identik: composition ulang
        // SATU kali — concept dibaca ulang dan pola lama dilarang agar visual
        // mengikuti makna baru.
        console.warn(`[storyboard] beat ${scene.sceneIndex} SEMANTIC_STALE: teks berubah tapi visual identik; composition ulang`);
        const order = timeline.scenes.indexOf(scene);
        const neighbours2 = arc.beats.slice(Math.max(0, order - 2), order).map((b) => b.pattern);
        const forbid2 = [...forbiddenPatternsFor(arc.beats.map((b) => b.pattern), order), ...(patternUsed ? [patternUsed] : [])];
        const revisionNote = "Beat ini direvisi; baca ulang kalimatnya dan pilih objek/aksi yang BARU (jangan mengulang konsep lama).";
        if (combined) {
          const d2 = await limited(() => directBeatCombined(llmFor(scene.sceneIndex), { beat: scene.voiceOver, summary: summaryAll, beatNumber: scene.sceneIndex + 1, beatTotal: timeline.scenes.length, arc: arc.beats[order], previousPatterns: neighbours2, forbidPatterns: forbid2, captionMode, assets: promptAssets, tokens, revisionNote, ...(order === timeline.scenes.length - 1 ? { ctaCopy } : {}), ...(process.env.STORYBOARD_TAG ? { tagText: process.env.STORYBOARD_TAG } : {}) }));
          elements = d2.elements as Array<Record<string, unknown>>;
          patternUsed = d2.choice.pattern;
          choiceUsed = d2.choice;
          activeConcept = d2.concept;
        } else {
          activeConcept = (await runAgent({ videoJobId, agentName: "production", promptVersion: "storyboard-concept-v1", input: { beat: scene.voiceOver, tokens, summary: summaryAll, revisionNote }, schema: ConceptSchema, maxOutputTokens: 500, stage: "storyboard", sceneIndex: scene.sceneIndex })).output;
          const directed2 = await limited(() => directBeat(llmFor(scene.sceneIndex), {
            beat: scene.voiceOver, concept: activeConcept, summary: summaryAll,
            beatNumber: scene.sceneIndex + 1, beatTotal: timeline.scenes.length, arc: arc.beats[order],
            previousPatterns: neighbours2, forbidPatterns: forbid2, captionMode, assets: promptAssets, tokens, keywordTokenId: activeConcept.keywordTokenId, ...(order === timeline.scenes.length - 1 ? { ctaCopy } : {}), ...(process.env.STORYBOARD_TAG ? { tagText: process.env.STORYBOARD_TAG } : {}),
          }));
          elements = directed2.elements as Array<Record<string, unknown>>;
          patternUsed = directed2.choice.pattern;
          choiceUsed = directed2.choice;
        }
        committed = await commitBeat(elements, patternUsed);
      }
      // Beat gagal di resolver/lint (mis. SAFE_AREA_OVERFLOW): JANGAN dibiarkan jatuh ke kartu teks bawaan
      // (layar kosong). Coba tangga perbaikan deterministik; bila habis, job gagal dengan pesan jelas.
      if (committed.result.status !== "PASS" && (committed.result.reason === "RESOLVER_FAILED" || committed.result.reason === "LINT_FAILED")) {
        const rungs = layoutFallbacks({ choice: choiceUsed, noun: activeConcept.noun, tokens, keywordTokenId: activeConcept.keywordTokenId, tagText: process.env.STORYBOARD_TAG, captionMode, assets: allAssetMap });
        for (const rung of rungs) {
          console.warn(`[storyboard] beat ${scene.sceneIndex} ${committed.result.reason}; coba perbaikan: ${rung.label}`);
          committed = await commitBeat(rung.elements as Array<Record<string, unknown>>, rung.pattern);
          if (committed.result.status === "PASS") {
            patternUsed = rung.pattern;
            await logJobEvent({ videoJobId, source: "system", level: "warn", message: `beat ${scene.sceneIndex}: layout gagal, diperbaiki otomatis (${rung.label})` }).catch(() => undefined);
            break;
          }
        }
        if (committed.result.status !== "PASS") unresolved.push(scene.sceneIndex);
      }
      await prisma.storyboardEvent.create({ data: { videoJobId, sceneId: dbScene.id, storyboardVersionId: committed.version.id, requestId: `pipeline-v2-${dbScene.id}-${committed.version.version}`, baseVersion: latest?.version ?? 0, action: "RESOLVE_STORYBOARD_V2", newIntentHash: committed.result.intentHash, newStoryboardHash: committed.result.storyboardHash, result: committed.result.status, reason: committed.result.reason } });
      scene.storyboard = committed.result.storyboard as Timeline["scenes"][number]["storyboard"];
    } catch (error) {
      // Storyboard tidak valid: scene memakai jalur render lama; job tidak gagal.
      console.warn(`[storyboard] beat ${scene.sceneIndex} dilewati: ${error instanceof Error ? error.message.slice(0, 300) : String(error)}`);
    }
  }
  if (unresolved.length) {
    const message = `Storyboard tanpa visual untuk beat ${unresolved.join(", ")} (resolver gagal setelah semua perbaikan); job dihentikan agar tidak tampil layar kosong`;
    await logJobEvent({ videoJobId, source: "system", level: "error", message }).catch(() => undefined);
    throw new Error(message);
  }
  const variety = patternVariety(previousPatterns);
  if (variety.warnings.length) console.warn(`[storyboard] variasi pola ${(variety.ratio * 100).toFixed(0)}%: ${variety.warnings.join("; ")}`);
  // Fase 8: cost guard — peringatkan beat yang boros panggilan LLM.
  const guard = costGuard({ beatCalls: beatCallCounts });
  for (const w of guard.warnings) {
    console.warn(`[storyboard] cost guard: ${w}`);
    await logJobEvent({ videoJobId, source: "system", level: "warn", message: `cost guard: ${w}` }).catch(() => undefined);
  }
  return timeline;
}
