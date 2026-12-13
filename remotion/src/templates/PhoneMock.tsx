import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import type { PhoneMockProps } from "./schema";
import type { MotionTheme } from "../design/tokens";
import { FONT_STACKS, typeScale } from "../design/typography";
import { HudLabel } from "../design/HudLabel";
import { CONTENT_BOXES } from "../design/mascot-layout";
import { msToFrame, revealTimes } from "./schedule";
import type { WordTiming } from "../timeline-types";

// ---------------------------------------------------------------------------
// PROMPT-v2 Fase 3 — phone_mock: bingkai HP (CSS sederhana, tanpa filter
// berat §4.3) berisi layar UI dari props terbatas: header, 2-4 baris item
// (teks + tag), tombol aksi; kursor bergerak ke tombol pada cue (fallback
// proporsional pada rentang suara). Baris muncul berurutan pada rentang
// suara (audio master clock). Geometri konten = CONTENT_BOXES.phone_mock
// (satu sumber dengan test layout maskot).
// ---------------------------------------------------------------------------

type Props = PhoneMockProps & {
  theme: MotionTheme;
  wordTimings?: WordTiming[];
  durationInFrames?: number;
};

export const PhoneMock: React.FC<Props> = ({ header, subheader, rows, actionLabel, actionCue, theme, wordTimings, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames: compFrames } = useVideoConfig();
  const totalMs = Math.round(((durationInFrames ?? compFrames) * 1000) / fps);

  const box = CONTENT_BOXES.phone_mock;
  const rowReveals = revealTimes(rows.map(() => undefined), wordTimings, totalMs);
  const cursorReveal = revealTimes([actionCue], wordTimings, totalMs)[0];
  const cursorFrame = msToFrame(cursorReveal.startMs, fps);
  const cursorT = interpolate(frame, [cursorFrame, cursorFrame + 18], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill>
      {/* Label HUD di atas bingkai, masih di dalam safe area. */}
      <div style={{ position: "absolute", left: box.left, top: box.top - 56 }}>
        <HudLabel label={`demo · ${header}`} theme={theme} />
      </div>
      {/* Bingkai HP — CSS sederhana. */}
      <div
        style={{
          position: "absolute",
          left: box.left,
          top: box.top,
          width: box.right - box.left,
          height: box.bottom - box.top,
          borderRadius: 48,
          border: `8px solid ${theme.surfaceBorder}`,
          backgroundColor: theme.surface,
          overflow: "hidden",
        }}
      >
        {/* Notch. */}
        <div
          style={{
            position: "absolute",
            top: 14,
            left: "50%",
            transform: "translateX(-50%)",
            width: 120,
            height: 18,
            borderRadius: 9,
            backgroundColor: theme.surfaceBorder,
          }}
        />
        {/* Header. */}
        <div style={{ padding: "64px 36px 12px" }}>
          <div
            style={{
              fontFamily: FONT_STACKS.sans,
              fontWeight: 700,
              fontSize: 38,
              color: theme.text,
            }}
          >
            {header}
          </div>
          {subheader ? (
            <div style={{ fontFamily: FONT_STACKS.sans, fontSize: typeScale.caption, color: theme.textDim, marginTop: 6 }}>
              {subheader}
            </div>
          ) : null}
        </div>
        {/* Baris item: muncul berurutan pada rentang suara. */}
        <div style={{ padding: "8px 36px", display: "flex", flexDirection: "column", gap: 18 }}>
          {rows.map((r, i) => {
            const rf = msToFrame(rowReveals[i].startMs, fps);
            const t = interpolate(frame, [rf, rf + 12], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
            return (
              <div
                key={`${r.title}-${i}`}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 14,
                  opacity: t,
                  transform: `translateY(${(1 - t) * 16}px)`,
                }}
              >
                <div style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: theme.accent, opacity: 0.85 }} />
                <div style={{ fontFamily: FONT_STACKS.sans, fontSize: 30, color: theme.text, flex: 1 }}>{r.title}</div>
                {r.tag ? (
                  <div
                    style={{
                      fontFamily: FONT_STACKS.mono,
                      fontSize: 18,
                      color: theme.onAccent,
                      backgroundColor: theme.accent,
                      padding: "4px 12px",
                      borderRadius: 999,
                    }}
                  >
                    {r.tag}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
        {/* Tombol aksi. */}
        <div
          style={{
            position: "absolute",
            left: 36,
            right: 36,
            bottom: 44,
            height: 84,
            borderRadius: 24,
            backgroundColor: theme.accent,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <div style={{ fontFamily: FONT_STACKS.sans, fontWeight: 700, fontSize: 32, color: theme.onAccent }}>
            {actionLabel}
          </div>
        </div>
        {/* Kursor: bergerak ke tombol pada cue (transform saja, §4.3). */}
        <svg
          width={44}
          height={44}
          viewBox="0 0 44 44"
          style={{
            position: "absolute",
            bottom: 150,
            right: 60,
            transform: `translate(${cursorT * -210}px, ${cursorT * 78}px)`,
          }}
        >
          <path d="M 6 4 L 34 22 L 20 24 L 26 38 L 19 40 L 14 26 L 6 32 Z" fill={theme.text} stroke={theme.surface} strokeWidth={2} />
        </svg>
      </div>
    </AbsoluteFill>
  );
};
