import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import type { BaseProps } from "./types";
import { STYLE_COLORS as C, textStyle } from "../../../core/storyboard/tokens";

const mono = { fontFamily: "JetBrains Mono", fontWeight: 500 } as const;
const display = { fontFamily: "Bricolage Grotesque", fontWeight: 800 } as const;

const box = (r: BaseProps["resolved"], opacity = 1): React.CSSProperties => ({
  position: "absolute", left: r.x, top: r.y, width: r.width, height: r.height, boxSizing: "border-box", opacity,
  transformOrigin: "center center", transform: `rotate(${r.rotation ?? 0}deg)`,
});

/** Pecah teks menurut kata aksen (dicocokkan huruf kecil) dan warnai. */
export function accentText(text: string, accent: string[] = [], color: string = C.accent): React.ReactNode {
  const hits = accent.filter(Boolean);
  if (!hits.length) return text;
  const escapeRe = (a: string) => a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp("(" + hits.map(escapeRe).join("|") + ")", "gi");
  return text.split(re).map((part, i) => (hits.some((a) => a.toLowerCase() === part.toLowerCase()) ? <span key={i} style={{ color }}>{part}</span> : part));
}

/** Gerak per kata (wordStagger) + garis bawah kata beraksen (underlineDraw). */
export type WordMotionProps = { frame: number; startFrame: number; gapFrames: number; durFrames: number; dist: number } | null;

export function wordsText(text: string, accent: string[], opts: { words?: WordMotionProps; underline?: number | null; accentColor?: string; barPx?: number }): React.ReactNode {
  const strip = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const accentSet = new Set(accent.flatMap((a) => a.split(/\s+/)).map(strip).filter(Boolean));
  const color = opts.accentColor ?? C.accent;
  let wi = 0;
  return text.split(/(\s+)/).map((tok, i) => {
    if (!tok.trim()) return tok;
    const idx = wi++;
    const isAccent = accentSet.has(strip(tok));
    let opacity = 1, dy = 0;
    if (opts.words) {
      const start = opts.words.startFrame + idx * opts.words.gapFrames;
      const t = Math.min(1, Math.max(0, (opts.words.frame - start) / opts.words.durFrames));
      opacity = opts.words.frame >= start ? Math.min(1, t * 3) : 0;
      dy = (1 - (1 - Math.pow(1 - t, 3))) * opts.words.dist;
    }
    return (
      <span key={i} style={{ display: "inline-block", position: "relative", color: isAccent ? color : undefined, opacity, transform: dy ? `translateY(${dy}px)` : undefined }}>
        {tok}
        {isAccent && opts.underline != null ? (
          <span style={{ position: "absolute", left: 0, bottom: -2, height: opts.barPx ?? 8, width: "100%", background: color, borderRadius: 4, transformOrigin: "left center", transform: `scaleX(${opts.underline})` }} />
        ) : null}
      </span>
    );
  });
}

export const StoryboardTag: React.FC<BaseProps & { text: string }> = ({ id, resolved, text, opacity }) => (
  <div data-storyboard-id={id} style={{ ...box(resolved, opacity), ...mono, background: C.accent, color: "#fff", fontSize: resolved.fontSize ?? 30, borderRadius: 10, padding: "6px 16px", width: "auto", height: "auto", whiteSpace: "nowrap" }}>{text}</div>
);

/** Ganti angka pertama pada teks dengan nilai berjalan (countUp); format sisanya tetap. */
export function countText(text: string, progress: number): string {
  return text.replace(/\d+/, (m) => String(Math.round(parseInt(m, 10) * Math.min(1, Math.max(0, progress)))));
}

export const StoryboardText: React.FC<BaseProps & { text: string; font?: "display" | "mono"; accent?: string[]; countProgress?: number | null; textAlign?: "left" | "center" }> = ({ id, resolved, text, font = "display", accent, color = C.ink, opacity, countProgress = null, textAlign }) => (
  <div data-storyboard-id={id} style={{ ...box(resolved, opacity), ...(font === "mono" ? mono : display), fontSize: resolved.fontSize ?? 38, lineHeight: 1.2, color, fontVariantNumeric: "tabular-nums", ...(textAlign === "center" ? { textAlign: "center" as const } : {}) }}>{countProgress == null ? accentText(text, accent) : countText(text, countProgress)}</div>
);

export const StoryboardChatWindow: React.FC<BaseProps & { title: string; subtitle?: string; avatarLetter?: string; composerPlaceholder?: string }> = ({ id, resolved, title, subtitle, avatarLetter = "B", composerPlaceholder = "Pesan", opacity }) => (
  <div data-storyboard-id={id} style={{ ...box(resolved, opacity), background: C.paper, border: `6px solid ${C.ink}`, borderRadius: 32, boxShadow: `0 10px 0 ${C.ink}`, overflow: "hidden", display: "flex", flexDirection: "column" }}>
    <div style={{ height: 112, flex: "none", display: "flex", alignItems: "center", gap: 20, padding: "0 28px", borderBottom: "3px solid #E3E6E8" }}>
      <span style={{ color: C.chat, fontSize: 64, lineHeight: 1 }}>‹</span>
      <div style={{ ...display, width: 72, height: 72, borderRadius: 36, background: C.accent, color: "#fff", fontSize: 40, textAlign: "center", lineHeight: "72px" }}>{avatarLetter}</div>
      <div style={{ lineHeight: 1.15 }}><div style={{ ...display, fontSize: 36 }}>{title}</div>{subtitle ? <div style={{ ...display, fontSize: 28, color: "#8A9099", fontWeight: 500 }}>{subtitle}</div> : null}</div>
    </div>
    <div style={{ flex: 1, background: "linear-gradient(#D6E6C3,#B7D2A4)" }} />
    <div style={{ height: 120, flex: "none", display: "flex", alignItems: "center", gap: 24, padding: "0 32px", borderTop: "3px solid #E3E6E8", color: "#8A9099", fontSize: 38, ...display, fontWeight: 500 }}>
      <span style={{ fontSize: 56 }}>+</span><span style={{ flex: 1 }}>{composerPlaceholder}</span>
    </div>
  </div>
);

export const StoryboardChatBubble: React.FC<BaseProps & { side: "in" | "out"; kind?: "text" | "video"; text?: string; duration?: string; time?: string; ticks?: boolean; ticksProgress?: number | null }> = ({ id, resolved, side, kind = "text", text, duration, time, ticks, color, opacity, ticksProgress = null }) => {
  const bg = color ?? (side === "out" ? C.chatOut : C.paper);
  return (
    <div data-storyboard-id={id} style={{ ...box(resolved, opacity), background: bg, borderRadius: side === "out" ? "36px 36px 8px 36px" : "36px 36px 36px 8px", padding: kind === "video" ? 12 : "20px 28px", display: "flex", flexDirection: "column" }}>
      {kind === "video" ? (
        <div style={{ flex: 1, background: C.ink, borderRadius: 28, position: "relative" }}>
          {duration ? <span style={{ ...mono, position: "absolute", left: 20, top: 18, background: "rgba(0,0,0,.55)", color: "#fff", fontSize: 28, padding: "2px 18px", borderRadius: 99 }}>{duration}</span> : null}
          <div style={{ position: "absolute", left: "50%", top: "50%", width: 112, height: 112, marginLeft: -56, marginTop: -56, borderRadius: 56, background: "rgba(255,255,255,.25)" }}>
            <div style={{ position: "absolute", left: 42, top: 28, borderStyle: "solid", borderWidth: "28px 0 28px 44px", borderColor: "transparent transparent transparent #fff" }} />
          </div>
        </div>
      ) : <div style={{ ...display, fontSize: resolved.fontSize ?? 38, fontWeight: 500, lineHeight: 1.25, flex: 1 }}>{text}</div>}
      {time ? <div style={{ ...mono, fontSize: 24, color: "#5DB85A", textAlign: "right", paddingTop: 8 }}>{time}{ticks ? <span style={{ display: "inline-block", marginLeft: 8, opacity: ticksProgress ?? 1, transform: `scale(${0.6 + 0.4 * (ticksProgress ?? 1)})` }}>✓✓</span> : null}</div> : null}
    </div>
  );
};

export const StoryboardButton: React.FC<BaseProps & { label: string; variant?: "primary" | "pill" | "icon"; sweep?: number | null }> = ({ id, resolved, label, variant = "primary", color, opacity, sweep = null }) => (
  <div data-storyboard-id={id} style={{ ...box(resolved, opacity), ...display, background: color ?? C.accent, color: "#fff", borderRadius: variant === "primary" ? 24 : 999, boxShadow: `0 8px 0 ${C.ink}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: variant === "icon" ? Math.min(resolved.fontSize ?? 38, Math.round(resolved.height * 0.28)) : resolved.fontSize ?? 38, whiteSpace: "nowrap", position: "absolute", overflow: "visible" }}>
    {label}
    {sweep != null ? (
      <span style={{ position: "absolute", inset: 0, overflow: "hidden", borderRadius: "inherit", pointerEvents: "none" }}>
        {/* lightSweep: pita terang 112°, lebar ~30% tombol, lewat sekali (transform saja) */}
        <span style={{ position: "absolute", top: 0, bottom: 0, width: "30%", left: 0, transform: `translateX(${-100 + sweep * 450}%) skewX(-20deg)`, background: "linear-gradient(90deg, transparent, rgba(255,255,255,.55), transparent)" }} />
      </span>
    ) : null}
  </div>
);

/** Garis dari `resolved.points` (diisi resolver) — menggambar diri sesuai frame. */
export const StoryboardConnector: React.FC<{ id: string; points: Array<{ x: number; y: number }>; color: string; widthPx: number; drawFrames?: number; startFrame?: number; settled?: boolean }> = ({ id, points, color, widthPx, drawFrames = 15, startFrame = 0, settled = false }) => {
  const frame = useCurrentFrame();
  const len = points.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - points[i].x, p.y - points[i].y), 0);
  const drawn = settled ? 0 : interpolate(frame, [startFrame, startFrame + drawFrames], [len, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <svg data-storyboard-id={id} width={1080} height={1920} style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }}>
      <polyline points={points.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke={color} strokeWidth={widthPx} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={len} strokeDashoffset={drawn} />
    </svg>
  );
};

/** Latar petak (garis halus); tema "grid". Sama seperti DotGrid: hanya tekstur, konten tidak bergerak. */
export const GridLines: React.FC<{ color?: string; drift?: { x: number; y: number } }> = ({ color = C.bgDot, drift }) => (
  <div style={{ position: "absolute", inset: -80, backgroundImage: `linear-gradient(${color} 2px, transparent 2px), linear-gradient(90deg, ${color} 2px, transparent 2px)`, backgroundSize: "72px 72px", backgroundPosition: "80px 80px", opacity: 0.8, transform: drift ? `translate(${drift.x}px, ${drift.y}px)` : undefined }} />
);

/** Latar titik. `drift` = geseran (px) — bgDrift, pelan; hanya tekstur, konten tidak bergerak. */
export const DotGrid: React.FC<{ color?: string; drift?: { x: number; y: number } }> = ({ color = C.bgDot, drift }) => (
  <div style={{ position: "absolute", inset: -80, backgroundImage: `radial-gradient(${color} 4px, transparent 5px)`, backgroundSize: "58px 58px", backgroundPosition: "80px 80px", transform: drift ? `translate(${drift.x}px, ${drift.y}px)` : undefined }} />
);
