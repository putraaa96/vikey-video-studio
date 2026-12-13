import React from "react";
import type { BaseProps } from "./types";
import { STYLE_COLORS as C } from "../../../core/storyboard/tokens";

export type WordLabelItem = { text: string; at: string };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Satu kata kunci kecil, berganti mengikuti kata yang diucapkan (pergantian berurutan, tanpa tumpang tindih).
 * Murni dari frame + waktu cue token; still (`settled`) menampilkan kata terakhir. */
export const StoryboardWordLabel: React.FC<BaseProps & { words: WordLabelItem[]; tokenMs: (tokenId: string) => number; frame: number; fps: number; settled?: boolean }> = ({ id, resolved, words, tokenMs, frame, fps, settled = false, color = C.ink, opacity = 1 }) => {
  const nowMs = (frame / fps) * 1000;
  const starts = words.map((w) => tokenMs(w.at));
  // pergantian berurutan (tanpa tumpang tindih): kata lama hilang 60 ms, kata baru muncul 80 ms setelah mulai
  const OUT = 60, IN_DELAY = 60, IN = 80;
  return (
    <div data-storyboard-id={id} style={{ position: "absolute", left: resolved.x, top: resolved.y, width: resolved.width, height: resolved.height, opacity, color, display: "flex", alignItems: "center", justifyContent: "center" }}>
      {words.map((w, i) => {
        const start = starts[i];
        const end = i + 1 < words.length ? starts[i + 1] : Infinity;
        const a = settled ? (i === words.length - 1 ? 1 : 0) : clamp01((nowMs - start - IN_DELAY) / IN) * (end === Infinity ? 1 : 1 - clamp01((nowMs - end) / OUT));
        return <div key={`${w.at}-${i}`} data-storyboard-text-token="wordLabel" style={{ position: "absolute", fontFamily: "Bricolage Grotesque", fontWeight: 700, fontSize: 46, letterSpacing: "0.04em", opacity: a }}>{w.text}</div>;
      })}
    </div>
  );
};
