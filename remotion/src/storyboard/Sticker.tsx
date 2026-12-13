import React from "react";
import type { BaseProps } from "./types";
import { STYLE_COLORS as C, textStyle } from "../../../core/storyboard/tokens";

export const StoryboardSticker: React.FC<BaseProps & { text: string; subtext?: string; variant?: "sticker" | "stamp" }> = ({ id, resolved, text, subtext, variant = "sticker", color = C.sticker, opacity = 1 }) => (
  <div data-storyboard-id={id} style={{ position: "absolute", left: resolved.x, top: resolved.y, width: resolved.width, height: resolved.height, boxSizing: "border-box", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: variant === "stamp" ? C.paper : color, color: variant === "stamp" ? color : C.ink, border: `6px solid ${variant === "stamp" ? color : C.ink}`, borderRadius: 16, opacity, ...textStyle("sticker", resolved.fontSize ?? 44), transform: `rotate(${resolved.rotation ?? 0}deg)` }}>
    <div data-storyboard-text-token="sticker">{text}</div>{subtext ? <div data-storyboard-text-token="stickerSubtext" style={{ ...textStyle("stickerSubtext", 32), marginTop: 8 }}>{subtext}</div> : null}
  </div>
);
