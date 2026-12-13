import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";

// ---------------------------------------------------------------------------
// PROMPT-v2 Fase 2 — SceneTransition: 3 transisi murah antar scene, HANYA
// transform/opacity (§4.3; `wipe` memakai clip-path inset, tetap tanpa
// filter/blur/shadow). Dipilih DETERMINISTIK dari tipe scene (bukan LLM).
// ---------------------------------------------------------------------------

export type TransitionKind = "slide" | "wipe" | "fade";

/** Pemilihan deterministik dari tipe scene — fungsi murni, mudah diuji. */
export function transitionForSceneType(sceneType: string | undefined | null): TransitionKind {
  switch (sceneType) {
    case "hook":
    case "kinetic_text":
      return "slide";
    case "list":
    case "stat":
      return "wipe";
    default:
      // textcard, broll, cta, penutup, tak dikenal
      return "fade";
  }
}

export const SceneTransition: React.FC<{
  kind?: TransitionKind;
  /** Alternatif deklaratif: tentukan kind dari sceneType (menang atas kind). */
  sceneType?: string;
  frames?: number;
  children: React.ReactNode;
}> = ({ kind, sceneType, frames = 12, children }) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const resolved = sceneType ? transitionForSceneType(sceneType) : (kind ?? "fade");

  const t = interpolate(frame, [0, frames], [0, 1], {
    extrapolateRight: "clamp",
    extrapolateLeft: "clamp",
  });
  // Keluar tipis di akhir scene supaya potongan antar scene tidak keras total.
  const out = interpolate(frame, [durationInFrames - 5, durationInFrames - 1], [0, 1], {
    extrapolateRight: "clamp",
    extrapolateLeft: "clamp",
  });
  const opacity = t * (1 - out * 0.9);

  let style: React.CSSProperties = { opacity };
  if (resolved === "slide") {
    style = { ...style, transform: `translateX(${(1 - t) * 80}px)` };
  } else if (resolved === "wipe") {
    style = { ...style, clipPath: `inset(0 ${(1 - t) * 100}% 0 0)` };
  }

  return (
    <AbsoluteFill style={style}>
      {children}
    </AbsoluteFill>
  );
};
