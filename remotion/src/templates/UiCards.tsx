import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import type { UiCardsProps } from "./schema";
import type { MotionTheme } from "../design/tokens";
import { FONT_STACKS, typeScale } from "../design/typography";
import { HudLabel } from "../design/HudLabel";
import { CONTENT_BOXES } from "../design/mascot-layout";
import { msToFrame, revealTimes } from "./schedule";
import type { WordTiming } from "../timeline-types";

// ---------------------------------------------------------------------------
// PROMPT-v2 Fase 3 — ui_cards: 1-3 kartu gaya dashboard (judul + HudLabel +
// daftar item; angka besar HANYA bila datang dari brief/naskah — template
// tidak mengarang angka, §4.2). Kartu muncul berurutan pada rentang suara
// (slide + fade, transform/opacity saja §4.3). Geometri = CONTENT_BOXES.
// ---------------------------------------------------------------------------

type Props = UiCardsProps & {
  theme: MotionTheme;
  wordTimings?: WordTiming[];
  durationInFrames?: number;
};

export const UiCards: React.FC<Props> = ({ cards, theme, wordTimings, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames: compFrames } = useVideoConfig();
  const totalMs = Math.round(((durationInFrames ?? compFrames) * 1000) / fps);

  const box = CONTENT_BOXES.ui_cards;
  const reveals = revealTimes(cards.map((c) => c.hud), wordTimings, totalMs);
  const gap = 24;
  const cardH = Math.floor(((box.bottom - box.top) - gap * (cards.length - 1)) / cards.length);

  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: box.left, top: box.top - 56 }}>
        <HudLabel label="manfaat" theme={theme} />
      </div>
      {cards.map((c, i) => {
        const rf = msToFrame(reveals[i].startMs, fps);
        const t = interpolate(frame, [rf, rf + 14], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        return (
          <div
            key={`${c.title}-${i}`}
            style={{
              position: "absolute",
              left: box.left,
              top: box.top + i * (cardH + gap),
              width: box.right - box.left,
              height: cardH,
              borderRadius: 24,
              border: `2px solid ${theme.surfaceBorder}`,
              backgroundColor: theme.surface,
              padding: "28px 36px",
              opacity: t,
              transform: `translateY(${(1 - t) * 24}px)`,
            }}
          >
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 24 }}>
              <div
                style={{
                  fontFamily: FONT_STACKS.sans,
                  fontWeight: 700,
                  fontSize: typeScale.heading,
                  color: theme.text,
                }}
              >
                {c.title}
              </div>
              {c.bigNumber ? (
                <div
                  style={{
                    fontFamily: FONT_STACKS.sans,
                    fontWeight: 700,
                    fontSize: typeScale.display,
                    color: theme.accent,
                    lineHeight: 1,
                  }}
                >
                  {c.bigNumber}
                </div>
              ) : null}
            </div>
            {c.items.length > 0 ? (
              <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 10 }}>
                {c.items.map((it, k) => (
                  <div key={k} style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <div style={{ width: 14, height: 14, borderRadius: 4, backgroundColor: theme.accent }} />
                    <div style={{ fontFamily: FONT_STACKS.sans, fontSize: typeScale.body, color: theme.textDim }}>{it}</div>
                  </div>
                ))}
              </div>
            ) : null}
            {c.hud ? (
              <div style={{ position: "absolute", right: 36, bottom: 20 }}>
                <HudLabel label={c.hud} theme={theme} align="right" />
              </div>
            ) : null}
          </div>
        );
      })}
    </AbsoluteFill>
  );
};
