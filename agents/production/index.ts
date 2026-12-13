import { runAgent } from "../../core/orchestrator/run-agent.js";
import { ProductionOutputSchema, ProductionOutput, ScriptOutput, SceneOutput } from "../../core/validator/schemas.js";
import { env } from "../../core/env.js";

export interface ProductionInput {
  videoJobId: string;
  script: ScriptOutput;
  durationTarget?: string;
}

/** Guard footage-first (v4): minimal 3 scene "broll" untuk video >= 4 scene,
 * dan maksimal 1 scene "motion". Mendorong LLM memakai footage nyata, bukan
 * slide teks vektor; pelanggaran -> retry dengan feedback (tidak di-cache). */
export function assertProductionFootageFirst(production: ProductionOutput): void {
  if (env.productionVisualMode === "motion") return;
  const total = production.scenes.length;
  if (total < 4) return; // video pendek: struktur dibebaskan (broll tetap prioritas)
  const brollCount = production.scenes.filter((s) => s.sceneType === "broll").length;
  const motionCount = production.scenes.filter((s) => s.sceneType === "motion").length;
  if (brollCount < 3) {
    throw new Error(
      `Production guard v4: hanya ${brollCount} scene "broll" dari ${total}; footage-first butuh MINIMAL 3 scene broll (scene kartu/motion maksimal ${total - 3}). Ganti scene kartu/motion menjadi "broll" dengan shots footage nyata.`,
    );
  }
  if (motionCount > 1) {
    throw new Error(
      `Production guard v4: ${motionCount} scene "motion"; maksimal 1 scene motion per video. Ubah sisanya menjadi "broll".`,
    );
  }
}

/**
 * Alignment guard: every scene's voiceOver must be a verbatim script line
 * (hook / narration / cta). This is what keeps per-scene narration,
 * visualDirection, textOverlay, and assetQuery aligned with the approved
 * script instead of drifting into invented filler.
 */
export function assertAlignedProduction(production: ProductionOutput, script: ScriptOutput): void {
  const allowed = new Set(
    [script.hook, ...script.narration, script.cta].map((l) => l.trim().toLowerCase()),
  );
  for (const [i, scene] of production.scenes.entries()) {
    const vo = scene.voiceOver.trim().toLowerCase();
    if (!allowed.has(vo)) {
      throw new Error(
        `Production guard: scene ${i} voiceOver is not a script line: ${scene.voiceOver.slice(0, 80)}`,
      );
    }
  }
}

/** Number tokens (int/decimal/percent/multiplier) inside a string. */
function numberTokens(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/\d+(?:[.,]\d+)?%?/g) ?? []));
}

/**
 * Lightweight v2 structural guard (runs INSIDE runAgent via validate):
 * - sceneType must be a known type
 * - card fields must match the scene type (stat: big+label, list: 2-4 items
 *   of <=4 words, textcard: <=8 words)
 * - broll shots: 1-3, non-empty assetQuery, queries not identical across the
 *   whole video
 * - stat.big may only use a number that also appears in that scene's
 *   voiceOver (no invented numbers)
 * Deliberately NOT a topic-word-overlap guard — topicality is the script
 * agent's concern; production only checks structure.
 */
export function assertProductionV2(production: ProductionOutput): void {
  const seenQueries = new Set<string>();
  let gradientCards = 0;

  for (const [i, scene] of production.scenes.entries()) {
    const fail = (msg: string): Error => new Error(`Production guard v2: scene ${i} ${msg}`);

    if (!scene.sceneType) throw fail('missing "sceneType" (broll|stat|list|textcard|motion)');

    // Fase 3: scene motion dilewati di sini (tanpa card/shots) — divalidasi
    // oleh skema zod (motion spec .strict()) + assertProductionMotion.
    if (scene.sceneType === "motion") continue;

    if (scene.sceneType === "broll") {
      const shots = scene.shots ?? [];
      if (shots.length < 1 || shots.length > 3) throw fail(`broll shots must be 1-3, got ${shots.length}`);
      for (const [k, shot] of shots.entries()) {
        const q = (shot.assetQuery ?? "").trim();
        if (!q) throw fail(`shot ${k} has an empty assetQuery`);
        if (seenQueries.has(q.toLowerCase())) throw fail(`duplicate assetQuery across video: "${q.slice(0, 40)}"`);
        seenQueries.add(q.toLowerCase());
      }
    } else {
      const card = scene.card;
      if (!card) throw fail(`sceneType "${scene.sceneType}" requires a "card"`);
      // v3: at most ONE card per video may skip bgQuery (plain gradient).
      if (!(card.bgQuery ?? "").trim()) gradientCards++;
      if (gradientCards > 1) {
        throw fail("more than one card without bgQuery (at most 1 plain-gradient card per video)");
      }
      if (scene.sceneType === "stat") {
        const big = (card.big ?? "").trim();
        const label = (card.label ?? "").trim();
        if (!big || !label) throw fail('stat card requires non-empty "big" and "label"');
        const labelWords = label.split(/\s+/).length;
        if (labelWords < 2 || labelWords > 4) {
          throw fail(`stat label must be 2-4 words explaining the number, got ${labelWords}: "${label.slice(0, 40)}"`);
        }
        const voNums = numberTokens(scene.voiceOver);
        const bigNums = [...numberTokens(big)].filter((n) => n.endsWith("%") || /\d/.test(n));
        const okNum = bigNums.some((n) => voNums.has(n) || voNums.has(n.replace("%", "")));
        if (!okNum) {
          throw fail(
            `stat.big "${big.slice(0, 30)}" contains a number that does not appear in this scene's voiceOver (invented numbers are forbidden)`,
          );
        }
      } else if (scene.sceneType === "list") {
        const items = card.items ?? [];
        if (items.length < 2 || items.length > 4) throw fail(`list card needs 2-4 items, got ${items.length}`);
        const itemText = (it: string | { text?: string }) => (typeof it === "string" ? it : (it.text ?? ""));
        if (items.some((it: string | { text?: string }) => itemText(it).trim().split(/\s+/).length > 4)) {
          throw fail("every list item must be at most 4 words");
        }
      } else if (scene.sceneType === "textcard") {
        const text = (card.text ?? "").trim();
        if (!text) throw fail('textcard requires non-empty "text"');
        if (text.split(/\s+/).length > 8) throw fail("textcard text must be at most 8 words");
      }
    }
  }
}

/** Production JSON Agent: script -> scene-by-scene production plan (v2). */
export async function runProductionAgent(input: ProductionInput): Promise<ProductionOutput> {
  const { output } = await runAgent<ProductionOutput>({
    videoJobId: input.videoJobId,
    agentName: "production",
    input: { script: input.script, durationTarget: input.durationTarget ?? "auto" },
    promptVersion: "v3",
    schema: ProductionOutputSchema,
    maxOutputTokens: env.productionMaxOutputTokens,
    // Both guards run in-loop: a rejection is stored as a failed attempt
    // (never cached) and retried with the error fed back into the prompt.
    validate: (out) => {
      assertAlignedProduction(out, input.script);
      assertProductionV2(out);
    },
  });
  return output;
}

/**
 * PROMPT-v2 Fase 3 — production agent v4 (motion-first), di belakang env
 * PRODUCTION_PROMPT_VERSION=v4 (default tetap v3: keluaran lama valid, tidak
 * ada regresi). LLM hanya memilih template + mengisi props terbatas (skema
 * zod satu sumber di validator — props liar ditolak oleh MotionSpecSchema).
 * Guard v4 = guard v3 + aturan motion (angka karangan di props ditolak).
 */
export async function runProductionAgentV4(
  input: ProductionInput & { brandName?: string; useMascot?: boolean },
): Promise<ProductionOutput> {
  const useMascot = input.useMascot !== false;
  const mascotInstruction = useMascot
    ? "Maskot AKTIF: scene motion boleh menampilkan maskot (biarkan mascot true/kosong)."
    : "Maskot NONAKTIF (pengguna mematikan): WAJIB set \"mascot\": false di SETIAP scene motion.";
  const { output } = await runAgent<ProductionOutput>({
    videoJobId: input.videoJobId,
    agentName: "production",
    input: {
      script: input.script,
      durationTarget: input.durationTarget ?? "auto",
      brandName: input.brandName ?? "Brand",
      useMascot: mascotInstruction,
    },
    promptVersion: "v4",
    schema: ProductionOutputSchema,
    maxOutputTokens: env.productionMaxOutputTokens,
    validate: (out) => {
      assertAlignedProduction(out, input.script);
      assertProductionV2(out);
      assertProductionFootageFirst(out);
      assertProductionMotion(out);
    },
  });
  // Opsi maskot dipaksakan deterministik: bila pengguna mematikan maskot,
  // TIDAK ADA scene motion yang boleh membawa maskot — apa pun keluaran LLM.
  if (!useMascot) {
    return {
      ...output,
      scenes: output.scenes.map((s) =>
        s.motion ? { ...s, motion: { ...s.motion, mascot: false } } : s,
      ),
    };
  }
  return output;
}

/** Pemilihan jalur produksi: env PRODUCTION_PROMPT_VERSION=v4 -> motion.
 * Dibaca lazy (fallback ke nilai env.ts) supaya flag bisa diubah dalam satu
 * proses (dipakai test offline; default env tetap v3 = perilaku lama). */
export function useProductionV4(): boolean {
  const raw = process.env.PRODUCTION_PROMPT_VERSION ?? env.productionPromptVersion;
  return raw === "v4";
}

/** Angka di string (untuk guard anti-angka-karangan di props motion). */
function digitsIn(s: string): string[] {
  return s.match(/\d+(?:[.,]\d+)?%?/g) ?? [];
}

/** Guard motion (v4): props angka harus datang dari naskah; bigNumber/value
 * berisi angka yang tidak ada di voiceOver scene -> tolak (retry). */
export function assertProductionMotion(production: ProductionOutput): void {
  for (const [i, scene] of production.scenes.entries()) {
    const motion = (scene as { motion?: { template: string; props?: Record<string, unknown> } }).motion;
    if (scene.sceneType !== "motion") continue;
    if (!motion) throw new Error(`Production guard v4: scene ${i} motion tanpa spec`);
    // Storyboard v2 sengaja tidak dibuat oleh production agent. Setelah VO dan
    // token tersedia, pipeline concept -> composition -> resolver yang membuatnya.
    const voNums = new Set(digitsIn(scene.voiceOver));
    const props = (motion.props ?? {}) as Record<string, unknown>;
    const badNumber = (value: string, field: string) => {
      const nums = digitsIn(value).filter((n) => !voNums.has(n));
      if (nums.length > 0) {
        throw new Error(
          `Production guard v4: scene ${i} motion.${field} "${value.slice(0, 24)}" memuat angka ${nums.join(", ")} yang tidak ada di voiceOver scene (angka karangan dilarang)`,
        );
      }
    };
    const cards = Array.isArray(props.cards) ? (props.cards as Array<{ bigNumber?: string }>) : [];
    for (const c of cards) if (c.bigNumber) badNumber(String(c.bigNumber), "bigNumber");
    const statValue = typeof props.value === "string" ? props.value : null;
    if (statValue) badNumber(statValue, "value");
  }
}

/** Type re-export for consumers that inspect scenes (timeline, renderer). */
export type ProductionScene = SceneOutput;
