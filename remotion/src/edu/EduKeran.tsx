import React from "react";
import { AbsoluteFill, Audio, Sequence, interpolate, spring, staticFile, useCurrentFrame } from "remotion";
import { LINES } from "./keran-script";
import { keranVoice } from "./keran-voice";

// ---------------------------------------------------------------------------
// Edukasi #1 "Sudah dililit seal tape, kok masih bocor?" — satu panggung
// (keran dipotong) yang berganti sudut sesuai baris narasi. Semua waktu
// diturunkan dari panjang suara tiap baris (scripts/edu-voice.ts).
// ---------------------------------------------------------------------------

export const EDU_FPS = 30;
export const INK = "#1d1b24";
export const BLUE = "#2f6fe0";
export const GREEN = "#2e9d57";
export const RED = "#e5484d";
export const AMBER = "#f0a02b";
export const CREAM = "#f6f0e3";
export const METAL = "#d4d9e1";
export const METAL_D = "#9aa3b2";
export const TAPE = "#fff3b0";
export const WATER = "#6ec6ff";
export const FONT = '"Bricolage Grotesque", system-ui, sans-serif';

type LineId = (typeof LINES)[number]["id"];
const VOICE = Object.fromEntries(keranVoice.map((v) => [v.id, v])) as Record<LineId, (typeof keranVoice)[number]>;

function buildTimeline() {
  let t = 8;
  const cues = {} as Record<LineId, { at: number; end: number }>;
  for (const line of LINES) {
    const at = t;
    t += VOICE[line.id].frames;
    cues[line.id] = { at, end: t };
    t += line.id === "l09" ? 22 : 12;
  }
  return { cues, total: t + 36 };
}
const TL = buildTimeline();
export const EDU_FRAMES = TL.total;
const at = (id: LineId, sec = 0) => TL.cues[id].at + Math.round(sec * EDU_FPS);

export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
export const ramp = (f: number, a: number, b: number) => interpolate(f, [a, b], [0, 1], clamp);
export const ease = (x: number) => 1 - Math.pow(1 - x, 3);
export const pop = (f: number, start: number) => (f < start ? 0 : spring({ frame: f - start, fps: EDU_FPS, config: { damping: 11, stiffness: 190 } }));
export const window_ = (f: number, from: number, to: number, fade = 6) => Math.min(ramp(f, from, from + fade), 1 - ramp(f, to - fade, to));

// ---- panggung (satu rentang waktu = satu sudut kamera) ----------------------
const STAGES = {
  hook: [0, at("l02") - 2],
  cut: [at("l02") - 2, at("l06", 3.45)],
  valve: [at("l06", 3.45), at("l07") - 2],
  wind: [at("l07") - 2, at("l09") - 2],
  fit: [at("l09") - 2, at("l10") - 2],
  end: [at("l10") - 2, TL.total + 4],
} as const;

// ---- bagian gambar ----------------------------------------------------------
export const stroke = { stroke: INK, strokeWidth: 5, strokeLinejoin: "round", strokeLinecap: "round" } as const;

/** Keran tuas seperempat putaran, tampak samping; ujung ulir di x=0, menghadap kiri. */
const Bibcock: React.FC<{ lever?: number; tape?: number; thread?: boolean }> = ({ lever = 0, tape = 0, thread = true }) => (
  <g>
    {/* ulir */}
    <rect x={0} y={-34} width={172} height={68} rx={6} fill={METAL} {...stroke} />
    {thread &&
      Array.from({ length: 9 }, (_, i) => (
        <line key={i} x1={14 + i * 18} y1={-34} x2={26 + i * 18} y2={34} stroke={METAL_D} strokeWidth={4} strokeLinecap="round" />
      ))}
    {/* seal tape: tiap pita = satu putaran */}
    {Array.from({ length: 5 }, (_, i) => {
      const k = Math.max(0, Math.min(1, tape - i));
      if (k <= 0) return null;
      const x = 150 - i * 26;
      return <path key={i} d={`M${x - 11} -36 L${x + 11} -36 L${x + 23} 36 L${x + 1} 36 Z`} fill={TAPE} opacity={0.35 + 0.65 * k} stroke={INK} strokeWidth={3} strokeLinejoin="round" />;
    })}
    {/* mur + badan */}
    <rect x={170} y={-52} width={30} height={104} rx={6} fill={METAL_D} {...stroke} />
    <rect x={198} y={-62} width={150} height={124} rx={18} fill={METAL} {...stroke} />
    {/* corong */}
    <path d="M290 60 L290 190 L338 190 L338 60 Z" fill={METAL} {...stroke} />
    <rect x={282} y={188} width={64} height={22} rx={6} fill={METAL_D} {...stroke} />
    {/* batang + tuas */}
    <rect x={252} y={-112} width={40} height={52} rx={6} fill={METAL_D} {...stroke} />
    <g transform={`rotate(${lever} 272 -128)`}>
      <rect x={236} y={-146} width={178} height={36} rx={18} fill={BLUE} {...stroke} />
      <circle cx={272} cy={-128} r={9} fill="#cfe0ff" stroke={INK} strokeWidth={4} />
    </g>
  </g>
);

export const Drop: React.FC<{ x: number; y: number; f: number; offset?: number; fall?: number; size?: number; opacity?: number }> = ({ x, y, f, offset = 0, fall = 130, size = 1, opacity = 1 }) => {
  const p = ((f + offset) % 34) / 34;
  const o = (p < 0.85 ? 1 : 1 - (p - 0.85) / 0.15) * opacity;
  const yy = y + ease(p) * fall + p * p * 20;
  return (
    <path
      d="M0 -15 C 9 0 11 9 0 13 C -11 9 -9 0 0 -15 Z"
      transform={`translate(${x} ${yy}) scale(${size * (0.7 + 0.3 * p)})`}
      fill={WATER}
      stroke={INK}
      strokeWidth={3}
      opacity={o}
    />
  );
};

export const Tag: React.FC<{ x: number; y: number; text: string; color?: string; t: number; w?: number; size?: number }> = ({ x, y, text, color = INK, t, w, size = 40 }) => {
  if (t <= 0.01) return null;
  const width = w ?? text.length * size * (text === text.toUpperCase() ? 0.7 : 0.58) + 60;
  return (
    <g transform={`translate(${x} ${y}) scale(${t})`} opacity={Math.min(1, t * 1.4)}>
      <rect x={-width / 2} y={-size * 0.95} width={width} height={size * 1.7} rx={size * 0.5} fill="#fffdf6" stroke={color} strokeWidth={5} />
      <text x={0} y={size * 0.28} textAnchor="middle" fontFamily={FONT} fontWeight={800} fontSize={size} fill={color}>
        {text}
      </text>
    </g>
  );
};

export const Ring: React.FC<{ x: number; y: number; r: number; color: string; t: number; f: number }> = ({ x, y, r, color, t, f }) =>
  t <= 0.01 ? null : (
    <circle cx={x} cy={y} r={r * (0.6 + 0.4 * t) * (1 + Math.sin(f / 5) * 0.03)} fill="none" stroke={color} strokeWidth={7} strokeDasharray="22 14" strokeDashoffset={-f * 1.4} opacity={t} />
  );

export const Badge: React.FC<{ x: number; y: number; ok: boolean; t: number }> = ({ x, y, ok, t }) =>
  t <= 0.01 ? null : (
    <g transform={`translate(${x} ${y}) scale(${t})`}>
      <circle r={44} fill={ok ? GREEN : RED} stroke={INK} strokeWidth={5} />
      {ok ? (
        <path d="M-20 2 L-6 16 L22 -14" fill="none" stroke="#fff" strokeWidth={10} strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <path d="M-17 -17 L17 17 M17 -17 L-17 17" fill="none" stroke="#fff" strokeWidth={10} strokeLinecap="round" />
      )}
    </g>
  );

const Wall: React.FC<{ socket?: boolean }> = ({ socket = true }) => (
  <g>
    <rect x={-70} y={-280} width={130} height={560} fill="#e6dac3" stroke={INK} strokeWidth={5} />
    {[-200, -110, -20, 70, 160, 250].map((y) => (
      <line key={y} x1={-70} y1={y} x2={60} y2={y} stroke="#cdbf9f" strokeWidth={4} />
    ))}
    {/* sok drat dalam, digambar tembus pandang (dipotong) */}
    {socket && (
      <g>
        <rect x={50} y={-48} width={134} height={96} rx={8} fill="#ffffff" fillOpacity={0.3} stroke={METAL_D} strokeWidth={6} strokeDasharray="14 8" />
        <rect x={176} y={-58} width={14} height={116} rx={4} fill={METAL_D} stroke={INK} strokeWidth={4} />
      </g>
    )}
  </g>
);

// ---- panggung 1: kait ---------------------------------------------------------
const STAGE_X = 150;
const STAGE_Y = 640;
const STAGE_S = 1.5;
const toCanvas = (x: number, y: number) => ({ x: STAGE_X + x * STAGE_S, y: STAGE_Y + y * STAGE_S });
const JOINT = toCanvas(184, 56);
const STEM = toCanvas(334, -60);
const KERAN_TIP = 60;

const Leaks: React.FC<{ f: number; a?: number; b?: number }> = ({ f, a = 1, b = 1 }) => (
  <g>
    <Drop x={184} y={58} f={f} offset={0} opacity={a} />
    <Drop x={176} y={58} f={f} offset={15} size={0.8} opacity={a} />
    {[0, 1, 2].map((i) => (
      <circle key={i} cx={322 + i * 12} cy={-58 + (i % 2) * 4} r={5 + ((f / 8 + i * 3) % 5) * 0.8} fill={WATER} stroke={INK} strokeWidth={2.5} opacity={b} />
    ))}
  </g>
);

const CutStage: React.FC<{ f: number }> = ({ f }) => {
  // tisu: lap sebentar saat "Lap sampai kering"
  const wipeA = at("l03", 1.4);
  const wipeB = at("l03", 2.8);
  const wp = ramp(f, wipeA, wipeB);
  const wiping = f >= wipeA && f <= wipeB + 6;
  const tissueX = 190 + Math.sin(wp * Math.PI * 3) * 150;
  const dryFrom = at("l03", 1.7);
  const wetAgain = at("l03", 3.45);
  const leakA = f < dryFrom ? 1 : f < wetAgain ? 0 : Math.min(1, ramp(f, wetAgain, wetAgain + 8));
  const beadsOnly = f >= wetAgain;
  const dim = (id: LineId) => (f >= at(id) ? 1 : 0);
  void dim;

  const ringThread = window_(f, at("l02", 1.4), at("l03", 0.1));
  const joint = f >= at("l04") ? 1 : 0;
  const stem = f >= at("l05") ? 1 : 0;
  const ringA = joint * (1 - ramp(f, at("l05", 0.9), at("l05", 1.4)) * 0.65);
  const wrong = window_(f, at("l06", 1.6), at("l06", 3.45));

  return (
    <g>
      <g transform={`translate(${STAGE_X} ${STAGE_Y}) scale(${STAGE_S})`}>
        <Wall />
        <g transform={`translate(${KERAN_TIP} 0)`}>
          <Bibcock tape={5} lever={0} />
        </g>
        {f < at("l03", 3.45) ? (
          <Leaks f={f} a={leakA} b={f < dryFrom ? 1 : 0} />
        ) : (
          <>
            <Drop x={184} y={58} f={f} offset={0} opacity={leakA * (f >= at("l04") ? 1 : 0.0)} />
            {beadsOnly && [0, 1, 2].map((i) => <circle key={i} cx={322 + i * 12} cy={-58 + (i % 2) * 4} r={5 + i} fill={WATER} stroke={INK} strokeWidth={2.5} />)}
            {beadsOnly && <circle cx={184} cy={60} r={7} fill={WATER} stroke={INK} strokeWidth={2.5} />}
          </>
        )}
        {wiping && (
          <g transform={`translate(${tissueX} 5) rotate(${Math.sin(wp * Math.PI * 3) * 8})`} opacity={window_(f, wipeA, wipeB + 6, 4)}>
            <rect x={-70} y={-48} width={140} height={96} rx={20} fill="#ffffff" stroke={INK} strokeWidth={5} />
            <path d="M-40 -20 L40 -20 M-40 2 L40 2 M-40 24 L26 24" stroke="#c9ccd6" strokeWidth={4} strokeLinecap="round" />
          </g>
        )}
      </g>

      <Tag x={540} y={300} text="PIPA DINDING" t={pop(f, at("l02", 3.2)) * window_(f, at("l02", 3.2), at("l03", 0.2))} size={34} />
      <Ring x={toCanvas(120, 0).x} y={toCanvas(120, 0).y} r={110} color={AMBER} t={ringThread} f={f} />
      <Tag x={toCanvas(120, 0).x} y={toCanvas(120, -90).y} text="ULIR" color={AMBER} t={pop(f, at("l02", 1.86)) * window_(f, at("l02", 1.86), at("l03", 0.1))} size={46} />

      <Tag x={540} y={300} text="LAP DULU SAMPAI KERING" t={pop(f, wipeA) * window_(f, wipeA, at("l03", 3.4))} size={36} />
      <Tag x={JOINT.x} y={JOINT.y + 120} text="?" color={AMBER} t={pop(f, wetAgain) * (1 - joint)} size={50} w={80} />
      <Tag x={STEM.x} y={STEM.y - 150} text="?" color={AMBER} t={pop(f, wetAgain + 3) * (1 - joint)} size={50} w={80} />

      <Ring x={JOINT.x} y={JOINT.y - 30} r={90} color={GREEN} t={ringA} f={f} />
      <Badge x={JOINT.x - 100} y={JOINT.y + 110} ok t={pop(f, at("l04", 1.65)) * (1 - ramp(f, at("l05", 1.2), at("l05", 1.7)) * 0.5)} />
      <Tag x={JOINT.x + 10} y={JOINT.y + 250} text="Sambungan ke pipa" color={GREEN} t={pop(f, at("l04", 0.1)) * (joint ? 1 - ramp(f, at("l05", 2.8), at("l05", 3.2)) : 0) * (1 - ramp(f, at("l06"), at("l06", 0.3)))} size={34} />
      <Tag x={JOINT.x + 10} y={JOINT.y + 320} text="Seal tape bisa bantu" color={GREEN} t={pop(f, at("l04", 1.65)) * (1 - ramp(f, at("l05"), at("l05", 0.4)))} size={34} />

      <Ring x={STEM.x} y={STEM.y - 20} r={90} color={RED} t={stem * window_(f, at("l05"), at("l06", 0.2))} f={f} />
      <Badge x={STEM.x + 215} y={300} ok={false} t={pop(f, at("l05", 1.0)) * window_(f, at("l05", 1.0), at("l06", 0.2))} />
      <Tag x={STEM.x - 70} y={335} text="Bawah tuas" color={RED} t={pop(f, at("l05")) * window_(f, at("l05"), at("l06", 0.2))} size={34} />
      <Tag x={STEM.x - 70} y={250} text="GANTI KERANNYA" color={RED} t={pop(f, at("l05", 2.9)) * window_(f, at("l05", 2.9), at("l06", 0.2))} size={34} />

      <Ring x={JOINT.x} y={JOINT.y - 30} r={90} color={AMBER} t={wrong} f={f} />
      <Tag x={JOINT.x + 40} y={JOINT.y + 190} text="Lilitannya salah?" color={AMBER} t={pop(f, at("l06", 1.7)) * wrong} size={38} />
    </g>
  );
};

// ---- panggung 2: kran stop ditutup ----------------------------------------------
const ValveStage: React.FC<{ f: number }> = ({ f }) => {
  const t0 = at("l06", 3.6);
  const turn = ease(ramp(f, t0, t0 + 24)) * 270;
  const closed = turn >= 268;
  return (
    <g>
      <rect x={60} y={700} width={420} height={90} fill={METAL} {...stroke} />
      <rect x={600} y={700} width={420} height={90} fill={METAL} {...stroke} />
      <rect x={470} y={660} width={140} height={170} rx={22} fill={METAL_D} {...stroke} />
      <rect x={525} y={580} width={30} height={90} rx={6} fill={METAL} {...stroke} />
      <g transform={`rotate(${turn} 540 545)`}>
        <circle cx={540} cy={545} r={92} fill="none" stroke={BLUE} strokeWidth={22} />
        <circle cx={540} cy={545} r={92} fill="none" stroke={INK} strokeWidth={5} />
        {[0, 90].map((a) => (
          <line key={a} x1={540} y1={545 - 92} x2={540} y2={545 + 92} stroke={BLUE} strokeWidth={14} strokeLinecap="round" transform={`rotate(${a} 540 545)`} />
        ))}
        <circle cx={540} cy={545} r={14} fill={INK} />
      </g>
      {/* air mengalir ke kiri, berhenti saat tutup */}
      {Array.from({ length: 6 }, (_, i) => {
        const run = closed ? 0 : 1;
        const x = 80 + ((i * 70 + f * 5 * run) % 380);
        return <circle key={i} cx={x} cy={745} r={11} fill={WATER} stroke={INK} strokeWidth={3} opacity={closed ? 0.35 : 1} />;
      })}
      <Tag x={540} y={930} text={closed ? "AIR MATI" : "TUTUP KRAN AIR"} color={closed ? GREEN : INK} t={pop(f, t0 + 3)} size={52} />
      <Badge x={780} y={540} ok t={pop(f, t0 + 26)} />
    </g>
  );
};

// ---- panggung 3: melilit seal tape --------------------------------------------
const EndView: React.FC<{ x: number; y: number; wrong: boolean; t: number; f: number }> = ({ x, y, wrong, t, f }) => {
  const color = wrong ? RED : GREEN;
  const draw = ramp(f, wrong ? at("l08", 0.2) : at("l07", 1.2), wrong ? at("l08", 0.8) : at("l07", 2.2));
  return (
    <g transform={`translate(${x} ${y}) scale(${t})`} opacity={Math.min(1, t * 1.5)}>
      <circle r={64} fill={METAL} {...stroke} />
      <circle r={34} fill="#fffdf6" {...stroke} />
      <g transform={wrong ? "scale(-1 1)" : undefined}>
        <path d="M0 -104 A104 104 0 1 1 -104 0" fill="none" stroke={color} strokeWidth={14} strokeLinecap="round" strokeDasharray={490} strokeDashoffset={490 * (1 - draw)} />
        {draw > 0.92 && <path d="M-104 -24 L-124 12 L-84 12 Z" fill={color} stroke={color} strokeWidth={4} strokeLinejoin="round" />}
      </g>
    </g>
  );
};

const WindStage: React.FC<{ f: number }> = ({ f }) => {
  const x0 = 110;
  const y0 = 790;
  const s = 1.6;
  const startWind = at("l07", 2.3);
  const wound = Math.min(5, Math.max(0, (f - startWind) / 9 + 0.0));
  const wrongT = ramp(f, at("l08", 0.1), at("l08", 1.6));
  const isWrong = f >= at("l08", 0.1);
  const count = Math.min(5, Math.ceil(Math.min(wound, 5)));
  const squeeze = f >= at("l07", 3.9) && !isWrong ? 1 : 0;
  return (
    <g>
      <g transform={`translate(${x0} ${y0}) scale(${s})`}>
        {/* pita yang terurai saat arah lilitan salah */}
        {isWrong ? (
          <g>
            <Bibcock tape={0} />
            {Array.from({ length: 5 }, (_, i) => {
              const x = 150 - i * 26;
              const dy = ease(wrongT) * (28 + i * 14);
              const rot = ease(wrongT) * (8 + i * 5);
              return (
                <g key={i} transform={`translate(0 ${dy}) rotate(${rot} ${x} 0)`} opacity={1 - 0.3 * wrongT}>
                  <path d={`M${x - 11} -36 L${x + 11} -36 L${x + 23} 36 L${x + 1} 36 Z`} fill={TAPE} stroke={INK} strokeWidth={3} strokeLinejoin="round" />
                </g>
              );
            })}
            <path d={`M20 36 C 10 ${70 + wrongT * 50}, ${-30 * wrongT} ${100 + wrongT * 60}, ${-10 - 40 * wrongT} ${150 * wrongT + 36}`} fill="none" stroke={INK} strokeWidth={9} strokeLinecap="round" opacity={wrongT} />
            <path d={`M20 36 C 10 ${70 + wrongT * 50}, ${-30 * wrongT} ${100 + wrongT * 60}, ${-10 - 40 * wrongT} ${150 * wrongT + 36}`} fill="none" stroke={TAPE} strokeWidth={5} strokeLinecap="round" opacity={wrongT} />
          </g>
        ) : (
          <g transform={squeeze ? `translate(0 0) scale(1 ${1 - 0.04 * Math.sin(ramp(f, at("l07", 3.9), at("l07", 4.6)) * Math.PI)})` : undefined}>
            <Bibcock tape={wound} />
          </g>
        )}
      </g>

      {/* gulungan seal tape */}
      {!isWrong && f < at("l07", 5.2) && (
        <g transform={`translate(${300 + Math.sin(f / 7) * 4} ${1060 + Math.cos(f / 9) * 4})`} opacity={window_(f, at("l07", 0.6), at("l07", 5.2))}>
          <circle r={68} fill="#ffe36b" stroke={INK} strokeWidth={5} />
          <circle r={30} fill="#fffdf6" stroke={INK} strokeWidth={5} />
        </g>
      )}

      <EndView x={830} y={340} wrong={isWrong} t={pop(f, at("l07", 0.9)) * (isWrong ? pop(f, at("l08", 0.0)) : 1)} f={f} />
      <Tag x={800} y={470} text={isWrong ? "BERLAWANAN" : "SEARAH JARUM JAM"} color={isWrong ? RED : GREEN} t={pop(f, at("l07", 1.3)) * (isWrong ? pop(f, at("l08", 0.1)) : 1)} size={30} />
      <Tag x={800} y={525} text="dilihat dari ujung ulir" t={pop(f, at("l07", 1.5))} size={26} />

      <Tag x={290} y={330} text={`${count || 1}x putaran`} color={BLUE} t={pop(f, at("l07", 2.2)) * (isWrong ? 0 : 1)} size={50} />
      <Tag x={290} y={420} text="3 - 5 putaran" t={pop(f, at("l07", 3.0)) * (isWrong ? 0 : 1)} size={34} />
      <Tag x={290} y={505} text="Kencang, ikuti alur ulir" color={GREEN} t={pop(f, at("l07", 3.9)) * (isWrong ? 0 : 1)} size={32} />
      <Badge x={880} y={1060} ok={false} t={pop(f, at("l08", 1.9)) * (isWrong ? 1 : 0)} />
      <Tag x={330} y={640} text="PITA TERURAI" color={RED} t={pop(f, at("l08", 1.8)) * (isWrong ? 1 : 0)} size={48} />
    </g>
  );
};

// ---- panggung 4: pasang & buka air --------------------------------------------
const FitStage: React.FC<{ f: number }> = ({ f }) => {
  const slide = ease(ramp(f, at("l09"), at("l09", 0.7)));
  const tipX = KERAN_TIP - 160 * (1 - slide);
  const openT = ease(ramp(f, at("l09", 2.3), at("l09", 3.0)));
  const stream = openT > 0.95;
  const sp = toCanvas(KERAN_TIP + 314, 210);
  const wrench = ramp(f, at("l09", 0.8), at("l09", 1.9));
  return (
    <g>
      <g transform={`translate(${STAGE_X} ${STAGE_Y}) scale(${STAGE_S})`}>
        <Wall />
        <g transform={`translate(${tipX} 0)`}>
          <Bibcock tape={5} lever={openT * 90} />
        </g>
        {wrench > 0 && wrench < 1 && (
          <g transform={`translate(${KERAN_TIP + 185} 0) rotate(${Math.sin(wrench * Math.PI * 4) * 10})`} opacity={window_(f, at("l09", 0.8), at("l09", 1.9), 5)}>
            <rect x={-18} y={-120} width={36} height={200} rx={14} fill="#c0c6d2" stroke={INK} strokeWidth={5} />
            <circle cx={0} cy={-120} r={34} fill="none" stroke={INK} strokeWidth={5} />
          </g>
        )}
      </g>
      {/* ember */}
      <path d={`M${sp.x - 130} 1030 L${sp.x + 130} 1030 L${sp.x + 100} 1130 L${sp.x - 100} 1130 Z`} fill="#8fb4e8" stroke={INK} strokeWidth={5} strokeLinejoin="round" />
      <ellipse cx={sp.x} cy={1030} rx={130} ry={16} fill="#cfe0ff" stroke={INK} strokeWidth={5} />
      {stream && (
        <g>
          <rect x={sp.x - 9} y={sp.y} width={18} height={1030 - sp.y} fill={WATER} stroke={INK} strokeWidth={3} opacity={0.95} />
          {[0, 1, 2].map((i) => (
            <circle key={i} cx={sp.x + (i - 1) * 22} cy={1030 + ((f * 2 + i * 9) % 20) - 14} r={5} fill={WATER} stroke={INK} strokeWidth={2.5} opacity={0.8} />
          ))}
        </g>
      )}
      <Tag x={540} y={300} text={stream ? "SAMBUNGAN KERING" : "PASANG & KENCANGKAN"} color={stream ? GREEN : INK} t={pop(f, at("l09", stream ? 2.9 : 0.1))} size={40} />
      <Badge x={JOINT.x - 40} y={JOINT.y + 110} ok t={pop(f, at("l09", 3.0))} />
    </g>
  );
};

// ---- panggung 5: penutup ----------------------------------------------------
const EndStage: React.FC<{ f: number }> = ({ f }) => {
  const bob = Math.sin(f / 6) * 10;
  return (
    <g>
      <g transform={`translate(540 700) scale(${0.8 + 0.2 * pop(f, at("l10")) })`}>
        <circle r={190} fill="#ffe36b" stroke={INK} strokeWidth={7} />
        <circle r={190} fill="none" stroke={INK} strokeWidth={4} strokeDasharray="8 14" transform="scale(0.8)" />
        <circle r={78} fill="#fffdf6" stroke={INK} strokeWidth={7} />
        <text y={140} textAnchor="middle" fontFamily={FONT} fontWeight={800} fontSize={36} fill={INK}>
          SEAL TAPE
        </text>
      </g>
      <g transform={`translate(540 ${1010 + bob})`} opacity={pop(f, at("l10", 1.6))}>
        <path d="M-50 -40 L50 -40 L50 -2 L86 -2 L0 64 L-86 -2 L-50 -2 Z" fill={BLUE} stroke={INK} strokeWidth={6} strokeLinejoin="round" />
      </g>
      <Tag x={540} y={400} text="Link ada di komentar" color={BLUE} t={pop(f, at("l10", 0.3))} size={50} />
    </g>
  );
};

const HookStage: React.FC<{ f: number }> = ({ f }) => (
  <g>
    <g transform={`translate(${STAGE_X} ${STAGE_Y}) scale(${STAGE_S})`}>
      <Wall />
      <g transform={`translate(${KERAN_TIP} 0)`}>
        <Bibcock tape={5} />
      </g>
      <Leaks f={f} />
    </g>
    <g transform={`translate(${540} ${270 + Math.sin(f / 6) * 6}) rotate(${Math.sin(f / 9) * 3})`} opacity={pop(f, 4)}>
      <text textAnchor="middle" fontFamily={FONT} fontWeight={800} fontSize={104} fill={RED} stroke={INK} strokeWidth={9} paintOrder="stroke" strokeLinejoin="round">
        KOK MASIH
      </text>
      <text y={104} textAnchor="middle" fontFamily={FONT} fontWeight={800} fontSize={104} fill={RED} stroke={INK} strokeWidth={9} paintOrder="stroke" strokeLinejoin="round">
        BOCOR?
      </text>
    </g>
  </g>
);

// ---- teks per kata ------------------------------------------------------------
const Caption: React.FC<{ f: number }> = ({ f }) => {
  const line = LINES.find((l) => f >= TL.cues[l.id].at - 2 && f < TL.cues[l.id].end + 8);
  if (!line) return null;
  const c = TL.cues[line.id];
  const words = VOICE[line.id].words;
  const local = (f - c.at) / EDU_FPS;
  let idx = -1;
  words.forEach((w, i) => {
    if (w.start <= local + 0.02) idx = i;
  });
  const op = Math.min(ramp(f, c.at - 2, c.at + 2), 1 - ramp(f, c.end + 2, c.end + 8));
  return (
    <div
      style={{
        position: "absolute", left: 60, right: 60, top: 1190, height: 360, display: "flex", alignItems: "center", justifyContent: "center",
        flexWrap: "wrap", alignContent: "center", background: "rgba(255,253,246,0.94)", border: `6px solid ${INK}`, borderRadius: 44,
        padding: "20px 30px", fontFamily: FONT, fontWeight: 800, fontSize: line.text.length > 90 ? 50 : line.text.length > 70 ? 56 : 64, lineHeight: 1.22, textAlign: "center", opacity: op,
      }}
    >
      {words.map((w, i) => (
        <span key={i} style={{ display: "inline-block", margin: "2px 6px", padding: "0 12px", borderRadius: 14, background: i === idx ? BLUE : "transparent", color: i === idx ? "#fff" : i < idx ? INK : "#a09cae" }}>
          {w.word}
        </span>
      ))}
    </div>
  );
};

export const Sfx: React.FC<{ file: string; frame: number; volume?: number }> = ({ file, frame, volume = 0.5 }) => (
  <Sequence from={frame}>
    <Audio src={staticFile(`drama/sfx/${file}.wav`)} volume={volume} />
  </Sequence>
);

export const EduKeran: React.FC = () => {
  const f = useCurrentFrame();
  const stage = (name: keyof typeof STAGES) => {
    const [a, b] = STAGES[name];
    return window_(f, a, b, 8);
  };
  const show = (name: keyof typeof STAGES) => stage(name) > 0.01;
  return (
    <AbsoluteFill style={{ backgroundColor: CREAM, fontFamily: FONT }}>
      <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: "absolute", inset: 0 }}>
        <rect x={0} y={0} width={1080} height={1920} fill={CREAM} />
        <g opacity={0.5}>
          {Array.from({ length: 12 }, (_, i) => (
            <circle key={i} cx={90 + i * 90} cy={190} r={4} fill="#d9cdb4" />
          ))}
        </g>
        <g transform="translate(540 120)">
          <rect x={-250} y={-34} width={500} height={68} rx={34} fill="#fffdf6" stroke={INK} strokeWidth={5} />
          <text textAnchor="middle" y={13} fontFamily={FONT} fontWeight={800} fontSize={34} fill={INK}>
            KENAPA BISA BEGINI? #1
          </text>
        </g>
        {show("hook") && (
          <g opacity={stage("hook")}>
            <HookStage f={f} />
          </g>
        )}
        {show("cut") && (
          <g opacity={stage("cut")}>
            <CutStage f={f} />
          </g>
        )}
        {show("valve") && (
          <g opacity={stage("valve")}>
            <ValveStage f={f} />
          </g>
        )}
        {show("wind") && (
          <g opacity={stage("wind")}>
            <WindStage f={f} />
          </g>
        )}
        {show("fit") && (
          <g opacity={stage("fit")}>
            <FitStage f={f} />
          </g>
        )}
        {show("end") && (
          <g opacity={stage("end")}>
            <EndStage f={f} />
          </g>
        )}
      </svg>

      <Caption f={f} />

      {f >= at("l10") - 2 && (
        <div style={{ position: "absolute", left: 80, right: 80, top: 1580, textAlign: "center", fontFamily: FONT, fontWeight: 800, fontSize: 34, color: "#6b6878", opacity: ramp(f, at("l10", 0.6), at("l10", 1.0)) }}>
          Link afiliasi · harga untukmu tidak berubah
        </div>
      )}

      {LINES.map((l) => (
        <Sequence key={l.id} from={TL.cues[l.id].at}>
          <Audio src={staticFile(VOICE[l.id].src)} />
        </Sequence>
      ))}
      <Audio src={staticFile("drama/music/corporate.mp3")} volume={(fr) => 0.07 * Math.min(ramp(fr, 0, 20), 1 - ramp(fr, TL.total - 30, TL.total))} />
      <Sfx file="pop" frame={at("l04", 1.65)} volume={0.35} />
      <Sfx file="thud" frame={at("l05", 1.0)} volume={0.35} />
      <Sfx file="whoosh" frame={STAGES.wind[0]} volume={0.25} />
      <Sfx file="click" frame={at("l08", 0.1)} volume={0.4} />
      <Sfx file="ding" frame={at("l09", 3.0)} volume={0.35} />
    </AbsoluteFill>
  );
};
