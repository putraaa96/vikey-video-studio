import React from "react";
import type { BaseProps } from "./types";
import { STYLE_COLORS as C } from "../../../core/storyboard/tokens";
import { cameraAt, project, type CamKey, type Rect } from "../../../core/storyboard/camera";
import { cursorAt } from "../../../core/storyboard/cursor";
import { calloutLabelSize, chooseCalloutSide, positionCallout } from "../../../core/storyboard/callout-place";

/**
 * Aset layar dalam bingkai perangkat. Kamera (zoom/pan) dan sorotan/callout adalah
 * fungsi murni dari frame + waktu cue token (core/storyboard/camera.ts).
 */
const display = { fontFamily: "Bricolage Grotesque", fontWeight: 800 } as const;

export type ScreenInfo = {
  assetWidth: number;
  assetHeight: number;
  device: "phone" | "laptop" | "browser" | "none";
  inner: { x: number; y: number; w: number; h: number };
  regions: Array<{ id: string; label: string; x: number; y: number; w: number; h: number }>;
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const backOut = (t: number) => { const c = 1.70158; const x = t - 1; return 1 + (c + 1) * x * x * x + c * x * x; };

const FRAME: Record<string, React.CSSProperties> = {
  browser: { borderRadius: 24, background: "#fff", border: `6px solid ${C.ink}`, boxShadow: `0 10px 0 ${C.ink}` },
  phone: { borderRadius: 64, background: C.ink, border: `0 solid ${C.ink}`, boxShadow: `0 10px 0 ${C.ink}` },
  laptop: { borderRadius: "28px 28px 10px 10px", background: C.ink, border: `0 solid ${C.ink}`, boxShadow: `0 14px 0 #3a3a3f` },
  none: { borderRadius: 20, background: "#fff", border: `6px solid ${C.ink}`, boxShadow: `0 10px 0 ${C.ink}` },
};

export const StoryboardScreen: React.FC<BaseProps & {
  src: string | null;
  info: ScreenInfo;
  focus: Array<{ regionId: string; at: string; scale?: number }>;
  callouts: Array<{ regionId: string; text: string; at: string }>;
  tokenMs: (tokenId: string) => number;
  frame: number;
  fps: number;
  settled?: boolean;
}> = ({ id, resolved, src, info, focus, callouts, tokenMs, frame, fps, settled = false, opacity = 1 }) => {
  const nowMs = (frame / fps) * 1000;
  const rectOf = (rid: string): Rect | null => {
    const r = info.regions.find((x) => x.id === rid);
    return r ? { x: r.x, y: r.y, w: r.w, h: r.h } : null;
  };
  const keys: CamKey[] = focus.flatMap((f) => {
    const r = rectOf(f.regionId);
    return r ? [{ atMs: tokenMs(f.at), rect: r, scale: f.scale }] : [];
  });
  const viewport = { w: info.inner.w, h: info.inner.h };
  const asset = { w: info.assetWidth, h: info.assetHeight };
  // pose akhir (still/moodboard): fokus terakhir bila ada, selain itu tampilan penuh
  const st = cameraAt(settled ? 1e12 : nowMs, keys, viewport, asset);
  const frameStyle = FRAME[info.device] ?? FRAME.none;
  // kursor: bergerak ke tiap region callout lalu "klik" tepat di token cue-nya
  const targets = callouts.flatMap((c) => {
    const r = rectOf(c.regionId);
    if (!r) return [];
    // wilayah kecil (tombol/kolom sempit): ujung kursor di tepi kanan-bawah agar tidak menutupi teksnya
    const small = r.h < 80 || r.w < 260;
    return [{ atMs: tokenMs(c.at), x: small ? r.x + r.w * 0.86 : r.x + r.w * 0.6, y: small ? r.y + r.h * 0.72 : r.y + Math.min(r.h * 0.22, 36) }];
  });
  const cur = cursorAt(nowMs, targets, asset, settled);
  const curX = cur ? cur.x * st.scale + st.tx : 0;
  const curY = cur ? cur.y * st.scale + st.ty : 0;
  return (
    <div data-storyboard-id={id} style={{ position: "absolute", left: resolved.x, top: resolved.y, width: resolved.width, height: resolved.height, boxSizing: "border-box", opacity, ...frameStyle }}>
      {info.device === "browser" ? (
        <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: info.inner.y, display: "flex", alignItems: "center", gap: 10, padding: "0 20px", borderBottom: `3px solid #E3E6E8` }}>
          {["#FF5F57", "#FEBC2E", "#28C840"].map((c) => <span key={c} style={{ width: 16, height: 16, borderRadius: 8, background: c }} />)}
        </div>
      ) : null}
      {info.device === "phone" ? <div style={{ position: "absolute", left: "50%", top: 12, width: 120, height: 14, marginLeft: -60, borderRadius: 7, background: "#2b2b30" }} /> : null}
      <div style={{ position: "absolute", left: info.inner.x - (info.device === "browser" || info.device === "none" ? 6 : 0), top: info.inner.y - (info.device === "none" ? 6 : 0), width: info.inner.w, height: info.inner.h, overflow: "hidden", borderRadius: info.device === "phone" ? 40 : info.device === "laptop" ? 6 : 0, background: "#f4f4f4" }}>
        {src ? (
          <img src={src} width={info.assetWidth} height={info.assetHeight} style={{ position: "absolute", left: 0, top: 0, transformOrigin: "0 0", transform: `translate(${st.tx}px, ${st.ty}px) scale(${st.scale})`, maxWidth: "none" }} />
        ) : (
          <div style={{ ...display, position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 32, color: C.muted }}>aset tidak tersedia</div>
        )}
        {callouts.map((c, i) => {
          const r = rectOf(c.regionId);
          if (!r) return null;
          const start = tokenMs(c.at);
          const p = settled ? 1 : clamp01((nowMs - start) / 380);
          if (p <= 0) return null;
          const box = project(r, st);
          const pop = p >= 1 ? 1 : 0.7 + 0.3 * backOut(p);
          // sisi label dipilih SEKALI pada pose kamera akhir (tanpa lompat saat kamera bergerak), lalu mengikuti sorotan
          const size = calloutLabelSize(c.text);
          const finalSt = cameraAt(settled ? 1e12 : start + 1000, keys, viewport, asset);
          const finalBox = project(r, finalSt);
          const others = info.regions.filter((x) => x.id !== c.regionId).map((x) => project({ x: x.x, y: x.y, w: x.w, h: x.h }, finalSt));
          const side = chooseCalloutSide(finalBox, size, viewport, others);
          const { left, top: labelTop } = positionCallout(side, box, size, viewport);
          return (
            <React.Fragment key={i}>
              <div style={{ position: "absolute", left: box.x - 6, top: box.y - 6, width: box.w + 12, height: box.h + 12, border: `5px solid ${C.accent}`, borderRadius: 14, opacity: p, transform: `scale(${0.96 + 0.04 * p})`, transformOrigin: "center center", boxShadow: "0 0 0 3px rgba(255,255,255,.7)" }} />
              <div style={{ ...display, position: "absolute", left, top: labelTop, background: C.accent, color: "#fff", fontSize: 34, lineHeight: 1, padding: "10px 18px", borderRadius: 14, whiteSpace: "nowrap", opacity: p, transform: `scale(${pop})`, transformOrigin: "left center", boxShadow: `0 6px 0 ${C.ink}` }}>{c.text}</div>
            </React.Fragment>
          );
        })}
        {cur ? (
          <>
            {cur.ripple !== null ? (
              <div style={{ position: "absolute", left: curX - 40, top: curY - 40, width: 80, height: 80, borderRadius: 40, border: `5px solid ${C.accent}`, opacity: 1 - cur.ripple, transform: `scale(${0.35 + 0.9 * cur.ripple})` }} />
            ) : null}
            <svg width={52} height={52} viewBox="0 0 24 24" style={{ position: "absolute", left: curX - 4, top: curY - 3, opacity: cur.opacity, transform: `scale(${cur.press})`, transformOrigin: "4px 3px", filter: "drop-shadow(0 4px 0 rgba(0,0,0,.28))" }}>
              <path d="M4 3 L4 19 L8.2 15 L11 21.5 L13.6 20.3 L10.9 14 L16.5 14 Z" fill="#fff" stroke={C.ink} strokeWidth={1.6} strokeLinejoin="round" />
            </svg>
          </>
        ) : null}
      </div>
    </div>
  );
};
