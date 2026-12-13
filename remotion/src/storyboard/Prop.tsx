import React from "react";
import type { BaseProps } from "./types";
import { STYLE_COLORS as C } from "../../../core/storyboard/tokens";
import { HERO_ICONS, HERO_ICON_VIEWBOX } from "../../../core/storyboard/hero-icons";
import { displayNumber, withDisplayNumber } from "../../../core/storyboard/props";

/**
 * Benda Scene Composer (elemen `prop`). Eksekutor murni: kotak dari `resolved`, keadaan dari
 * progres bagian (`parts`, 0..1 per kejadian; dihitung motion.ts dari cue token). Hanya
 * transform/opacity/clip-path inset + ikon SVG statis (docs/motion-audit.md §2); deterministik.
 */

export type PropParts = Record<string, number>;
type Row = { label: string; value: string };
type Msg = { side: "in" | "out"; text: string };

export type StoryboardPropProps = BaseProps & {
  kind: string;
  text?: string;
  label?: string;
  tone?: "neutral" | "good" | "bad";
  /** kind "icon": id ikon hero (mis. "ph:megaphone") */
  icon?: string;
  rows?: Row[];
  messages?: Msg[];
  values?: Record<string, string>;
  countFrom?: number;
  parts: PropParts;
  frame: number;
  fps: number;
};

const display = { fontFamily: "Bricolage Grotesque", fontWeight: 800 } as const;
const mono = { fontFamily: "JetBrains Mono", fontWeight: 500 } as const;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const backOut = (t: number) => { const c = 1.70158; const x = t - 1; return 1 + (c + 1) * x * x * x + c * x * x; };
const expoOut = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

/** Ukuran huruf yang muat satu baris di lebar `w` (perkiraan lebar glyph Bricolage 800 ≈ 0,6 em). */
const fit = (text: string, w: number, max: number, min = 32) => Math.max(min, Math.min(max, Math.floor(w / (Math.max(1, text.length) * 0.6))));

const Icon: React.FC<{ id: string; size: number; color?: string; style?: React.CSSProperties }> = ({ id, size, color = C.ink, style }) =>
  HERO_ICONS[id] ? <svg viewBox={HERO_ICON_VIEWBOX} width={size} height={size} fill={color} style={{ display: "block", ...style }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: HERO_ICONS[id] }} /> : null;

const cardStyle = (edge: string = C.ink): React.CSSProperties => ({
  position: "absolute", inset: 0, boxSizing: "border-box", background: C.paper, border: `6px solid ${edge}`, borderRadius: 28, boxShadow: `0 10px 0 ${edge}`,
});

const toneColor = (tone: StoryboardPropProps["tone"]) => (tone === "bad" ? C.accent : tone === "good" ? C.ok : C.ink);

/** Teks angka berjalan: countTo (0→nilai) atau rise/fall (countFrom→nilai). */
function runningText(text: string, parts: PropParts, countFrom?: number): string {
  const to = displayNumber(text);
  if (to === null) return text;
  const change = parts.rise ?? parts.fall;
  if (change !== undefined && countFrom !== undefined) return withDisplayNumber(text, countFrom + (to - countFrom) * change);
  if (parts.countTo !== undefined) return withDisplayNumber(text, to * parts.countTo);
  return text;
}

/* ───────────── lapisan bersama ───────────── */

const StrikeLine: React.FC<{ p: number; top: number | string; height?: number }> = ({ p, top, height = 14 }) =>
  p > 0 ? <div style={{ position: "absolute", left: "5%", width: "90%", top, height, marginTop: -height / 2, background: C.accent, borderRadius: height / 2, transformOrigin: "left center", transform: `rotate(-6deg) scaleX(${p})` }} /> : null;

/** Lencana panah naik/turun. Warna bawaan: naik = aksen (harga mahal), turun = hijau (lebih murah); `color` menimpa (mis. penjualan turun = aksen). */
const ChangeBadge: React.FC<{ p: number; dir: "up" | "down"; size?: number; color?: string }> = ({ p, dir, size = 92, color }) =>
  p > 0 ? (
    <div style={{ position: "absolute", right: -26, top: -30, width: size, height: size, borderRadius: size / 2, background: color ?? (dir === "up" ? C.accent : C.ok), border: `5px solid ${C.ink}`, display: "flex", alignItems: "center", justifyContent: "center", opacity: clamp01(p * 4), transform: `scale(${0.4 + 0.6 * backOut(clamp01(p * 1.6))})` }}>
      <Icon id="ph:trend-up" size={size * 0.62} color="#fff" style={dir === "down" ? { transform: "scaleY(-1)" } : undefined} />
    </div>
  ) : null;

const CheckBadge: React.FC<{ p: number }> = ({ p }) =>
  p > 0 ? (
    <div style={{ position: "absolute", right: -24, top: -28, width: 92, height: 92, borderRadius: 46, background: C.ok, border: `5px solid ${C.ink}`, display: "flex", alignItems: "center", justifyContent: "center", opacity: clamp01(p * 4), transform: `scale(${backOut(p)})` }}>
      <svg viewBox="0 0 24 24" width={54} height={54}><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="#fff" strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round" /></svg>
    </div>
  ) : null;

const StampOverlay: React.FC<{ p: number; text?: string }> = ({ p, text }) => {
  if (!(p > 0) || !text) return null;
  const s = 1 + 0.7 * (1 - expoOut(Math.min(1, p * 2.2)));
  return (
    <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none" }}>
      <div style={{ ...display, fontSize: fit(text, 420, 64, 36), color: C.ok, background: C.paper, border: `8px solid ${C.ok}`, borderRadius: 16, padding: "8px 26px", textTransform: "uppercase", whiteSpace: "nowrap", opacity: clamp01(p * 5), transform: `rotate(-8deg) scale(${s})` }}>{text}</div>
    </div>
  );
};

const TypingDots: React.FC<{ frame: number; fps: number; color?: string }> = ({ frame, fps, color = C.muted }) => (
  <div style={{ display: "flex", gap: 12, alignItems: "center", height: 40 }}>
    {[0, 1, 2].map((i) => <span key={i} style={{ width: 18, height: 18, borderRadius: 9, background: color, transform: `translateY(${-8 * Math.max(0, Math.sin(((frame / fps) * 2.2 - i * 0.18) * Math.PI * 2))}px)` }} />)}
  </div>
);

/** Centang dua (status terkirim/dibaca) sebagai SVG — font mono tidak punya glyph ✓. */
const Ticks: React.FC<{ color: string }> = ({ color }) => (
  <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 4 }}>
    <svg viewBox="0 0 36 20" width={44} height={24}><path d="M2 11l5 5L18 4M15 13l3 3L33 4" fill="none" stroke={color} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" /></svg>
  </div>
);

/** Jam kecil: jarum menit berputar sesuai progres. */
const MiniClock: React.FC<{ size: number; p: number; color?: string }> = ({ size, p, color = C.ink }) => (
  <svg viewBox="0 0 100 100" width={size} height={size} style={{ display: "block" }}>
    <circle cx={50} cy={50} r={44} fill={C.paper} stroke={color} strokeWidth={9} />
    <line x1={50} y1={50} x2={50} y2={28} stroke={color} strokeWidth={8} strokeLinecap="round" transform={`rotate(${300 + 60 * p} 50 50)`} />
    <line x1={50} y1={50} x2={50} y2={16} stroke={color} strokeWidth={6} strokeLinecap="round" transform={`rotate(${720 * p} 50 50)`} />
  </svg>
);

/* ───────────── benda ───────────── */

export const StoryboardProp: React.FC<StoryboardPropProps> = (props) => {
  const { id, resolved, opacity = 1 } = props;
  return (
    <div data-storyboard-id={id} style={{ position: "absolute", left: resolved.x, top: resolved.y, width: resolved.width, height: resolved.height, opacity, transform: `rotate(${resolved.rotation ?? 0}deg)` }}>
      {renderKind(props)}
    </div>
  );
};

function renderKind(p: StoryboardPropProps): React.ReactNode {
  const { kind, resolved, parts, values = {}, frame, fps } = p;
  const W = resolved.width, H = resolved.height;
  const text = p.text ?? "";
  switch (kind) {
    case "price": case "fee": {
      const shown = runningText(text, parts, p.countFrom);
      const rise = parts.rise ?? 0, fall = parts.fall ?? 0, strike = parts.strike ?? 0;
      const color = rise > 0 ? C.accent : fall > 0 ? C.ok : toneColor(p.tone);
      const bump = 1 + 0.1 * Math.sin(Math.PI * Math.max(rise, fall));
      if (kind === "fee") {
        return (
          <div style={{ ...cardStyle(), display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 32px" }}>
            <span style={{ ...display, fontSize: 40, color: C.ink }}>{p.label ?? "Biaya"}</span>
            <span style={{ ...display, fontSize: fit(shown, W * 0.5, 56), color: p.tone === "neutral" || !p.tone ? C.accent : color, opacity: 1 - 0.45 * strike, transform: `scale(${bump})` }}>+ {shown}</span>
            <StrikeLine p={strike} top="50%" />
            <ChangeBadge p={rise || fall} dir={fall > 0 ? "down" : "up"} />
            <StampOverlay p={parts.stampOn ?? 0} text={values.stampOn} />
          </div>
        );
      }
      const was = values.was;
      const numTop = (p.label ? 70 : 0) + (was ? 70 : 0);
      return (
        <div style={cardStyle(rise > 0 ? C.accent : C.ink)}>
          {p.label ? <div style={{ ...mono, position: "absolute", left: 0, right: 0, top: 26, textAlign: "center", fontSize: 32, color: C.muted }}>{p.label}</div> : null}
          {was ? (
            <div style={{ position: "absolute", left: 0, right: 0, top: p.label ? 76 : 26, display: "flex", justifyContent: "center" }}>
              <span style={{ ...display, position: "relative", fontSize: 54, color: C.muted, whiteSpace: "nowrap" }}>
                {was}
                <span style={{ position: "absolute", left: -8, right: -8, top: "54%", height: 8, marginTop: -4, background: C.accent, borderRadius: 4, transform: "rotate(-6deg)" }} />
              </span>
            </div>
          ) : null}
          <div style={{ position: "absolute", left: 0, right: 0, top: numTop, bottom: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <span style={{ ...display, fontSize: fit(shown, W - 80, 140, 48), color, opacity: 1 - 0.45 * strike, transform: `scale(${bump})`, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{shown}</span>
            <StrikeLine p={strike} top="50%" height={16} />
          </div>
          <ChangeBadge p={rise || fall} dir={fall > 0 ? "down" : "up"} />
          <CheckBadge p={parts.check ?? 0} />
          <StampOverlay p={parts.stampOn ?? 0} text={values.stampOn} />
        </div>
      );
    }
    case "product": {
      const price = p.label ?? "";
      const shown = runningText(price, parts, p.countFrom);
      const strike = parts.strike ?? 0, rise = parts.rise ?? 0, fall = parts.fall ?? 0;
      return (
        <div style={{ ...cardStyle(), display: "flex", alignItems: "center", gap: 30, padding: "0 30px" }}>
          <div style={{ width: 190, height: 190, flex: "none", borderRadius: 22, background: C.bar, display: "flex", alignItems: "center", justifyContent: "center" }}><Icon id="ph:package" size={130} /></div>
          <div style={{ minWidth: 0 }}>
            <div style={{ ...display, fontSize: fit(text, W - 300, 52, 34), color: C.ink, lineHeight: 1.05 }}>{text}</div>
            {price ? <div style={{ position: "relative", marginTop: 14, display: "inline-block" }}><span style={{ ...display, fontSize: fit(shown, W - 300, 64, 34), color: rise > 0 ? C.accent : fall > 0 ? C.ok : toneColor(p.tone), opacity: 1 - 0.45 * strike }}>{shown}</span><StrikeLine p={strike} top="50%" /></div> : null}
          </div>
          <ChangeBadge p={rise || fall} dir={fall > 0 ? "down" : "up"} />
          <CheckBadge p={parts.check ?? 0} />
          <StampOverlay p={parts.stampOn ?? 0} text={values.stampOn} />
        </div>
      );
    }
    case "cart": {
      const fill = parts.fill, empty = parts.empty ?? 0;
      const n = values.fill ?? "1";
      const text = p.text ?? p.label ?? "";
      return (
        <div style={{ ...cardStyle(p.tone === "bad" ? C.accent : C.ink), display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
          <Icon id="ph:shopping-cart" size={text ? 140 : 170} style={{ opacity: 1 - 0.6 * empty }} />
          {text ? <div style={{ ...mono, fontSize: fit(text, W - 30, 30, 22), marginTop: 6, whiteSpace: "nowrap", color: p.tone === "bad" ? C.accent : C.ink }}>{text}</div> : null}
          {fill !== undefined && fill > 0 ? <div style={{ ...display, position: "absolute", right: -22, top: -26, minWidth: 84, height: 84, padding: "0 14px", boxSizing: "border-box", borderRadius: 42, background: C.accent, color: "#fff", border: `5px solid ${C.ink}`, fontSize: 44, display: "flex", alignItems: "center", justifyContent: "center", opacity: clamp01(fill * 4) * (1 - empty), transform: `scale(${backOut(fill)})` }}>{n}</div> : null}
          <CheckBadge p={parts.check ?? 0} />
          <StampOverlay p={parts.stampOn ?? 0} text={values.stampOn} />
        </div>
      );
    }
    case "checkout": {
      return (
        <div style={{ position: "absolute", inset: 0, boxSizing: "border-box", background: C.accent, borderRadius: 24, boxShadow: `0 8px 0 ${C.ink}`, border: `5px solid ${C.ink}`, display: "flex", alignItems: "center", justifyContent: "center", gap: 18 }}>
          <Icon id="ph:shopping-cart" size={64} color="#fff" />
          <span style={{ ...display, fontSize: fit(text, W - 160, 50), color: "#fff", whiteSpace: "nowrap" }}>{text}</span>
          <CheckBadge p={parts.check ?? 0} />
          <StampOverlay p={parts.stampOn ?? 0} text={values.stampOn} />
        </div>
      );
    }
    case "receipt": {
      const rows = p.rows ?? [];
      const shown = runningText(text, parts, p.countFrom);
      const strike = parts.strike ?? 0, rise = parts.rise ?? 0, fall = parts.fall ?? 0;
      return (
        <div style={{ ...cardStyle(), padding: "28px 36px" }}>
          <div style={{ ...mono, fontSize: 30, color: C.muted, textAlign: "center" }}>{p.label ?? "STRUK"}</div>
          <div style={{ marginTop: 18 }}>
            {(rows.length ? rows : [{ label: "Produk", value: "" }]).map((r, i) => (
              <div key={i} style={{ ...mono, display: "flex", justifyContent: "space-between", fontSize: 34, height: 62, alignItems: "center", color: C.ink }}><span>{r.label}</span><span>{r.value}</span></div>
            ))}
          </div>
          <div style={{ borderTop: `4px dashed ${C.muted}`, marginTop: 6, paddingTop: 14, display: "flex", justifyContent: "space-between", alignItems: "center", position: "relative" }}>
            <span style={{ ...display, fontSize: 40 }}>Total</span>
            <span style={{ position: "relative" }}><span style={{ ...display, fontSize: fit(shown, W * 0.5, 60), color: rise > 0 ? C.accent : fall > 0 ? C.ok : toneColor(p.tone), opacity: 1 - 0.45 * strike }}>{shown}</span><StrikeLine p={strike} top="50%" /></span>
          </div>
          <ChangeBadge p={rise || fall} dir={fall > 0 ? "down" : "up"} />
          <CheckBadge p={parts.check ?? 0} />
          <StampOverlay p={parts.stampOn ?? 0} text={values.stampOn} />
        </div>
      );
    }
    case "discount": {
      return (
        <div style={{ position: "absolute", inset: 0, boxSizing: "border-box", background: C.sticker, border: `6px solid ${C.ink}`, borderRadius: 24, boxShadow: `0 10px 0 ${C.ink}`, transform: "rotate(-6deg)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
          <span style={{ ...display, fontSize: fit(text, W - 60, 110), color: C.ink, lineHeight: 1 }}>{text}</span>
          {p.label ? <span style={{ ...mono, fontSize: 30, marginTop: 8 }}>{p.label}</span> : null}
          <StampOverlay p={parts.stampOn ?? 0} text={values.stampOn} />
        </div>
      );
    }
    case "chat": return <ChatProp {...p} />;
    case "message": {
      const send = parts.send, unread = parts.unread;
      const sp = send === undefined ? 1 : send;
      return (
        <div style={{ position: "absolute", inset: 0 }}>
          <div style={{ position: "absolute", right: 0, top: 0, maxWidth: W, boxSizing: "border-box", background: C.chatOut, border: `4px solid ${C.ink}`, borderRadius: "36px 36px 8px 36px", padding: "22px 30px", opacity: clamp01(sp * 3), transform: `translateX(${(1 - sp) * 120}px)` }}>
            <div style={{ ...display, fontWeight: 500, fontSize: 38, lineHeight: 1.2, color: C.ink }}>{text}</div>
            <Ticks color={unread !== undefined ? C.muted : C.chat} />
          </div>
          {unread !== undefined && unread > 0 ? <div style={{ ...mono, position: "absolute", right: 8, top: 140, fontSize: 30, color: C.accent, opacity: unread }}>{values.unread ?? "belum dibalas"}</div> : null}
          <StampOverlay p={parts.stampOn ?? 0} text={values.stampOn} />
        </div>
      );
    }
    case "notification": {
      return (
        <div style={{ ...cardStyle(), display: "flex", alignItems: "center", gap: 26, padding: "0 28px" }}>
          <div style={{ width: 100, height: 100, flex: "none", borderRadius: 24, background: C.accent, display: "flex", alignItems: "center", justifyContent: "center" }}><Icon id="ph:bell-ringing" size={66} color="#fff" /></div>
          <div style={{ minWidth: 0 }}>
            <div style={{ ...display, fontSize: fit(text, W - 200, 42, 30), color: C.ink }}>{text}</div>
            {p.label ? <div style={{ ...mono, fontSize: 28, color: C.muted, marginTop: 6 }}>{p.label}</div> : null}
          </div>
          <StampOverlay p={parts.stampOn ?? 0} text={values.stampOn} />
        </div>
      );
    }
    case "admin": {
      const off = parts.offline ?? 0, typing = parts.typing;
      return (
        <div style={{ ...cardStyle(), display: "flex", alignItems: "center", gap: 30, padding: "0 34px" }}>
          <div style={{ width: 170, height: 170, flex: "none", borderRadius: 85, background: C.bar, display: "flex", alignItems: "center", justifyContent: "center", opacity: 1 - 0.55 * off }}><Icon id="ph:user" size={120} /></div>
          <div>
            <div style={{ ...display, fontSize: fit(text, W - 280, 48, 32), color: C.ink }}>{text}</div>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 12 }}>
              <span style={{ width: 22, height: 22, borderRadius: 11, background: off > 0.5 ? C.muted : C.ok }} />
              <span style={{ ...mono, fontSize: 30, color: off > 0.5 ? C.muted : C.ok }}>{off > 0.5 ? "offline" : "online"}</span>
            </div>
            {typing !== undefined && typing > 0 && typing < 1 ? <div style={{ marginTop: 10 }}><TypingDots frame={frame} fps={fps} /></div> : null}
          </div>
          <StampOverlay p={parts.stampOn ?? 0} text={values.stampOn} />
        </div>
      );
    }
    case "clock": {
      const t = parts.tick ?? 0;
      const face = Math.min(W, 300);
      const lab = values.tick ?? p.label;
      return (
        <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center" }}>
          <div style={{ width: face, height: face, position: "relative" }}>
            <svg viewBox="0 0 100 100" width={face} height={face} style={{ display: "block" }}>
              <circle cx={50} cy={50} r={45} fill={C.paper} stroke={C.ink} strokeWidth={5} />
              {Array.from({ length: 12 }, (_, i) => <line key={i} x1={50} y1={10} x2={50} y2={i % 3 === 0 ? 17 : 14} stroke={C.ink} strokeWidth={i % 3 === 0 ? 3 : 2} strokeLinecap="round" transform={`rotate(${i * 30} 50 50)`} />)}
              <line x1={50} y1={50} x2={50} y2={30} stroke={C.ink} strokeWidth={5} strokeLinecap="round" transform={`rotate(${300 + 60 * t} 50 50)`} />
              <line x1={50} y1={50} x2={50} y2={18} stroke={C.accent} strokeWidth={3.5} strokeLinecap="round" transform={`rotate(${720 * t} 50 50)`} />
              <circle cx={50} cy={50} r={4} fill={C.ink} />
            </svg>
          </div>
          {lab ? <div style={{ ...display, fontSize: fit(lab, W, 46, 28), marginTop: 14, whiteSpace: "nowrap", color: t > 0 ? C.accent : C.ink }}>{parts.tick !== undefined ? withDisplayNumber(lab, (displayNumber(lab) ?? 0) * t) : lab}</div> : null}
        </div>
      );
    }
    case "timer": {
      const t = parts.tick ?? parts.countTo;
      const v = values.tick ?? text;
      const shown = t !== undefined && displayNumber(v) !== null ? withDisplayNumber(v, (displayNumber(v) ?? 0) * t) : v;
      return (
        <div style={{ ...cardStyle(t !== undefined && t > 0 ? C.accent : C.ink), display: "flex", alignItems: "center", gap: 30, padding: "0 36px" }}>
          <div style={{ flex: "none", transform: `rotate(${180 * (t ?? 0)}deg)` }}><Icon id="ph:hourglass-medium" size={130} /></div>
          <div>
            {p.label ? <div style={{ ...mono, fontSize: 30, color: C.muted }}>{p.label}</div> : null}
            <div style={{ ...display, fontSize: fit(shown, W - 240, 96, 40), color: t !== undefined && t > 0 ? C.accent : C.ink, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{shown}</div>
          </div>
        </div>
      );
    }
    case "calendar": {
      const s = parts.skip;
      const next = values.skip;
      const k = s ?? 0;
      return (
        <div style={{ ...cardStyle(), overflow: "hidden" }}>
          <div style={{ ...mono, height: 70, background: C.accent, color: "#fff", fontSize: 30, display: "flex", alignItems: "center", justifyContent: "center" }}>{p.label ?? "KALENDER"}</div>
          <div style={{ position: "absolute", left: 0, right: 0, top: 70, bottom: 0, overflow: "hidden" }}>
            <div style={{ ...display, position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: fit(text, W - 40, 110), color: C.ink, opacity: next ? 1 - k : 1, transform: `translateY(${next ? -90 * k : 0}px)` }}>{text}</div>
            {next ? <div style={{ ...display, position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: fit(next, W - 40, 110), color: C.accent, opacity: k, transform: `translateY(${90 * (1 - k)}px)` }}>{next}</div> : null}
          </div>
        </div>
      );
    }
    case "buyer": {
      // wajah: netral → mood (kecewa/senang) → mood2 (opsional, mis. senang di toko lain); crossfade per kejadian
      const iconSize = Math.min(W, 220) * 0.78;
      const face = (v: string | undefined) => (v === "happy" ? { id: "ph:smiley", color: C.ok } : { id: "ph:smiley-sad", color: C.accent });
      const layers: Array<{ id: string; color: string; o: number }> = [];
      const m1 = parts.mood, m2 = parts.mood2;
      const base = { id: "ph:user", color: C.ink };
      layers.push({ ...base, o: 1 - (m1 ?? 0) });
      if (m1 !== undefined) layers.push({ ...face(values.mood), o: (m1 ?? 0) * (1 - (m2 ?? 0)) });
      if (m2 !== undefined) layers.push({ ...face(values.mood2), o: m2 });
      const edge = layers.reduce((a, b) => (b.o > a.o ? b : a)).color;
      return (
        <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center" }}>
          <div style={{ width: 220, height: 220, boxSizing: "border-box", borderRadius: 110, background: C.paper, border: `6px solid ${edge}`, position: "relative" }}>
            {layers.map((l, i) => <div key={i} style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", opacity: l.o }}><Icon id={l.id} size={iconSize} color={l.color} /></div>)}
          </div>
          {p.label ? <div style={{ ...mono, fontSize: 32, marginTop: 12, color: C.ink, whiteSpace: "nowrap" }}>{p.label}</div> : null}
          <StampOverlay p={parts.stampOn ?? 0} text={values.stampOn} />
        </div>
      );
    }
    case "store": {
      const empty = parts.empty ?? 0;
      const edge = p.tone === "bad" ? C.accent : p.tone === "good" ? C.ok : C.ink;
      return (
        <div style={{ ...cardStyle(edge), overflow: "visible" }}>
          <div style={{ height: 58, borderRadius: "22px 22px 0 0", background: `repeating-linear-gradient(90deg, ${edge} 0 52px, ${C.paper} 52px 104px)`, borderBottom: `5px solid ${edge}` }} />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", paddingTop: 16 }}>
            <Icon id="ph:storefront" size={150} color={edge} style={{ opacity: 1 - 0.6 * empty }} />
            <div style={{ ...display, fontSize: fit(text, W - 50, 44, 30), color: C.ink, marginTop: 6, whiteSpace: "nowrap" }}>{text}</div>
          </div>
          <StampOverlay p={parts.stampOn ?? 0} text={values.stampOn} />
        </div>
      );
    }
    case "crowd": {
      const empty = parts.empty ?? 0;
      const size = Math.min(170, Math.floor((W - 60) / 4));
      return (
        <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center" }}>
          <div style={{ display: "flex", gap: 20, height: 230, alignItems: "center" }}>
            {[0, 1, 2, 3].map((i) => <Icon key={i} id="ph:user" size={size} style={{ opacity: i === 0 ? 1 : 1 - clamp01(empty * 3 - (3 - i) * 0.6) }} />)}
          </div>
          {p.label ? <div style={{ ...mono, fontSize: 32, color: C.ink }}>{p.label}</div> : null}
        </div>
      );
    }
    /* ── P5 Iklan & uang ── */
    case "wallet": case "ad": {
      // nominal berjalan: countTo/rise/fall; empty = saldo/biaya dihitung turun ke 0
      const empty = parts.empty ?? 0;
      const to = displayNumber(text);
      let shown = runningText(text, parts, p.countFrom);
      if (parts.empty !== undefined && to !== null) shown = empty >= 0.98 ? "Habis" : withDisplayNumber(text, to * (1 - empty));
      const rise = parts.rise ?? 0, fall = parts.fall ?? 0, strike = parts.strike ?? 0;
      const color = rise > 0 ? C.accent : fall > 0 ? C.ok : empty > 0.5 ? C.accent : toneColor(p.tone);
      const isAd = kind === "ad";
      return (
        <div style={{ ...cardStyle(rise > 0 || (empty > 0.5) ? C.accent : C.ink), display: "flex", alignItems: "center", gap: 28, padding: "0 32px" }}>
          <div style={{ width: 150, height: 150, flex: "none", borderRadius: 24, background: isAd ? C.accent : C.bar, display: "flex", alignItems: "center", justifyContent: "center", opacity: 1 - 0.4 * empty }}>
            <Icon id={isAd ? "ph:megaphone" : "ph:wallet"} size={100} color={isAd ? "#fff" : C.ink} />
          </div>
          <div style={{ minWidth: 0, position: "relative" }}>
            <div style={{ ...mono, fontSize: 30, color: C.muted, whiteSpace: "nowrap" }}>{p.label ?? (isAd ? "Iklan" : "Saldo")}</div>
            {/* nominal lama tercoret setelah replace ("harga coret"), baris sendiri agar tidak menabrak tepi */}
            {values.was ? <div style={{ marginTop: 4 }}><span style={{ ...display, position: "relative", fontSize: fit(values.was, W - 260, 40, 28), color: C.muted, whiteSpace: "nowrap" }}>{values.was}<span style={{ position: "absolute", left: -6, right: -6, top: "54%", height: 6, marginTop: -3, background: C.accent, borderRadius: 3, transform: "rotate(-6deg)" }} /></span></div> : null}
            <div style={{ position: "relative", display: "inline-block" }}>
              <span style={{ ...display, fontSize: fit(shown, W - 260, 84, 36), color, opacity: 1 - 0.45 * strike, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums", display: "inline-block", transform: `scale(${1 + 0.08 * Math.sin(Math.PI * Math.max(rise, fall))})`, transformOrigin: "left center" }}>{shown}</span>
              <StrikeLine p={strike} top="50%" />
            </div>
          </div>
          <ChangeBadge p={rise || fall} dir={fall > 0 ? "down" : "up"} />
          <CheckBadge p={parts.check ?? 0} />
          <StampOverlay p={parts.stampOn ?? 0} text={values.stampOn} />
        </div>
      );
    }
    case "coins": {
      const empty = parts.empty ?? 0, fill = parts.fill;
      return (
        <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center" }}>
          <div style={{ width: 260, height: 260, boxSizing: "border-box", borderRadius: 130, background: C.sticker, border: `6px solid ${C.ink}`, display: "flex", alignItems: "center", justifyContent: "center", position: "relative", opacity: 1 - 0.75 * empty, transform: `scale(${1 - 0.25 * empty})` }}>
            <Icon id="ph:coins" size={170} />
            {fill !== undefined && fill > 0 ? <div style={{ ...display, position: "absolute", right: -18, top: -14, minWidth: 80, height: 80, padding: "0 12px", boxSizing: "border-box", borderRadius: 40, background: C.accent, color: "#fff", border: `5px solid ${C.ink}`, fontSize: 38, display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${backOut(fill)})` }}>{values.fill ?? "+"}</div> : null}
          </div>
          {p.label ? <div style={{ ...mono, fontSize: 32, marginTop: 12, color: C.ink, whiteSpace: "nowrap" }}>{p.label}</div> : null}
        </div>
      );
    }
    case "trend": {
      // garis tren digambar kiri→kanan (stroke-dashoffset) sesuai rise/fall; tanpa kejadian = garis datar diam
      const rise = parts.rise, fall = parts.fall;
      const k = rise ?? fall ?? 1;
      const dir = fall !== undefined ? "down" : rise !== undefined ? "up" : "flat";
      const w = W - 80, h = H - 150;
      const ys = dir === "up" ? [0.85, 0.7, 0.75, 0.45, 0.5, 0.12] : dir === "down" ? [0.15, 0.3, 0.25, 0.55, 0.5, 0.88] : [0.5, 0.45, 0.55, 0.48, 0.52, 0.5];
      const pts = ys.map((y, i) => [Math.round((i / (ys.length - 1)) * w), Math.round(y * h)]);
      const len = pts.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]), 0);
      const color = dir === "up" ? (p.tone === "bad" ? C.accent : C.ok) : dir === "down" ? (p.tone === "good" ? C.ok : C.accent) : C.ink;
      const last = pts[pts.length - 1];
      return (
        <div style={{ ...cardStyle(), padding: "24px 40px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", height: 60 }}>
            <span style={{ ...mono, fontSize: 30, color: C.muted, whiteSpace: "nowrap" }}>{p.label ?? "Tren"}</span>
            {text ? <span style={{ ...display, fontSize: fit(text, W * 0.45, 56, 32), color, opacity: clamp01(k * 2 - 0.6), whiteSpace: "nowrap" }}>{text}</span> : null}
          </div>
          <svg width={w} height={h} style={{ display: "block", marginTop: 20, overflow: "visible" }}>
            <line x1={0} y1={h} x2={w} y2={h} stroke={C.bar} strokeWidth={4} />
            <polyline points={pts.map((q) => q.join(",")).join(" ")} fill="none" stroke={color} strokeWidth={10} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={len} strokeDashoffset={len * (1 - k)} />
            {k >= 0.98 ? <circle cx={last[0]} cy={last[1]} r={14} fill={color} /> : null}
          </svg>
          <ChangeBadge p={dir === "flat" ? 0 : clamp01((k - 0.8) * 5)} dir={dir === "down" ? "down" : "up"} color={color} />
          <StampOverlay p={parts.stampOn ?? 0} text={values.stampOn} />
        </div>
      );
    }
    case "bars": {
      const rows = (p.rows ?? []).slice(0, 4);
      const nums = rows.map((r) => displayNumber(r.value) ?? 0);
      const max = Math.max(1, ...nums);
      const g = parts.fill;
      return (
        <div style={{ ...cardStyle(), padding: "34px 36px 0" }}>
          {rows.map((r, i) => {
            const grow = g === undefined ? 1 : clamp01(g * rows.length - i * 0.6);
            const isMax = nums[i] === max;
            return (
              <div key={i} style={{ height: 96, display: "flex", alignItems: "center", gap: 20 }}>
                <span style={{ ...mono, width: 170, flex: "none", fontSize: 30, color: C.ink, whiteSpace: "nowrap", overflow: "hidden" }}>{r.label}</span>
                <div style={{ flex: 1, height: 52, position: "relative" }}>
                  <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${(nums[i] / max) * 100}%`, background: isMax ? C.accent : C.ink, borderRadius: 12, transformOrigin: "left center", transform: `scaleX(${grow})` }} />
                </div>
                <span style={{ ...display, width: 150, flex: "none", textAlign: "right", fontSize: 40, color: isMax ? C.accent : C.ink, opacity: clamp01(grow * 2 - 0.5), whiteSpace: "nowrap" }}>{r.value}</span>
              </div>
            );
          })}
        </div>
      );
    }
    /* ── P6 Umum ── */
    case "number": {
      const shown = runningText(text, parts, p.countFrom);
      const rise = parts.rise ?? 0, fall = parts.fall ?? 0, strike = parts.strike ?? 0;
      const color = rise > 0 ? (p.tone === "bad" ? C.accent : C.ok) : fall > 0 ? (p.tone === "good" ? C.ok : C.accent) : p.tone === "neutral" || !p.tone ? C.accent : toneColor(p.tone);
      return (
        <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
          {p.label ? <div style={{ ...mono, fontSize: 34, color: C.muted, whiteSpace: "nowrap" }}>{p.label}</div> : null}
          {values.was ? <span style={{ ...display, position: "relative", fontSize: 54, color: C.muted, whiteSpace: "nowrap", marginTop: 6 }}>{values.was}<span style={{ position: "absolute", left: -8, right: -8, top: "54%", height: 8, marginTop: -4, background: C.accent, borderRadius: 4, transform: "rotate(-6deg)" }} /></span> : null}
          <div style={{ position: "relative" }}>
            <span style={{ ...display, fontSize: fit(shown, W, 170, 60), lineHeight: 1.05, color, opacity: 1 - 0.45 * strike, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums", display: "inline-block", transform: `scale(${1 + 0.08 * Math.sin(Math.PI * Math.max(rise, fall))})` }}>{shown}</span>
            <StrikeLine p={strike} top="50%" height={16} />
          </div>
          <StampOverlay p={parts.stampOn ?? 0} text={values.stampOn} />
        </div>
      );
    }
    case "icon": {
      const empty = parts.empty ?? 0;
      const id = p.icon && HERO_ICONS[p.icon] ? p.icon : "ph:question";
      return (
        <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center" }}>
          <div style={{ position: "relative", width: 300, height: 300 }}>
            <Icon id={id} size={300} color={toneColor(p.tone)} style={{ opacity: 1 - 0.65 * empty }} />
            <CheckBadge p={parts.check ?? 0} />
          </div>
          {p.label ? <div style={{ ...display, fontSize: fit(p.label, W + 200, 52, 32), marginTop: 10, color: C.ink, whiteSpace: "nowrap" }}>{p.label}</div> : null}
          <StampOverlay p={parts.stampOn ?? 0} text={values.stampOn} />
        </div>
      );
    }
    case "stamp": {
      const color = p.tone === "bad" ? C.accent : C.ok;
      return (
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <div style={{ ...display, fontSize: fit(text, W - 80, 96, 44), color, background: C.paper, border: `10px solid ${color}`, borderRadius: 20, padding: "14px 40px", textTransform: "uppercase", whiteSpace: "nowrap", transform: "rotate(-6deg)" }}>{text}</div>
        </div>
      );
    }
    case "arrow": {
      const y = p.label ? 130 : 75;
      return (
        <div style={{ position: "absolute", inset: 0 }}>
          {p.label ? <div style={{ ...display, position: "absolute", left: 0, right: 0, top: 0, textAlign: "center", fontSize: fit(p.label, W, 52, 32), color: C.accent, whiteSpace: "nowrap" }}>{p.label}</div> : null}
          <svg width={W} height={H} style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }}>
            <line x1={20} y1={y} x2={W - 70} y2={y} stroke={C.ink} strokeWidth={16} strokeLinecap="round" />
            <path d={`M ${W - 110} ${y - 50} L ${W - 30} ${y} L ${W - 110} ${y + 50}`} fill="none" stroke={C.ink} strokeWidth={16} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      );
    }
    case "label": {
      const strike = parts.strike ?? 0;
      return (
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <span style={{ ...display, position: "relative", fontSize: fit(text, W, 84, 40), color: toneColor(p.tone), opacity: 1 - 0.45 * strike, whiteSpace: "nowrap" }}>{text}<StrikeLine p={strike} top="50%" /></span>
          <StampOverlay p={parts.stampOn ?? 0} text={values.stampOn} />
        </div>
      );
    }
    case "phone": {
      const send = parts.send;
      const note = values.send ?? p.label ?? "Pesanan baru";
      return (
        <div style={{ position: "absolute", inset: 0, boxSizing: "border-box", background: C.ink, borderRadius: 56, padding: 18, boxShadow: `0 10px 0 ${C.ink}` }}>
          <div style={{ position: "relative", width: "100%", height: "100%", borderRadius: 40, background: C.paper, overflow: "hidden" }}>
            <div style={{ position: "absolute", left: "50%", top: 14, width: 110, height: 28, marginLeft: -55, borderRadius: 14, background: C.ink }} />
            <div style={{ position: "absolute", left: 0, right: 0, top: 200, textAlign: "center" }}>
              <Icon id="ph:storefront" size={130} style={{ margin: "0 auto" }} />
              <div style={{ ...display, fontSize: fit(text, W - 80, 48, 30), marginTop: 14, color: C.ink, whiteSpace: "nowrap" }}>{text}</div>
            </div>
            {send !== undefined && send > 0 ? (
              <div style={{ position: "absolute", left: 16, right: 16, top: 60, boxSizing: "border-box", background: C.paper, border: `4px solid ${C.ink}`, borderRadius: 22, padding: "16px 18px", display: "flex", alignItems: "center", gap: 14, opacity: clamp01(send * 3), transform: `translateY(${-(1 - send) * 120}px)` }}>
                <div style={{ width: 56, height: 56, flex: "none", borderRadius: 14, background: C.accent, display: "flex", alignItems: "center", justifyContent: "center" }}><Icon id="ph:bell-ringing" size={36} color="#fff" /></div>
                <span style={{ ...display, fontSize: 30, lineHeight: 1.15, color: C.ink, minWidth: 0 }}>{note}</span>
              </div>
            ) : null}
            <CheckBadge p={parts.check ?? 0} />
          </div>
          <StampOverlay p={parts.stampOn ?? 0} text={values.stampOn} />
        </div>
      );
    }
    default: return null;
  }
}

/** Jendela chat ringkas: header + bubble; kejadian send/unread/reply/typing/tick. */
const ChatProp: React.FC<StoryboardPropProps> = (p) => {
  const { resolved, parts, values = {}, frame, fps } = p;
  const W = resolved.width;
  const msgs = p.messages?.length ? p.messages : [{ side: "out" as const, text: "Halo kak" }];
  const send = parts.send, unread = parts.unread, reply = parts.reply, typing = parts.typing, tick = parts.tick;
  const sp = send === undefined ? 1 : send;
  const title = p.text ?? "Chat";
  const waitText = values.tick;
  return (
    <div style={{ ...cardStyle(), overflow: "hidden", display: "flex", flexDirection: "column" }}>
      <div style={{ height: 104, flex: "none", display: "flex", alignItems: "center", gap: 18, padding: "0 24px", borderBottom: "3px solid #E3E6E8", background: C.paper }}>
        <div style={{ ...display, width: 64, height: 64, borderRadius: 32, background: C.accent, color: "#fff", fontSize: 34, textAlign: "center", lineHeight: "64px", flex: "none" }}>{title.slice(0, 1).toUpperCase()}</div>
        <div style={{ ...display, fontSize: fit(title, W * 0.4, 36, 28), flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden" }}>{title}</div>
        {tick !== undefined && waitText ? (
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 16px", borderRadius: 999, border: `4px solid ${tick > 0 ? C.accent : C.ink}`, background: C.paper, opacity: clamp01(tick * 6 + 0.001) }}>
            <MiniClock size={46} p={tick} color={tick > 0 ? C.accent : C.ink} />
            <span style={{ ...display, fontSize: 36, color: tick > 0 ? C.accent : C.ink, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{displayNumber(waitText) !== null ? withDisplayNumber(waitText, (displayNumber(waitText) ?? 0) * tick) : waitText}</span>
          </div>
        ) : null}
      </div>
      <div style={{ flex: 1, background: "linear-gradient(#D6E6C3,#B7D2A4)", padding: "22px 22px 0", position: "relative" }}>
        {msgs.map((m, i) => {
          const out = m.side === "out";
          const k = out ? sp : 1;
          return (
            <div key={i} style={{ display: "flex", justifyContent: out ? "flex-end" : "flex-start", height: 128, alignItems: "flex-start" }}>
              <div style={{ maxWidth: "78%", boxSizing: "border-box", background: out ? C.chatOut : C.paper, borderRadius: out ? "32px 32px 8px 32px" : "32px 32px 32px 8px", padding: "16px 24px", opacity: clamp01(k * 3), transform: `translateX(${(1 - k) * (out ? 120 : -120)}px)` }}>
                <div style={{ ...display, fontWeight: 500, fontSize: 36, lineHeight: 1.2, color: C.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "clip" }}>{m.text}</div>
                {out ? <Ticks color={reply !== undefined && reply > 0.5 ? C.chat : C.muted} /> : null}
              </div>
            </div>
          );
        })}
        {/* label "belum dibalas" hilang begitu balasan masuk */}
        {unread !== undefined ? <div style={{ ...mono, fontSize: 30, textAlign: "right", color: C.accent, height: 52, marginTop: -6, opacity: unread * (1 - (reply ?? 0)) }}>{values.unread ?? "belum dibalas"}</div> : null}
        {reply !== undefined || typing !== undefined ? (
          <div style={{ display: "flex", justifyContent: "flex-start", height: 128, alignItems: "flex-start" }}>
            {reply !== undefined && reply > 0 ? (
              <div style={{ maxWidth: "78%", background: C.paper, borderRadius: "32px 32px 32px 8px", padding: "16px 24px", opacity: clamp01(reply * 3), transform: `translateX(${-(1 - reply) * 120}px)` }}>
                <div style={{ ...display, fontWeight: 500, fontSize: 36, color: C.ink, whiteSpace: "nowrap" }}>{values.reply}</div>
              </div>
            ) : typing !== undefined && typing > 0 ? (
              <div style={{ background: C.paper, borderRadius: "32px 32px 32px 8px", padding: "18px 26px" }}><TypingDots frame={frame} fps={fps} /></div>
            ) : null}
          </div>
        ) : null}
      </div>
      <StampOverlay p={parts.stampOn ?? 0} text={values.stampOn} />
    </div>
  );
};
