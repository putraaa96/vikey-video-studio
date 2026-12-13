import React from "react";
import type { BaseProps } from "./types";
import { STYLE_COLORS as C, textStyle } from "../../../core/storyboard/tokens";
import { accentText, wordsText, type WordMotionProps } from "./Elements";

export const StoryboardHeading: React.FC<BaseProps & { text: string; accent?: string[]; words?: WordMotionProps; underline?: number | null; textAlign?: "left" | "center" }> = ({ id, resolved, text, accent = [], color = C.ink, opacity = 1, words = null, underline = null, textAlign }) => (
  <div data-storyboard-id={id} style={{ position: "absolute", left: resolved.x, top: resolved.y, width: resolved.width, height: resolved.height, overflow: "visible", color, ...textStyle("heading", resolved.fontSize ?? 110), ...(textAlign === "center" ? { textAlign: "center" as const } : {}), opacity, transform: `rotate(${resolved.rotation ?? 0}deg)` }}>
    {words || underline != null ? wordsText(text, accent, { words, underline }) : accentText(text, accent)}
  </div>
);
