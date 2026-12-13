import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import type { MotionTheme } from "./tokens";
import { FONT_STACKS, typeScale } from "./typography";

// ---------------------------------------------------------------------------
// PROMPT-v2 Fase 2 — HudLabel: teks mono kecil di pojok atas / kartu
// (referensi §1.1: "label HUD"). Masuk dengan opacity saja (murah, §4.3).
// ---------------------------------------------------------------------------

export const HudLabel: React.FC<{
  label: string;
  theme: MotionTheme;
  align?: "left" | "right";
}> = ({ label, theme, align = "left" }) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 8], [0, 1], { extrapolateRight: "clamp" });

  return (
    <div
      style={{
        fontFamily: FONT_STACKS.mono,
        fontSize: typeScale.hud,
        letterSpacing: 2,
        textTransform: "uppercase",
        color: theme.textDim,
        textAlign: align === "right" ? "right" : "left",
        opacity,
        whiteSpace: "nowrap",
      }}
    >
      {label}
    </div>
  );
};
