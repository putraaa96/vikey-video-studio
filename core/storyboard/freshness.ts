/**
 * Fase 3 — kesegaran storyboard per beat (murni, tanpa DB).
 *
 * Rantai hash per beat:
 *   scriptBeatHash (index+voiceOver) -> tokenManifestHash -> intentHash ->
 *   storyboardHash (semua sudah ada di storyboard_versions).
 *
 * Aturan:
 *  - `scriptBeatHashOf` mengubah teks beat menjadi hash; storyboard hanya
 *    sah untuk teks yang hash-nya sama.
 *  - `isSemanticallyStale` menolak komit baru yang teks beatnya berubah
 *    tetapi konsep (noun+verb) dan pola visualnya identik — ini penanda
 *    "visual generik yang diacak-ulang untuk script baru".
 *  - `staleScenes` membandingkan hash tersimpan dengan voiceOver sekarang;
 *    versi legacy (null) dianggap segar (dikecualikan) supaya job lama aman.
 */
import { createHash } from "node:crypto";
import { canonicalize } from "./hash.js";

export function scriptBeatHashOf(sceneIndex: number, voiceOver: string): string {
  return createHash("sha256").update(canonicalize({ index: sceneIndex, vo: voiceOver })).digest("hex");
}

/** Baca concept {noun, verb} dari intentJson versi lama (bentuk Storyboard v2). */
export function extractConcept(intent: unknown): { noun: string; verb: string | null } | null {
  const c = (intent as { concept?: { noun?: unknown; verb?: unknown } } | null)?.concept;
  if (!c || typeof c.noun !== "string" || !c.noun) return null;
  return { noun: c.noun, verb: typeof c.verb === "string" && c.verb ? c.verb : null };
}

export interface FreshnessRef {
  scriptBeatHash: string | null;
  pattern: string | null;
  concept: { noun: string; verb: string | null } | null;
}

/** true = teks beat berubah tetapi concept.noun/verb + pola visual identik. */
export function isSemanticallyStale(prev: FreshnessRef | null | undefined, next: FreshnessRef): boolean {
  if (!prev || !prev.scriptBeatHash) return false;
  if (prev.scriptBeatHash === next.scriptBeatHash) return false;
  if (!prev.concept || !next.concept) return false;
  if (prev.concept.noun !== next.concept.noun) return false;
  if ((prev.concept.verb ?? null) !== (next.concept.verb ?? null)) return false;
  if (!prev.pattern || prev.pattern !== next.pattern) return false;
  return true;
}

/** Scene yang storyboard tersimpannya basi terhadap voiceOver sekarang. */
export function staleScenes(scenes: Array<{ sceneIndex: number; voiceOver: string; scriptBeatHash: string | null }>): number[] {
  return scenes
    .filter((s) => s.scriptBeatHash !== null && s.scriptBeatHash !== scriptBeatHashOf(s.sceneIndex, s.voiceOver))
    .map((s) => s.sceneIndex);
}
