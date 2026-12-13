import React from "react";
import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { CtaCardProps } from "./schema";
import type { MotionTheme } from "../design/tokens";
import { FONT_STACKS, typeScale } from "../design/typography";
import { HudLabel } from "../design/HudLabel";
import { CONTENT_BOXES } from "../design/mascot-layout";
import { msToFrame, revealTimes } from "./schedule";
import type { WordTiming } from "../timeline-types";

// ---------------------------------------------------------------------------
// PROMPT-v2 Fase 3 — cta_card (brand_end): wordmark `brandName` serif besar +
// tagline + ringkasan <= 3 poin + tombol CTA dari brief (bukan karangan
// template). Poin muncul berurutan pada rentang suara; tombol muncul setelah
// poin terakhir (spring). Tema light/dark.
// ---------------------------------------------------------------------------

type Props = CtaCardProps & {
  theme: MotionTheme;
  wordTimings?: WordTiming[];
  durationInFrames?: number;
};

export const CtaCard: React.FC<Props> = ({ brandName, tagline, points, ctaText, theme, wordTimings, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames: compFrames } = useVideoConfig();
  const totalMs = Math.round(((durationInFrames ?? compFrames) * 1000) / fps);

  const box = CONTENT_BOXES.cta_card;
  const reveals = revealTimes(points.map(() => undefined), wordTimings, totalMs);
  const lastPointFrame = points.length > 0 ? msToFrame(reveals[reveals.length - 1].startMs, fps) : 0;
  const btnFrame = lastPointFrame + Math.round(fps * 0.25);
  const btnT = spring({ frame: frame - btnFrame, fps, config: { damping: 12, stiffness: 110 }, durationInFrames: 20 });

  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: box.left, top: box.top - 56 }}>
        <HudLabel label="penutup" theme={theme} />
      </div>
      <div
        style={{
          position: "absolute",
          left: box.left,
          top: box.top,
          width: box.right - box.left,
          height: box.bottom - box.top,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 28,
        }}
      >
        {/* Wordmark serif besar (referensi §1.1: penutup wordmark). */}
        <div
          style={{
            fontFamily: FONT_STACKS.serifItalic,
            fontStyle: "italic",
            fontWeight: 700,
            fontSize: typeScale.display,
            color: theme.text,
            lineHeight: 1.05,
          }}
        >
          {brandName}
        </div>
        {tagline ? (
          <div style={{ fontFamily: FONT_STACKS.sans, fontSize: typeScale.heading, color: theme.textDim, lineHeight: 1.3 }}>
            {tagline}
          </div>
        ) : null}
        {/* Ringkasan <= 3 poin, muncul berurutan. */}
        <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 6 }}>
          {points.map((p, i) => {
            const rf = msToFrame(reveals[i].startMs, fps);
            const appear = frame >= rf ? Math.min(1, (frame - rf) / 12) : 0;
            return (
              <div
                key={`${p}-${i}`}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 14,
                  opacity: appear,
                  transform: `translateY(${(1 - appear) * 16}px)`,
                }}
              >
                <div style={{ width: 16, height: 16, borderRadius: "50%", backgroundColor: theme.accent }} />
                <div style={{ fontFamily: FONT_STACKS.sans, fontSize: typeScale.body, color: theme.text }}>{p}</div>
              </div>
            );
          })}
        </div>
        {/* Tombol CTA (dari brief). */}
        <div
          style={{
            alignSelf: "flex-start",
            marginTop: 14,
            padding: "22px 56px",
            borderRadius: 999,
            backgroundColor: theme.accent,
            opacity: Math.max(0, Math.min(1, btnT)),
            transform: `scale(${Math.max(0.85, Math.min(1, btnT))})`,
          }}
        >
          <div style={{ fontFamily: FONT_STACKS.sans, fontWeight: 700, fontSize: typeScale.heading, color: theme.onAccent }}>
            {ctaText}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
