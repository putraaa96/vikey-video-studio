import React from "react";
import { AbsoluteFill } from "remotion";
import { StoryboardLayer } from "./Video";
import { STYLE_COLORS as C } from "../../core/storyboard/tokens";
import { applyTheme } from "../../core/storyboard/themes";

/**
 * Fase 4B — lembar moodboard (satu JPG untuk seluruh video).
 * Panel beat = StoryboardLayer yang SAMA dengan video final (pose akhir, skala
 * CSS) — tidak ada renderer layout kedua. Header/palet/catatan juga dari
 * Remotion, sehingga seluruh lembar satu pipeline render.
 */
export type SheetBeat = {
  index: number;
  startSecond: number;
  endSecond: number;
  vo: string;
  notes: string[];
  storyboard: Record<string, unknown> & { elements: Array<Record<string, unknown>> };
};

export type MoodboardSheetProps = {
  title: string;
  subtitle: string;
  beats: SheetBeat[];
  cols: number;
  palette: Array<{ hex: string; label: string }>;
  rules: string[];
  assets?: Record<string, { src: string; width: number; height: number }>;
  themeId?: string;
};

export const SHEET = { pad: 56, frameW: 300, gap: 24, panelTextH: 262, headerH: 210, rulesH: 230 } as const;
const frameH = Math.round((SHEET.frameW * 1920) / 1080);

export function sheetSize(beatCount: number, cols: number): { width: number; height: number } {
  const c = Math.max(1, Math.min(cols, beatCount || 1));
  const rows = Math.max(1, Math.ceil(beatCount / c));
  const width = SHEET.pad * 2 + c * SHEET.frameW + (c - 1) * SHEET.gap;
  const panelH = frameH + 12 + SHEET.panelTextH;
  const height = SHEET.headerH + rows * panelH + (rows - 1) * SHEET.gap + 40 + SHEET.rulesH + SHEET.pad;
  return { width, height };
}

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const mono: React.CSSProperties = { fontFamily: "JetBrains Mono", fontWeight: 500 };
const display: React.CSSProperties = { fontFamily: "Bricolage Grotesque", fontWeight: 800 };
const INK_ON_DARK = "#EFEBE3";

const Frame: React.FC<{ beat: SheetBeat; assets?: MoodboardSheetProps["assets"]; themeId?: string }> = ({ beat, assets, themeId }) => (
  <div style={{ width: SHEET.frameW, height: frameH, borderRadius: 10, overflow: "hidden", position: "relative", background: C.bg, color: "#000" /* sama dengan warna warisan di video final; sheet bertema gelap tidak boleh mewariskan teks terang */ }}>
    <div style={{ position: "absolute", left: 0, top: 0, width: 1080, height: 1920, transform: `scale(${SHEET.frameW / 1080})`, transformOrigin: "0 0" }}>
      <AbsoluteFill style={{ backgroundColor: C.bg }}>
        <StoryboardLayer storyboard={beat.storyboard as never} settled assets={assets} themeId={themeId} />
      </AbsoluteFill>
    </div>
  </div>
);

export const MoodboardSheet: React.FC<MoodboardSheetProps> = ({ title, subtitle, beats, cols, palette, rules, assets, themeId }) => {
  applyTheme(themeId, C);
  const c = Math.max(1, Math.min(cols, beats.length || 1));
  return (
    <AbsoluteFill style={{ background: "#0F0F12", color: INK_ON_DARK, padding: SHEET.pad, boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 0 }}>
      {/* header */}
      <div style={{ height: SHEET.headerH - 30, display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 40 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <span style={{ ...mono, fontSize: 18, letterSpacing: "0.06em", color: C.accent }}>{subtitle}</span>
          <h1 style={{ ...display, margin: 0, fontSize: 64, lineHeight: 0.98, maxWidth: 1100 }}>{title}</h1>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          {palette.map((p) => (
            <div key={p.hex + p.label} style={{ ...mono, width: 118, height: 84, borderRadius: 8, padding: 10, boxSizing: "border-box", fontSize: 13, background: p.hex, color: p.hex.toLowerCase() === C.ink.toLowerCase() ? INK_ON_DARK : "#111", border: p.hex.toLowerCase() === C.ink.toLowerCase() ? "1px solid #3A3A44" : "none" }}>
              {p.hex.toUpperCase()}
              <br />
              {p.label}
            </div>
          ))}
        </div>
      </div>

      {/* panel beat */}
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${c}, ${SHEET.frameW}px)`, columnGap: SHEET.gap, rowGap: SHEET.gap, marginTop: 30 }}>
        {beats.map((b) => (
          <div key={b.index} style={{ width: SHEET.frameW, display: "flex", flexDirection: "column", gap: 8 }}>
            <Frame beat={b} assets={assets} />
            <div style={{ ...mono, fontSize: 14, color: C.accent, letterSpacing: "0.04em" }}>
              BEAT {String(b.index).padStart(2, "0")} · {mmss(b.startSecond)}–{mmss(b.endSecond)}
            </div>
            <div style={{ fontFamily: "Bricolage Grotesque", fontWeight: 500, fontStyle: "italic", fontSize: 17, lineHeight: 1.28, color: INK_ON_DARK, maxHeight: 66, overflow: "hidden" }}>{b.vo}</div>
            <div style={{ ...mono, fontSize: 12, lineHeight: 1.42, color: "#9A978F", maxHeight: 140, overflow: "hidden" }}>
              {b.notes.map((n, i) => (
                <div key={i}>· {n}</div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* aturan gerak */}
      <div style={{ marginTop: 40, height: SHEET.rulesH, background: "#17171C", borderRadius: 12, padding: 28, boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 10 }}>
        <span style={{ ...mono, fontSize: 15, letterSpacing: "0.06em", color: C.accent }}>ATURAN GERAK</span>
        {rules.map((r, i) => (
          <p key={i} style={{ margin: 0, fontFamily: "Bricolage Grotesque", fontWeight: 500, fontSize: 17, lineHeight: 1.4, color: "#C9C5BC" }}>
            {r}
          </p>
        ))}
      </div>
    </AbsoluteFill>
  );
};
