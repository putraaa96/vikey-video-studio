import React from "react";
import type { BosExpression } from "../types";

// ---------------------------------------------------------------------------
// Pak Bos (Mas Owner) — karakter 2D vektor orisinal: topi biru, apron koral.
// Ekspresi = data (mata, alis, mulut, aksen), bukan gambar terpisah, supaya
// bisa diganti aset seniman nanti tanpa mengubah kontrak (expression +
// mouthOpen + blink). Koordinat lokal 200×220, viewBox memberi ruang aksen.
// ---------------------------------------------------------------------------

type Eyes = "dot" | "wide" | "happy" | "narrow" | "half";
type Mouth = "smile" | "grin" | "flat" | "frown" | "smirk" | "open";

interface Face {
  eyes: Eyes;
  browY: number;
  /** Positif = ujung dalam alis turun (marah); negatif = naik (heran/sedih). */
  browTilt: number;
  mouth: Mouth;
  blush?: boolean;
  anger?: boolean;
  sweat?: boolean;
}

const FACES: Record<BosExpression, Face> = {
  bangga: { eyes: "happy", browY: -3, browTilt: -2, mouth: "grin", blush: true },
  percayaDiri: { eyes: "dot", browY: 0, browTilt: 2, mouth: "smirk" },
  santai: { eyes: "half", browY: 2, browTilt: 0, mouth: "smile" },
  tersinggung: { eyes: "wide", browY: -5, browTilt: -4, mouth: "frown" },
  kesal: { eyes: "narrow", browY: 2, browTilt: 6, mouth: "frown", anger: true },
  menyalahkan: { eyes: "narrow", browY: 0, browTilt: 7, mouth: "open", anger: true },
  kaget: { eyes: "wide", browY: -8, browTilt: -3, mouth: "open", sweat: true },
};

const INK = "#2a2230";
const LIP = "#6b2d2d";

function Eye({ type, cx, cy, blink }: { type: Eyes; cx: number; cy: number; blink: boolean }) {
  if (blink && (type === "dot" || type === "wide" || type === "half")) {
    return <line x1={cx - 8} y1={cy} x2={cx + 8} y2={cy} stroke={INK} strokeWidth={3.5} strokeLinecap="round" />;
  }
  switch (type) {
    case "dot":
      return (
        <g>
          <circle cx={cx} cy={cy} r={5.5} fill={INK} />
          <circle cx={cx + 2} cy={cy - 2} r={1.8} fill="#fff" />
        </g>
      );
    case "wide":
      return (
        <g>
          <circle cx={cx} cy={cy} r={11} fill="#fff" stroke={INK} strokeWidth={2.5} />
          <circle cx={cx} cy={cy + 1} r={3} fill={INK} />
        </g>
      );
    case "happy":
      return <path d={`M${cx - 10},${cy + 3} Q${cx},${cy - 9} ${cx + 10},${cy + 3}`} fill="none" stroke={INK} strokeWidth={3.5} strokeLinecap="round" />;
    case "narrow":
      return (
        <g>
          <line x1={cx - 10} y1={cy} x2={cx + 10} y2={cy} stroke={INK} strokeWidth={4} strokeLinecap="round" />
          <circle cx={cx} cy={cy + 2.5} r={2.5} fill={INK} />
        </g>
      );
    case "half":
      return (
        <g>
          <path d={`M${cx - 7},${cy} A7,7 0 0 0 ${cx + 7},${cy} Z`} fill={INK} />
          <line x1={cx - 9} y1={cy} x2={cx + 9} y2={cy} stroke={INK} strokeWidth={3} strokeLinecap="round" />
        </g>
      );
  }
}

function MouthShape({ type, open }: { type: Mouth; open: boolean }) {
  if (open) return <ellipse cx={100} cy={134} rx={9} ry={type === "open" ? 10 : 7} fill={LIP} />;
  switch (type) {
    case "smile":
      return <path d="M88,130 Q100,140 112,130" fill="none" stroke={LIP} strokeWidth={3.5} strokeLinecap="round" />;
    case "grin":
      return <path d="M83,127 Q100,150 117,127 Z" fill={LIP} />;
    case "flat":
      return <line x1={90} y1={134} x2={110} y2={134} stroke={LIP} strokeWidth={3.5} strokeLinecap="round" />;
    case "frown":
      return <path d="M88,139 Q100,128 112,139" fill="none" stroke={LIP} strokeWidth={3.5} strokeLinecap="round" />;
    case "smirk":
      return <path d="M88,134 Q104,139 115,127" fill="none" stroke={LIP} strokeWidth={3.5} strokeLinecap="round" />;
    case "open":
      return <ellipse cx={100} cy={135} rx={7} ry={6} fill={LIP} />;
  }
}

export const Bos: React.FC<{ expression: BosExpression; mouthOpen: boolean; blink: boolean; width: number }> = ({
  expression,
  mouthOpen,
  blink,
  width,
}) => {
  const f = FACES[expression] ?? FACES.percayaDiri;
  const by = 97 + f.browY;
  const t = f.browTilt;
  return (
    <svg viewBox="-20 -10 240 240" width={width} height={width} style={{ overflow: "visible" }}>
      {/* badan: kemeja putih + apron koral */}
      <path d="M24,236 Q30,166 70,156 L130,156 Q170,166 176,236 Z" fill="#f2efe8" stroke="#1b1b22" strokeWidth={3} />
      <path d="M60,236 L67,162 L133,162 L140,236 Z" fill="#ff7a59" stroke="#1b1b22" strokeWidth={3} />
      <line x1={72} y1={162} x2={64} y2={157} stroke="#ff7a59" strokeWidth={6} />
      <line x1={128} y1={162} x2={136} y2={157} stroke="#ff7a59" strokeWidth={6} />
      <rect x={86} y={186} width={28} height={18} rx={4} fill="#ffd5c8" stroke="#1b1b22" strokeWidth={2} />
      <rect x={88} y={138} width={24} height={22} fill="#cf9970" />
      {/* kepala */}
      <circle cx={56} cy={102} r={9} fill="#d9a67c" stroke="#1b1b22" strokeWidth={3} />
      <circle cx={144} cy={102} r={9} fill="#d9a67c" stroke="#1b1b22" strokeWidth={3} />
      <ellipse cx={100} cy={100} rx={44} ry={48} fill="#e8b48c" stroke="#1b1b22" strokeWidth={3.5} />
      {/* topi */}
      <path d="M54,78 Q56,30 100,28 Q144,30 146,78 Z" fill="#2f6fed" stroke="#1b1b22" strokeWidth={3.5} />
      <path d="M50,80 Q100,66 162,86 L158,94 Q100,80 52,91 Z" fill="#1f4fb8" stroke="#1b1b22" strokeWidth={3} />
      <circle cx={100} cy={53} r={8} fill="#fff" />
      {/* wajah */}
      <line x1={70} y1={by - t} x2={92} y2={by + t} stroke={INK} strokeWidth={4} strokeLinecap="round" />
      <line x1={108} y1={by + t} x2={130} y2={by - t} stroke={INK} strokeWidth={4} strokeLinecap="round" />
      <Eye type={f.eyes} cx={82} cy={111} blink={blink} />
      <Eye type={f.eyes} cx={118} cy={111} blink={blink} />
      {f.blush && (
        <g fill="#e8808a" opacity={0.7}>
          <ellipse cx={68} cy={124} rx={8} ry={4.5} />
          <ellipse cx={132} cy={124} rx={8} ry={4.5} />
        </g>
      )}
      <MouthShape type={f.mouth} open={mouthOpen} />
      {f.anger && (
        <g stroke="#e5484d" strokeWidth={4} strokeLinecap="round" fill="none">
          <path d="M150,52 Q156,58 162,52" />
          <path d="M150,66 Q156,60 162,66" />
          <path d="M149,53 Q155,59 149,65" />
          <path d="M163,53 Q157,59 163,65" />
        </g>
      )}
      {f.sweat && <path d="M154,70 Q161,84 154,91 Q147,84 154,70 Z" fill="#6ec6ff" stroke="#1b1b22" strokeWidth={2} />}
    </svg>
  );
};
