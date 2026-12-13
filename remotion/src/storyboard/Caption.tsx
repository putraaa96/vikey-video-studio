import React from "react";
import type { BaseProps } from "./types";
import { STYLE_COLORS as C, textStyle } from "../../../core/storyboard/tokens";
import { accentText } from "./Elements";
import { wordPopStyle } from "./motion";

/** Bar caption gelap. Padding dibuat dengan box-shadow spread agar kotak teks
 * (hasil resolver) tidak bergeser/reflow. */
export const StoryboardCaption: React.FC<BaseProps & { text: string; accent?: string[]; pop?: { frame: number; fps: number; startsMs: number[] } | null }> = ({ id, resolved, text, accent = [], opacity = 1, pop = null }) => (
  <div data-storyboard-id={id} style={{ position: "absolute", left: resolved.x, top: resolved.y, width: resolved.width, height: resolved.height, overflow: "visible", background: C.captionBg, color: C.captionInk, borderRadius: 4, boxShadow: `0 0 0 18px ${C.captionBg}`, ...textStyle("caption", resolved.fontSize ?? 44), textAlign: "center", opacity, transform: `rotate(${resolved.rotation ?? 0}deg)` }}>
    {pop ? text.split(/(\s+)/).map((tok, i, arr) => {
      if (!tok.trim()) return tok;
      const wi = arr.slice(0, i).filter((x) => x.trim()).length;
      const st = wordPopStyle(pop.frame, pop.fps, pop.startsMs[wi]);
      const isAccent = accent.some((a) => a.toLowerCase().split(/\s+/).includes(tok.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "")));
      return <span key={i} style={{ display: "inline-block", opacity: st.opacity, transform: `scale(${st.scale})`, color: isAccent ? C.accentSoft : undefined }}>{tok}</span>;
    }) : accentText(text, accent, C.accentSoft)}
  </div>
);

export type CaptionPageData = { text: string; tokenIds: string[] };

/** Caption "pages" (gaya TikTok): halaman 2–5 kata, kata yang diucapkan beraksen + pop.
 * Murni dari frame + waktu token; pose akhir (still/moodboard) = halaman kata kunci. */
export const StoryboardCaptionPages: React.FC<BaseProps & {
  pages: CaptionPageData[];
  tokenMs: (tokenId: string) => number;
  frame: number;
  fps: number;
  settled?: boolean;
  highlight?: boolean;
  keywordTokenId?: string;
}> = ({ id, resolved, pages, tokenMs, frame, fps, settled = false, highlight = true, keywordTokenId, opacity = 1 }) => {
  if (!pages.length) return null;
  const nowMs = (frame / fps) * 1000;
  const starts = pages.map((p) => tokenMs(p.tokenIds[0]));
  let active = -1;
  if (settled) {
    active = Math.max(0, pages.findIndex((p) => keywordTokenId != null && p.tokenIds.includes(keywordTokenId)));
  } else {
    for (let i = 0; i < pages.length; i++) if (nowMs >= starts[i]) active = i;
  }
  const fontSize = resolved.fontSize ?? 64;
  const boxStyle: React.CSSProperties = { position: "absolute", left: resolved.x, top: resolved.y, width: resolved.width, height: resolved.height, display: "flex", alignItems: "center", justifyContent: "center", opacity };
  if (active < 0) return <div data-storyboard-id={id} style={boxStyle} />;
  const page = pages[active];
  const words = page.text.split(/\s+/).filter(Boolean);
  const wStarts = page.tokenIds.map((t) => tokenMs(t));
  // kata aktif = kata terakhir yang sudah mulai diucapkan
  let current = -1;
  if (!settled) for (let i = 0; i < wStarts.length; i++) if (nowMs >= wStarts[i]) current = i;
  const kwIdx = keywordTokenId ? page.tokenIds.indexOf(keywordTokenId) : -1;
  // pop halaman: 0.94 → 1 dalam ~120 ms sejak halaman mulai
  const pageStartFrame = Math.round((starts[active] / 1000) * fps);
  const u = settled ? 1 : Math.min(1, Math.max(0, (frame - pageStartFrame) / Math.max(1, Math.round(0.12 * fps))));
  const pageScale = 0.94 + 0.06 * (1 - Math.pow(1 - u, 3));
  return (
    <div data-storyboard-id={id} style={boxStyle}>
      <span style={{ display: "inline", background: C.captionBg, color: C.captionInk, padding: "10px 28px", borderRadius: 20, boxDecorationBreak: "clone", WebkitBoxDecorationBreak: "clone", transform: `scale(${pageScale})`, ...textStyle("caption", fontSize), textAlign: "center", textAlignLast: "center", lineHeight: 1.45 }}>
        {words.map((w, i) => {
          const isCurrent = highlight && i === current;
          const isKeyword = i === kwIdx;
          const pop = isCurrent ? wordPopStyle(frame, fps, wStarts[i]).scale : 1;
          return <span key={i} style={{ display: "inline-block", color: isCurrent || isKeyword ? C.accentSoft : undefined, transform: `scale(${pop})` }}>{w}{i < words.length - 1 ? " " : ""}</span>;
        })}
      </span>
    </div>
  );
};
