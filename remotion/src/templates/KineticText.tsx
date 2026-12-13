import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import type { KineticTextProps } from "./schema";
import type { MotionTheme } from "../design/tokens";
import { emphasisStyle, FONT_STACKS, typeScale } from "../design/typography";
import type { WordTiming } from "../timeline-types";

// ---------------------------------------------------------------------------
// PROMPT-v2 Fase 2 — komposisi uji gerbang: kinetic_text SEDERHANA.
// Versi penuh (cue-driven, sinkron wordTimings backend, safe-area penuh)
// jadi template wajib di Fase 3; komponen ini adalah fondasinya:
// kata muncul saat "diucapkan", kata emphasis tampil serif italic + aksen.
// ---------------------------------------------------------------------------

/** Estimasi windows kata untuk komposisi uji TANPA wordTimings backend
 * (proporsional jumlah huruf). Jalur produksi SELALU memakai timings dari
 * backend (audio master clock, Fase 0) — fallback ini hanya untuk uji. */
export function estimateWordTimings(text: string, durationMs: number): WordTiming[] {
  const words = (text ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0 || durationMs <= 0) return [];
  const totalWeight = words.reduce((a, w) => a + Math.max(1, w.length), 0);
  let cursor = 0;
  return words.map((w) => {
    const dur = Math.max(60, Math.round((Math.max(1, w.length) / totalWeight) * durationMs));
    const t = { word: w, startMs: cursor, endMs: cursor + dur };
    cursor += dur;
    return t;
  });
}

function isEmphasisWord(word: string, emphasis: string[]): boolean {
  const norm = word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  return emphasis.some((e) => {
    const ne = e.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    return ne.length >= 4 && (norm.startsWith(ne) || ne.startsWith(norm));
  });
}

export const KineticText: React.FC<
  KineticTextProps & {
    theme: MotionTheme;
    /** wordTimings scene-relatif (ms) dari backend; tanpa ini pakai estimasi. */
    wordTimings?: WordTiming[];
    durationInFrames?: number;
  }
> = ({ text, emphasis, theme, wordTimings, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames: compFrames } = useVideoConfig();
  const totalMs = Math.round(((durationInFrames ?? compFrames) * 1000) / fps);
  const timings = wordTimings && wordTimings.length > 0 ? wordTimings : estimateWordTimings(text, totalMs);
  const nowMs = Math.round((frame * 1000) / fps);

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
      <div
        style={{
          fontFamily: FONT_STACKS.sans,
          fontWeight: 700,
          fontSize: typeScale.title,
          lineHeight: 1.25,
          color: theme.text,
          textAlign: "center",
          maxWidth: "92%",
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          gap: "0 0.35em",
        }}
      >
        {timings.map((t) => {
          const revealed = nowMs >= t.startMs;
          const active = nowMs >= t.startMs && nowMs < t.endMs;
          const emph = isEmphasisWord(t.word, emphasis);
          const pop = active ? interpolate(nowMs, [t.startMs, t.startMs + 120], [1.06, 1], { extrapolateRight: "clamp" }) : 1;
          return (
            <span
              key={`${t.word}-${t.startMs}`}
              style={{
                opacity: revealed ? 1 : 0.14,
                transform: `translateY(${active ? -6 : 0}px) scale(${pop})`,
                display: "inline-block",
                ...(emph ? emphasisStyle(theme, typeScale.title) : {}),
              }}
            >
              {t.word}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
