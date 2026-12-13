import React from "react";
import type { BaseProps } from "./types";
import { STYLE_COLORS as C } from "../../../core/storyboard/tokens";
import { barRowHeight, checklistRowHeight } from "../../../core/storyboard/data-layout";

/**
 * Elemen data (grafik batang, daftar centang) — SVG/CSS sebagai fungsi murni dari
 * frame + waktu cue token. Tanpa state, tanpa Math.random: deterministik.
 */
const display = { fontFamily: "Bricolage Grotesque", fontWeight: 800 } as const;
const mono = { fontFamily: "JetBrains Mono", fontWeight: 500 } as const;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const cubicOut = (t: number) => 1 - Math.pow(1 - t, 3);
const backOut = (t: number) => { const c = 1.70158; const x = t - 1; return 1 + (c + 1) * x * x * x + c * x * x; };

/** Progres 0..1 sebuah butir: mulai di `startMs`, selama `durMs`; pose akhir bila settled. */
function progress(frame: number, fps: number, startMs: number, durMs: number, settled: boolean): number {
  if (settled) return 1;
  return clamp01(((frame / fps) * 1000 - startMs) / durMs);
}

const shell = (r: BaseProps["resolved"], opacity: number): React.CSSProperties => ({
  position: "absolute", left: r.x, top: r.y, width: r.width, height: r.height, boxSizing: "border-box",
  background: C.paper, border: `6px solid ${C.ink}`, borderRadius: 28, boxShadow: `0 10px 0 ${C.ink}`,
  padding: "28px 32px", opacity, transformOrigin: "center center", transform: `rotate(${r.rotation ?? 0}deg)`,
});

export type BarItem = { label: string; value: number; display?: string; at: string };

/** Ganti angka pertama di teks tampilan dengan nilai berjalan (hitung naik bersama batang). */
function runningText(text: string, p: number): string {
  return text.replace(/\d+(?:[.,]\d+)?/, (m) => {
    const decimals = (m.split(/[.,]/)[1] ?? "").length;
    const v = parseFloat(m.replace(",", ".")) * p;
    return decimals ? v.toFixed(decimals).replace(".", ",") : String(Math.round(v));
  });
}

export const StoryboardBarChart: React.FC<BaseProps & {
  title?: string;
  unit?: string;
  items: BarItem[];
  tokenMs: (tokenId: string) => number;
  frame: number;
  fps: number;
  settled?: boolean;
}> = ({ id, resolved, title, unit, items, tokenMs, frame, fps, settled = false, opacity = 1 }) => {
  const max = Math.max(1, ...items.map((i) => i.value));
  const rowH = barRowHeight(items.length);
  const big = items.length <= 3;
  return (
    <div data-storyboard-id={id} style={shell(resolved, opacity)}>
      {title ? <div style={{ ...display, fontSize: 40, marginBottom: 14 }}>{title}</div> : null}
      {items.map((it, i) => {
        const p = cubicOut(progress(frame, fps, tokenMs(it.at), 750, settled));
        const w = Math.max(0.06, it.value / max) * p;
        const shown = it.display ?? `${it.value}${unit ?? ""}`;
        const last = i === items.length - 1;
        return (
          <div key={i} style={{ height: rowH, display: "flex", alignItems: "center", gap: 20 }}>
            <div style={{ ...display, fontSize: big ? 42 : 34, width: big ? 250 : 200, flex: "none", lineHeight: 1.1 }}>{it.label}</div>
            <div style={{ flex: 1, position: "relative", height: Math.round(rowH * 0.5) }}>
              <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${w * 100}%`, background: last ? C.accent : C.ink, borderRadius: 14 }} />
            </div>
            <div style={{ ...mono, fontSize: big ? 44 : 36, width: big ? 170 : 140, flex: "none", textAlign: "right", fontVariantNumeric: "tabular-nums", opacity: p > 0 ? 1 : 0 }}>{runningText(shown, p)}</div>
          </div>
        );
      })}
    </div>
  );
};

export const StoryboardChecklist: React.FC<BaseProps & {
  title?: string;
  items: Array<{ text: string; at: string }>;
  tokenMs: (tokenId: string) => number;
  frame: number;
  fps: number;
  settled?: boolean;
}> = ({ id, resolved, title, items, tokenMs, frame, fps, settled = false, opacity = 1 }) => {
  const rowH = checklistRowHeight(items.length);
  return (
    <div data-storyboard-id={id} style={shell(resolved, opacity)}>
      {title ? <div style={{ ...display, fontSize: 40, marginBottom: 14 }}>{title}</div> : null}
      {items.map((it, i) => {
        const p = progress(frame, fps, tokenMs(it.at), 320, settled);
        const pop = p >= 1 ? 1 : 0.6 + 0.4 * backOut(p);
        const checked = p > 0;
        return (
          <div key={i} style={{ height: rowH, display: "flex", alignItems: "center", gap: 26 }}>
            <div style={{ width: 76, height: 76, flex: "none", borderRadius: 18, border: `5px solid ${C.ink}`, background: checked ? C.accent : C.paper, display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${checked ? pop : 1})` }}>
              {checked ? (
                <svg width="46" height="46" viewBox="0 0 38 38"><polyline points="6,20 15,29 32,9" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="48" strokeDashoffset={48 * (1 - clamp01(p * 1.4))} /></svg>
              ) : null}
            </div>
            <div style={{ ...display, fontSize: 48, lineHeight: 1.1, fontWeight: 800 }}>{it.text}</div>
          </div>
        );
      })}
    </div>
  );
};
