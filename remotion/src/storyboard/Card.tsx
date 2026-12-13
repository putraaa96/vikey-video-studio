import React from "react";
import type { BaseProps } from "./types";
import { STYLE_COLORS as C, textStyle } from "../../../core/storyboard/tokens";

/** Kartu gaya moodboard: border ink 6px + shadow keras; varian accent = border/shadow oranye. */
export const StoryboardCard: React.FC<BaseProps & { title?: string; mono?: string[]; variant?: "default" | "accent"; bars?: number; textAlign?: "left" | "center" }> = ({ id, resolved, title, mono = [], variant = "default", bars = 0, color, opacity = 1, textAlign }) => {
  const edge = variant === "accent" ? (color ?? C.accent) : C.ink;
  // "center": isi dipusatkan horizontal DAN vertikal (kartu handle/CTA); selain itu perilaku lama
  const centered = textAlign === "center" ? { display: "flex", flexDirection: "column" as const, justifyContent: "center", alignItems: "center", textAlign: "center" as const } : {};
  return (
    <div data-storyboard-id={id} style={{ position: "absolute", left: resolved.x, top: resolved.y, width: resolved.width, height: resolved.height, boxSizing: "border-box", padding: 28, overflow: "visible", background: C.paper, color: C.ink, border: `6px solid ${edge}`, boxShadow: `0 10px 0 ${edge}`, borderRadius: 28, opacity, transformOrigin: "center center", transform: `rotate(${resolved.rotation ?? 0}deg)`, ...centered }}>
      {title ? <div data-storyboard-text-token="cardTitle" style={{ ...textStyle("cardTitle", resolved.fontSize ?? 44), color: variant === "accent" ? edge : C.ink }}>{title}</div> : null}
      {mono.map((line, i) => <div data-storyboard-text-token="cardMono" key={i} style={{ ...textStyle("cardMono", 34), marginTop: 18, opacity: 0.85 }}>{line}</div>)}
      {bars > 0 ? <div style={{ marginTop: 24, height: Math.max(0, resolved.height - 140 - (title ? 56 : 0)), background: `repeating-linear-gradient(${C.bar} 0 20px, transparent 20px 40px)` }} /> : null}
    </div>
  );
};
