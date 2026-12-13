/**
 * Bangun props StoryboardScene dari kasus fixture pola `scene` (scene-cases / scene-gallery):
 * timing kata sintetis (340 ms/kata), buildPattern + commitStoryboard (resolver + lint).
 * Dipakai scripts/preview-scene.ts dan scripts/bench-scene.ts.
 */
import { VoiceAssetSchema, type StyleBible } from "../../core/storyboard/schema.js";
import { commitStoryboard } from "../../core/storyboard/commit.js";
import { PatternChoiceSchema, buildPattern, choiceIntegrityIssue } from "../../core/storyboard/patterns.js";
import type { createFontkitMetrics } from "../../core/storyboard/font-metrics.js";

export const SCENE_FPS = 30;
export const SCENE_WORD_MS = 340;
export const SCENE_LEAD_MS = 250;

export type SceneCase = { name: string; vo: string; choice: unknown; stillWords: string[] };

export function buildSceneCase(c: SceneCase, bible: StyleBible, metrics: ReturnType<typeof createFontkitMetrics>) {
  const words = c.vo.split(" ");
  const tokens = words.map((w, i) => ({ tokenId: `vo0:t${i}`, index: i, text: w, startMs: SCENE_LEAD_MS + i * SCENE_WORD_MS, endMs: SCENE_LEAD_MS + i * SCENE_WORD_MS + 300 }));
  const voice = VoiceAssetSchema.parse({ voiceAssetId: "vo0", tokens });
  const choice = PatternChoiceSchema.parse(c.choice);
  const issue = choiceIntegrityIssue(choice, c.vo);
  if (issue) throw new Error(`${c.name}: integritas ditolak: ${issue}`);
  const value = {
    version: "2.0", sceneId: "v-1", voiceAssetId: "vo0", styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas,
    beat: { index: 1, startTokenId: tokens[0].tokenId, endTokenId: tokens[tokens.length - 1].tokenId, vo: c.vo },
    background: { color: "bg", pattern: "dots", driftPct: 2 },
    elements: buildPattern(choice, { tokens, captionMode: "pages", keywordTokenId: tokens[Math.floor(tokens.length / 2)].tokenId }),
  };
  const r = commitStoryboard({ value, bible, voice, metrics, alignmentSource: "whisper" });
  if (r.status !== "PASS") throw new Error(`${c.name}: commit ${r.status}: ${r.issues.filter((i) => i.level === "error").map((i) => `${i.path ?? ""} ${i.message}`).join("; ")}`);
  const warnings = r.issues.filter((i) => i.level !== "error").map((w) => w.message);
  const wordTimings = tokens.map((t) => ({ word: t.text, startMs: t.startMs, endMs: t.endMs }));
  const durationInFrames = Math.ceil(((SCENE_LEAD_MS + words.length * SCENE_WORD_MS + 1600) / 1000) * SCENE_FPS);
  return { props: { storyboard: r.storyboard, wordTimings, brandAccent: null, durationInFrames }, words, warnings };
}
