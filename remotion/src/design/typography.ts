import type { CSSProperties } from "react";
import type { MotionTheme } from "./tokens";

// ---------------------------------------------------------------------------
// PROMPT-v2 Fase 2 — tipografi: pasangan sans + serif italic (untuk kata
// `emphasis`) + label mono kecil (HudLabel). Skala ukuran dirancang untuk
// kanvas 1080x1920.
//
// Font bundel lokal (remotion/public/fonts/, lisensi OFL — lihat
// src/design/fonts.ts) dimuat via ensureFonts() pada komposisi; stack di
// bawah memakai font bundel lebih dulu, fallback sistem untuk keamanan.
// ---------------------------------------------------------------------------

export const FONT_STACKS = {
  sans: '"Bricolage Grotesque"',
  serifItalic: '"Vikey Serif",Georgia,"Times New Roman","DejaVu Serif",serif',
  mono: '"JetBrains Mono"',
} as const;

/** Skala ukuran (px) untuk 1080x1920 — jangan hardcode ukuran di template. */
export const typeScale = {
  display: 96,
  title: 72,
  heading: 56,
  body: 44,
  caption: 30,
  hud: 22,
} as const;

/** Gaya kata emphasis: serif italic + warna aksen (referensi §1.1). */
export function emphasisStyle(theme: MotionTheme, baseSize?: number): CSSProperties {
  return {
    fontFamily: FONT_STACKS.serifItalic,
    fontStyle: "italic",
    fontWeight: 600,
    color: theme.accent,
    fontSize: baseSize ? Math.round(baseSize * 1.08) : undefined,
  };
}
