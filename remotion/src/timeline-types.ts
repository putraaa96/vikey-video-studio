import type { MotionSpec } from "./templates/schema";

// ---------------------------------------------------------------------------
// PROMPT-v2 Fase 2 — mirror TIPE dari `video/timeline/index.ts` (kontrak §3:
// `Timeline`/`TimelineScene` tidak boleh berubah kecuali field opsional).
// Sengaja mirror (bukan import) karena modul backend menarik prisma/db ke
// bundel Remotion. Props JSON pada saat render divalidasi zod di sisi yang
// membutuhkan; bentuk TS ini hanya untuk kenyamanan compile.
// ---------------------------------------------------------------------------

export interface WordTiming {
  word: string;
  startMs: number;
  endMs: number;
}

export interface TimelineShot {
  shotIndex: number;
  startSecond: number;
  endSecond: number;
  visualDirection: string;
  assetUrl: string;
  assetLocalPath?: string;
  assetProvider?: string;
  assetType: "video" | "image";
  queryUsed: string;
  matchLevel?: string;
  searchTier?: string;
  isNeutralFallback?: boolean;
  isCardBg?: boolean;
}

export interface TimelineScene {
  sceneIndex: number;
  sceneType: string; // "broll" | "stat" | "list" | "textcard" | ("motion" di Fase 3)
  startSecond: number;
  endSecond: number;
  voiceOver: string;
  voiceOverPath: string;
  textOverlay: string;
  wordTimings: WordTiming[];
  voiceStartMs?: number;
  voiceEndMs?: number;
  card?: { big?: string; label?: string; items?: Array<string | { text: string; cue?: string }>; text?: string };
  /** Fase 3 memakai ini penuh; Fase 2 sudah divalidasi zod bila ada. */
  motion?: MotionSpec;
  storyboard?: {
    version: "1.0";
    canvas: { width: 1080; height: 1920 };
    layout: string;
    background?: string;
    elements: Array<Record<string, unknown>>;
  };
  shots: TimelineShot[];
}

export interface TimelineRenderConfig {
  palette?: { bg0: string; bg1: string; accent: string } | null;
  music?: string;
  subtitle?: { fontSizeScale?: number; position?: "bottom" | "top" };
}

// Type alias (bukan interface) supaya bisa dipakai sebagai props komponen
// Remotion (butuh kompatibel Record<string, unknown>).
export type Timeline = {
  videoJobId: string;
  fps: number;
  width: number;
  height: number;
  totalDurationSeconds: number;
  clips: unknown[]; // legacy flat view (FFmpeg fallback); tidak dirender Remotion
  scenes: TimelineScene[];
  renderConfig?: TimelineRenderConfig;
};

/** Timeline contoh untuk komposisi/defaultProps (tanpa DB, tanpa audio). */
export function exampleTimeline(videoJobId = "preview"): Timeline {
  return {
    videoJobId,
    fps: 30,
    width: 1080,
    height: 1920,
    totalDurationSeconds: 3,
    clips: [],
    scenes: [
      {
        sceneIndex: 0,
        sceneType: "textcard",
        startSecond: 0,
        endSecond: 3,
        voiceOver: "",
        voiceOverPath: "",
        textOverlay: "",
        wordTimings: [],
        shots: [],
      },
    ],
  };
}
