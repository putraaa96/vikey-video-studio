import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { ChecklistProps } from "./schema";
import type { MotionTheme } from "../design/tokens";
import { FONT_STACKS, typeScale } from "../design/typography";
import { HudLabel } from "../design/HudLabel";
import { CONTENT_BOXES } from "../design/mascot-layout";
import { msToFrame, revealTimes } from "./schedule";
import type { WordTiming } from "../timeline-types";

// ---------------------------------------------------------------------------
// PROMPT-v2 Fase 3 — checklist: item TIDAK terlihat sebelum cue frasa
// pemicunya, muncul + tercentang TEPAT saat cue diucapkan (cueStart, satu
// algoritma dengan jalur ASS). Cue tak ketemu -> fallback proporsional pada
// rentang suara (cueMissing tersedia untuk QA via schedule). Tombol "Simpan"
// muncul setelah item terakhir. Hanya transform/opacity (§4.3).
// ---------------------------------------------------------------------------

type Props = ChecklistProps & {
  theme: MotionTheme;
  wordTimings?: WordTiming[];
  durationInFrames?: number;
};

export const Checklist: React.FC<Props> = ({ title, items, actionLabel, theme, wordTimings, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames: compFrames } = useVideoConfig();
  const totalMs = Math.round(((durationInFrames ?? compFrames) * 1000) / fps);

  const box = CONTENT_BOXES.checklist;
  const reveals = revealTimes(items.map((it) => it.cue ?? it.text), wordTimings, totalMs);
  const lastItemFrame = msToFrame(reveals[reveals.length - 1].startMs, fps);
  const saveFrame = lastItemFrame + Math.round(fps * 0.3);
  const saveT = spring({ frame: frame - saveFrame, fps, config: { damping: 12, stiffness: 120 }, durationInFrames: 18 });

  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: box.left, top: box.top - 56 }}>
        <HudLabel label={title ?? "checklist"} theme={theme} />
      </div>
      <div
        style={{
          position: "absolute",
          left: box.left,
          top: box.top,
          width: box.right - box.left,
          height: box.bottom - box.top,
          borderRadius: 28,
          border: `2px solid ${theme.surfaceBorder}`,
          backgroundColor: theme.surface,
          padding: "34px 40px 110px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-evenly",
        }}
      >
        {items.map((it, i) => {
          const rf = msToFrame(reveals[i].startMs, fps);
          const t = interpolate(frame, [rf, rf + 12], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
          const checkT = interpolate(frame, [rf + 4, rf + 16], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
          return (
            <div
              key={`${it.text}-${i}`}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 22,
                opacity: t,
                transform: `translateY(${(1 - t) * 18}px)`,
              }}
            >
              {/* Kotak centang: terisi aksen + tanda centang saat item muncul. */}
              <div
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: 14,
                  border: `3px solid ${checkT > 0.5 ? theme.accent : theme.surfaceBorder}`,
                  backgroundColor: checkT > 0.5 ? theme.accent : "transparent",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <svg width={30} height={30} viewBox="0 0 30 30" style={{ opacity: checkT, transform: `scale(${0.6 + checkT * 0.4})` }}>
                  <path d="M 6 16 L 13 23 L 24 8" fill="none" stroke={theme.onAccent} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
              <div style={{ fontFamily: FONT_STACKS.sans, fontSize: typeScale.body, color: theme.text }}>{it.text}</div>
            </div>
          );
        })}
        {/* Tombol simpan: muncul setelah item terakhir tercentang. */}
        <div
          style={{
            position: "absolute",
            right: 40,
            bottom: 34,
            padding: "18px 44px",
            borderRadius: 999,
            backgroundColor: theme.accent,
            opacity: Math.max(0, Math.min(1, saveT)),
            transform: `scale(${Math.max(0.8, Math.min(1, saveT))})`,
          }}
        >
          <div style={{ fontFamily: FONT_STACKS.sans, fontWeight: 700, fontSize: 34, color: theme.onAccent }}>{actionLabel}</div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
