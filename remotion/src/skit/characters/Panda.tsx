import React from "react";
import type { PandaExpression } from "../types";

// ---------------------------------------------------------------------------
// Panda lembur — pekerja yang selalu "siap, Pak". Lingkar mata hitam sudah
// terbaca sebagai kantung mata; ekspresi mengatur kelopak, mulut, dan
// kemiringan kepala. Kontrak sama dengan Bos: expression + mouthOpen + blink.
// ---------------------------------------------------------------------------

type Eyes = "sleepy" | "flat" | "closed" | "wide";
type Mouth = "flat" | "forced" | "small" | "open";

interface Face {
  eyes: Eyes;
  mouth: Mouth;
  tilt: number;
  drool?: boolean;
}

const FACES: Record<PandaExpression, Face> = {
  mengantuk: { eyes: "sleepy", mouth: "flat", tilt: 0 },
  siap: { eyes: "sleepy", mouth: "forced", tilt: 0 },
  datar: { eyes: "flat", mouth: "flat", tilt: 0 },
  tertidur: { eyes: "closed", mouth: "small", tilt: -9, drool: true },
  melek: { eyes: "wide", mouth: "open", tilt: 0 },
};

const INK = "#1b1b22";
const FUR = "#f5f5f5";

function Eye({ type, cx, cy, blink }: { type: Eyes; cx: number; cy: number; blink: boolean }) {
  if (type === "closed" || (blink && type !== "wide")) {
    return <path d={`M${cx - 9},${cy + 1} Q${cx},${cy + 8} ${cx + 9},${cy + 1}`} fill="none" stroke={FUR} strokeWidth={3} strokeLinecap="round" />;
  }
  switch (type) {
    case "sleepy":
      return (
        <g>
          <path d={`M${cx - 8},${cy + 2} A8,8 0 0 0 ${cx + 8},${cy + 2} Z`} fill="#fff" />
          <circle cx={cx} cy={cy + 5} r={2.8} fill={INK} />
          <line x1={cx - 10} y1={cy + 2} x2={cx + 10} y2={cy + 2} stroke={FUR} strokeWidth={2.5} strokeLinecap="round" />
        </g>
      );
    case "flat":
      return (
        <g>
          <path d={`M${cx - 8},${cy + 4} A8,4 0 0 0 ${cx + 8},${cy + 4} Z`} fill="#fff" />
          <line x1={cx - 10} y1={cy + 4} x2={cx + 10} y2={cy + 4} stroke={FUR} strokeWidth={2.5} strokeLinecap="round" />
        </g>
      );
    case "wide":
      return (
        <g>
          <circle cx={cx} cy={cy} r={10} fill="#fff" />
          <circle cx={cx} cy={cy} r={2.5} fill={INK} />
        </g>
      );
  }
}

function MouthShape({ type, open }: { type: Mouth; open: boolean }) {
  if (open) return <ellipse cx={100} cy={139} rx={8} ry={6.5} fill="#5a1f33" />;
  switch (type) {
    case "flat":
      return <line x1={90} y1={137} x2={110} y2={137} stroke={INK} strokeWidth={3.5} strokeLinecap="round" />;
    case "forced":
      return <path d="M86,135 Q93,142 100,136 Q107,142 114,135" fill="none" stroke={INK} strokeWidth={3.5} strokeLinecap="round" />;
    case "small":
      return <path d="M93,136 Q100,141 107,136" fill="none" stroke={INK} strokeWidth={3} strokeLinecap="round" />;
    case "open":
      return <ellipse cx={100} cy={140} rx={9} ry={8} fill="#5a1f33" />;
  }
}

export const Panda: React.FC<{ expression: PandaExpression; mouthOpen: boolean; blink: boolean; width: number }> = ({
  expression,
  mouthOpen,
  blink,
  width,
}) => {
  const f = FACES[expression] ?? FACES.mengantuk;
  return (
    <svg viewBox="-20 -10 240 240" width={width} height={width} style={{ overflow: "visible" }}>
      {/* badan: kemeja biru, dasi merah, ID tag */}
      <path d="M26,236 Q32,162 76,152 L124,152 Q168,162 174,236 Z" fill="#4a6cf7" stroke={INK} strokeWidth={3.5} />
      <polygon points="84,152 100,174 116,152" fill={FUR} stroke={INK} strokeWidth={3} />
      <polygon points="96,172 104,172 108,214 100,222 92,214" fill="#e5484d" stroke={INK} strokeWidth={2.5} />
      <line x1={78} y1={156} x2={70} y2={196} stroke="#ffd166" strokeWidth={3} />
      <rect x={58} y={194} width={24} height={18} rx={3} fill="#fff" stroke={INK} strokeWidth={2.5} />
      <g transform={`rotate(${f.tilt} 100 140)`}>
        <circle cx={46} cy={54} r={20} fill={INK} />
        <circle cx={154} cy={54} r={20} fill={INK} />
        <ellipse cx={100} cy={100} rx={64} ry={56} fill={FUR} stroke={INK} strokeWidth={4} />
        <ellipse cx={71} cy={103} rx={18} ry={24} transform="rotate(-18 71 103)" fill={INK} />
        <ellipse cx={129} cy={103} rx={18} ry={24} transform="rotate(18 129 103)" fill={INK} />
        <Eye type={f.eyes} cx={72} cy={102} blink={blink} />
        <Eye type={f.eyes} cx={128} cy={102} blink={blink} />
        <ellipse cx={100} cy={124} rx={10} ry={6.5} fill={INK} />
        <MouthShape type={f.mouth} open={mouthOpen} />
        {f.drool && <path d="M110,140 Q115,153 109,156 Q104,149 110,140 Z" fill="#6ec6ff" stroke={INK} strokeWidth={1.5} />}
      </g>
    </svg>
  );
};
