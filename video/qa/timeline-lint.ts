import { env } from "../../core/env.js";
import type { Timeline, TimelineScene } from "../timeline/index.js";
import { cueStart, normalizeCueToken } from "../timeline/cues.js";

/**
 * Fase 0 — QA timing MURNI (tanpa LLM, tanpa I/O): menilai timeline hasil
 * buildTimeline sebelum render. Dipakai review (Fase 4) dan test fixture.
 *
 * Aturan:
 *  - DEAD_AIR           : hening tak terencana > 0.4s (celah antar kata di
 *                         dalam rentang suara, hening awal sebelum kata
 *                         pertama, atau ekor melewati voiceEndMs + toleransi).
 *  - OVERLAY_BEFORE_CUE : overlay kartu (item bentuk objek dengan `cue` dan
 *                         jadwal `startMs`) muncul SEBELUM frasa pemicunya
 *                         diucapkan.
 *  - TEXT_OVERLAP       : wordTimings bertumpuk (start[i] < end[i-1]) — sumber
 *                         subtitle yang saling menimpa.
 *  - CUE_MISSING        : cue dideklarasikan tapi frasa tidak ditemukan di
 *                         narasi (fallback proporsional + tandai untuk QA).
 *  - SCENE_TOO_SHORT    : durasi scene < sceneMinDurationS.
 */

export type LintCode = "DEAD_AIR" | "OVERLAY_BEFORE_CUE" | "TEXT_OVERLAP" | "CUE_MISSING" | "SCENE_TOO_SHORT";
export type LintSeverity = "high" | "medium" | "low";

export interface LintIssue {
  code: LintCode;
  sceneIndex: number;
  tSecond: number;
  message: string;
  severity: LintSeverity;
}

const DEAD_AIR_GAP_MS = 400;
/** Tail gap terencana (0.15s) + toleransi hening di bawah ambang trim. */
const TAIL_TOLERANCE_MS = 400 + env.sceneTailGapS * 1000;

/** Item kartu: string lama ATAU objek bercue (kompatibel mundur, Fase 1). */
export type CardItem = string | { text: string; cue?: string; startMs?: number };

const DEAD_AIR_LEAD_MS = 400;

export function lintScene(scene: TimelineScene, sceneDurMs: number): LintIssue[] {
  const issues: LintIssue[] = [];
  const words = scene.wordTimings ?? [];
  const voiceStart = scene.voiceStartMs ?? 0;
  const voiceEnd = scene.voiceEndMs ?? (words.length ? words[words.length - 1].endMs : sceneDurMs);

  // --- SCENE_TOO_SHORT ------------------------------------------------------
  if (sceneDurMs < env.sceneMinDurationS * 1000 - 50) {
    issues.push({
      code: "SCENE_TOO_SHORT",
      sceneIndex: scene.sceneIndex,
      tSecond: Number((scene.startSecond).toFixed(2)),
      message: `durasi scene ${(sceneDurMs / 1000).toFixed(2)}s < minimum ${env.sceneMinDurationS}s`,
      severity: "medium",
    });
  }

  if (words.length > 0) {
    // --- DEAD_AIR: lead -----------------------------------------------------
    if (words[0].startMs - voiceStart > DEAD_AIR_LEAD_MS) {
      issues.push({
        code: "DEAD_AIR",
        sceneIndex: scene.sceneIndex,
        tSecond: Number((scene.startSecond + words[0].startMs / 1000).toFixed(2)),
        message: `hening ${((words[0].startMs - voiceStart) / 1000).toFixed(2)}s sebelum kata pertama`,
        severity: "medium",
      });
    }
    // --- DEAD_AIR: celah antar kata -----------------------------------------
    for (let i = 1; i < words.length; i++) {
      const gap = words[i].startMs - words[i - 1].endMs;
      if (gap > DEAD_AIR_GAP_MS) {
        issues.push({
          code: "DEAD_AIR",
          sceneIndex: scene.sceneIndex,
          tSecond: Number((scene.startSecond + words[i].startMs / 1000).toFixed(2)),
          message: `hening tak terencana ${(gap / 1000).toFixed(2)}s sebelum "${words[i].word}"`,
          severity: gap > 700 ? "high" : "medium",
        });
      }
    }
    // --- DEAD_AIR: ekor -----------------------------------------------------
    // voiceEndMs eksplisit = durasi suara TERUKUR: ekor scene setelah itu
    // adalah hening nyata meski kata masih membentang di atasnya (pola lama).
    const speechEnd = scene.voiceEndMs !== undefined ? scene.voiceEndMs : words[words.length - 1].endMs;
    const tail = sceneDurMs - speechEnd;
    if (tail > TAIL_TOLERANCE_MS) {
      issues.push({
        code: "DEAD_AIR",
        sceneIndex: scene.sceneIndex,
        tSecond: Number((scene.startSecond + speechEnd / 1000).toFixed(2)),
        message: `hening ekor ${(tail / 1000).toFixed(2)}s melewati akhir suara`,
        severity: tail > 900 ? "high" : "medium",
      });
    }
    // --- TEXT_OVERLAP ---------------------------------------------------------
    for (let i = 1; i < words.length; i++) {
      if (words[i].startMs < words[i - 1].endMs - 1) {
        issues.push({
          code: "TEXT_OVERLAP",
          sceneIndex: scene.sceneIndex,
          tSecond: Number((scene.startSecond + words[i].startMs / 1000).toFixed(2)),
          message: `kata "${words[i].word}" mulai sebelum "${words[i - 1].word}" selesai`,
          severity: "high",
        });
        break; // satu laporan per scene cukup
      }
    }
  }

  // --- OVERLAY_BEFORE_CUE + CUE_MISSING (item kartu bercue) -----------------
  const items = (scene.card?.items ?? []) as CardItem[];
  for (const item of items) {
    if (typeof item === "string" || !item.cue) continue;
    const cueMs = cueStart(words, item.cue);
    if (cueMs === null) {
      issues.push({
        code: "CUE_MISSING",
        sceneIndex: scene.sceneIndex,
        tSecond: Number(scene.startSecond.toFixed(2)),
        message: `cue "${item.cue}" tidak ditemukan di narasi (fallback proporsional)`,
        severity: "low",
      });
    } else if (item.startMs !== undefined && item.startMs < cueMs - 10) {
      issues.push({
        code: "OVERLAY_BEFORE_CUE",
        sceneIndex: scene.sceneIndex,
        tSecond: Number((scene.startSecond + item.startMs / 1000).toFixed(2)),
        message: `overlay "${item.text}" muncul ${((cueMs - item.startMs) / 1000).toFixed(2)}s sebelum cue "${item.cue}" diucapkan`,
        severity: "high",
      });
    }
  }

  return issues;
}

export function lintTimeline(timeline: Timeline): LintIssue[] {
  const issues: LintIssue[] = [];
  for (const scene of timeline.scenes) {
    issues.push(...lintScene(scene, (scene.endSecond - scene.startSecond) * 1000));
  }
  return issues;
}

export { normalizeCueToken };
