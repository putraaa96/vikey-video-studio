import React from "react";
import { AbsoluteFill, Audio, Easing, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { SiBiru } from "./SiBiru";
import { MasPengiklan, type PengiklanMood } from "./MasPengiklan";
import { LINES } from "./si-biru-script";
import { siBiruVoice } from "./si-biru-voice";

// ---------------------------------------------------------------------------
// Drama Marketing #1 "CS-nya juga aku" — 8 adegan dari
// docs/drama-marketing/si-biru-storyboard.md. Semua waktu diturunkan dari
// panjang suara tiap baris, jadi mengganti suara (Piper → ElevenLabs) cukup
// dengan menjalankan ulang scripts/drama-voice.ts.
// ---------------------------------------------------------------------------

export const DRAMA_FPS = 60;
const INK = "#1d1b24";
const BLUE = "#2f6fe0";

type LineId = (typeof LINES)[number]["id"];
const VOICE = Object.fromEntries(siBiruVoice.map((v) => [v.id, v])) as Record<LineId, (typeof siBiruVoice)[number]>;
const WHO = Object.fromEntries(LINES.map((l) => [l.id, l.who])) as Record<LineId, "biru" | "pengiklan">;

// ---- linimasa --------------------------------------------------------------
function buildTimeline() {
  let t = 0;
  const cues: { id: LineId; at: number; end: number }[] = [];
  const say = (id: LineId, gap: number) => {
    t += gap;
    const at = t;
    t += VOICE[id].frames;
    cues.push({ id, at, end: t });
    return at;
  };
  const scene = (gap: number) => (t += gap);

  const s1 = 0;
  say("l01", 12);
  const s2 = scene(16);
  say("l02", 20);
  say("l03", 10);
  const s3 = scene(16);
  say("l04", 20);
  say("l05", 10);
  const s4 = scene(16);
  say("l06", 28);
  say("l07", 8);
  const s5 = scene(14);
  const alarm = s5 + 30;
  say("l08", 72);
  const s6 = scene(12);
  say("l09", 8);
  const s7 = scene(10);
  say("l10", 26);
  const s8 = scene(22);
  say("l11", 20);
  const trombone = t + 8;
  const total = trombone + 130;
  return { s1, s2, s3, s4, s5, s6, s7, s8, alarm, trombone, total, cues };
}

export const TL = buildTimeline();
export const DRAMA_FRAMES = TL.total;

const cue = (id: LineId) => TL.cues.find((c) => c.id === id)!;
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const bump = (f: number, a: number, b: number) => interpolate(f, [a, (a + b) / 2, b], [0, 1, 0], clamp);

/** Kekerasan suara karakter `who` pada frame f (0 bila diam), dihaluskan 3 frame. */
function talk(who: "biru" | "pengiklan", f: number): number {
  const at = (i: number) => {
    const c = TL.cues.find((q) => WHO[q.id] === who && i >= q.at && i < q.end);
    return c ? VOICE[c.id].envelope[i - c.at] ?? 0 : 0;
  };
  return Math.min(1, ((at(f - 1) + 2 * at(f) + at(f + 1)) / 4) * 1.15);
}

function blinkAt(f: number, period: number, offset: number) {
  const p = (f + offset) % period;
  return p < 8 ? bump(p, 0, 8) : 0;
}

function damped(frame: number, drive: (i: number) => number, k: number, c: number, gain: number): number {
  let theta = 0;
  let vel = 0;
  for (let i = Math.max(0, frame - 240); i <= frame; i++) {
    vel += -k * theta - c * vel + drive(i) * gain;
    theta += vel;
  }
  return theta;
}

// ---- gerak badan Si Biru ---------------------------------------------------
const HOPS = [TL.s4 + 6, TL.s7 + 2];
function biruBody(f: number) {
  let y = 0, squash = 0, stretch = 0;
  for (const h of HOPS) {
    const t = (f - h) / 20;
    if (t > 0 && t < 1) {
      y += -4 * 80 * t * (1 - t);
      stretch += Math.abs(1 - 2 * t) * 0.08;
    }
    squash += bump(f, h - 8, h + 1) * 0.08 + bump(f, h + 19, h + 29) * 0.1;
  }
  const breathe = Math.sin((f / DRAMA_FPS) * Math.PI * 2 * 0.7) * 0.012;
  const speak = talk("biru", f) * 0.03;
  return { y, sx: 1 + squash * 0.8 - stretch * 0.5 - breathe * 0.5, sy: 1 - squash + stretch + breathe + speak };
}
const biruTop = (f: number) => {
  const b = biruBody(Math.max(0, f));
  return b.y + (332 - 740) * b.sy;
};

// ---- properti --------------------------------------------------------------
const Money: React.FC<{ x: number; y: number; amount: number }> = ({ x, y, amount }) => {
  const layers = Math.round(amount * 8);
  return (
    <g>
      {Array.from({ length: layers }, (_, i) => (
        <g key={i} transform={`translate(${x + (i % 2 ? 4 : -3)} ${y - i * 14})`}>
          <rect x={-60} y={-14} width={120} height={16} rx={2} fill={i % 2 ? "#7fcf83" : "#6fbf73"} stroke={INK} strokeWidth={3} />
          <circle cx={0} cy={-6} r={4} fill="none" stroke="#3f8f43" strokeWidth={2} />
        </g>
      ))}
    </g>
  );
};

const Book: React.FC<{ x: number; y: number; flip: number; fresh?: boolean }> = ({ x, y, flip, fresh }) => (
  <g transform={`translate(${x} ${y}) rotate(${flip * 180})`}>
    <path d="M-110 -10 Q-55 -34 0 -14 Q55 -34 110 -10 L110 50 Q55 26 0 46 Q-55 26 -110 50 Z" fill={fresh ? "#fff8e4" : "#fbfaf4"} stroke={INK} strokeWidth={5} strokeLinejoin="round" />
    <line x1={0} y1={-14} x2={0} y2={46} stroke={INK} strokeWidth={4} />
    <g stroke="#9a8f7a" strokeWidth={4} strokeLinecap="round">
      <line x1={-90} y1={4} x2={-20} y2={-6} />
      <line x1={-90} y1={20} x2={-24} y2={10} />
      <line x1={20} y1={-6} x2={90} y2={4} />
      <line x1={22} y1={10} x2={88} y2={20} />
    </g>
    <text x={-55} y={-30} fontFamily="Georgia, serif" fontSize={26} fill={INK} textAnchor="middle" opacity={fresh ? 1 : 0}>
      Bab 1
    </text>
  </g>
);

const DayCard: React.FC<{ label: string; t: number }> = ({ label, t }) => (
  <g transform={`translate(860 300) rotate(-4) scale(${Math.max(0.001, t)} 1)`}>
    <rect x={-150} y={-70} width={300} height={140} rx={14} fill="#fbfaf4" stroke={INK} strokeWidth={6} />
    <rect x={-150} y={-70} width={300} height={36} rx={14} fill="#e5484d" stroke={INK} strokeWidth={6} />
    <text x={0} y={40} fontFamily="Georgia, serif" fontSize={64} fill={INK} textAnchor="middle">
      {label}
    </text>
  </g>
);

const Studio: React.FC<{ tint?: string }> = ({ tint }) => (
  <g>
    <rect width={1080} height={1920} fill={tint ?? "#efe6d2"} />
    <g stroke="#d8cbb0" strokeWidth={4}>
      {[90, 270, 450, 630, 810, 990].map((x) => (
        <line key={x} x1={x} y1={560} x2={x} y2={1230} />
      ))}
    </g>
    <rect x={0} y={540} width={1080} height={22} fill="#e2d6bb" stroke={INK} strokeWidth={3} />
    <rect x={0} y={0} width={1080} height={120} fill="#e2d6bb" />
    <line x1={0} y1={120} x2={1080} y2={120} stroke={INK} strokeWidth={3} />
    <polygon points="430,300 120,1500 900,1500 650,300" fill="#fff8e4" opacity={0.5} />
    <line x1={540} y1={120} x2={540} y2={200} stroke={INK} strokeWidth={5} />
    <path d="M470 200 L610 200 L626 280 L454 280 Z" fill="#2b2f4a" stroke={INK} strokeWidth={5} strokeLinejoin="round" />
    <rect x={462} y={274} width={156} height={20} rx={5} fill="#fff3c4" stroke={INK} strokeWidth={5} />
    <rect x={0} y={1230} width={1080} height={690} fill="#e8dbbd" />
    <line x1={0} y1={1230} x2={1080} y2={1230} stroke={INK} strokeWidth={4} />
    <g stroke="#c9b48c" strokeWidth={3}>
      {[-300, -60, 180, 420, 660, 900, 1140, 1380].map((x, i) => (
        <line key={i} x1={540 + (x - 540) * 0.45} y1={1230} x2={x} y2={1920} />
      ))}
      <line x1={0} y1={1390} x2={1080} y2={1390} />
      <line x1={0} y1={1620} x2={1080} y2={1620} />
    </g>
    {/* properti studio: peti dan kabel */}
    <rect x={40} y={1130} width={150} height={110} rx={6} fill="#d6b98a" stroke={INK} strokeWidth={5} />
    <ellipse cx={115} cy={1185} rx={38} ry={8} fill="#a98a5c" />
    <path d="M0 1700 C200 1660 300 1760 520 1730 S900 1680 1080 1760" fill="none" stroke="#2b2f4a" strokeWidth={10} strokeLinecap="round" />
  </g>
);

const Desk: React.FC = () => (
  <g>
    <rect x={560} y={1300} width={500} height={44} rx={6} fill="#b08a5a" stroke={INK} strokeWidth={6} />
    <rect x={580} y={1344} width={460} height={150} fill="#9c7748" stroke={INK} strokeWidth={6} />
    <rect x={580} y={1344} width={460} height={150} fill="url(#hatch)" />
    <line x1={810} y1={1360} x2={810} y2={1480} stroke={INK} strokeWidth={4} />
    <circle cx={790} cy={1420} r={6} fill={INK} />
    <circle cx={830} cy={1420} r={6} fill={INK} />
  </g>
);

const Confetti: React.FC<{ f: number; from: number }> = ({ f, from }) => {
  const t = (f - from) / DRAMA_FPS;
  if (t < 0 || t > 2.2) return null;
  const colors = ["#e5484d", "#2f6fe0", "#e2a53b", "#2fa14a", "#f28a9a"];
  return (
    <g>
      {Array.from({ length: 34 }, (_, i) => {
        const a = (i * 137.5 * Math.PI) / 180;
        const v = 500 + (i % 7) * 90;
        const x = 770 + Math.cos(a) * v * t * 0.8;
        const y = 760 - Math.abs(Math.sin(a)) * v * t + 900 * t * t;
        return (
          <rect key={i} x={x} y={y} width={16} height={9} fill={colors[i % 5]} transform={`rotate(${i * 40 + t * 500} ${x + 8} ${y + 4})`} opacity={Math.min(1, (2.2 - t) * 2)} />
        );
      })}
    </g>
  );
};

// ---- adegan ----------------------------------------------------------------
function sceneAt(f: number) {
  const order = ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8"] as const;
  let s: (typeof order)[number] = "s1";
  for (const k of order) if (f >= TL[k]) s = k;
  return s;
}

const MOOD: Record<string, PengiklanMood> = { s1: "senang", s2: "bingung", s3: "bingung", s4: "senang", s5: "kaget", s6: "marah", s7: "marah", s8: "bingung" };

export const DramaSiBiru: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const scene = sceneAt(frame);
  const inCs = scene === "s7";

  // Kamera: [frame, skala, fokus x, fokus y]
  const keys: [number, number, number, number][] = [
    [0, 1.0, 540, 1100],
    [TL.s2 - 1, 1.05, 600, 1100],
    [TL.s2, 1.0, 540, 1100],
    [TL.s3 - 1, 1.04, 520, 1100],
    [TL.s3, 1.02, 560, 1100],
    [TL.s4 - 1, 1.06, 560, 1100],
    [TL.s4, 1.0, 540, 1100],
    [TL.s5, 1.04, 540, 1100],
    [TL.s5 + 70, 1.08, 600, 1080],
    [TL.s6, 1.12, 560, 1090],
    // fokus x ≥ 540/skala supaya pinggir set tidak terlihat
    [TL.s6 + 24, 1.45, 380, 1060],
    [TL.s7 - 1, 1.5, 380, 1060],
    [TL.s7, 1.0, 540, 1100],
    [TL.s8 - 1, 1.1, 540, 1060],
    [TL.s8, 1.0, 540, 1100],
    [TL.total, 1.06, 560, 1100],
  ];
  const kf = keys.map((k) => k[0]);
  const ease = { ...clamp, easing: Easing.inOut(Easing.cubic) };
  const cam = interpolate(frame, kf, keys.map((k) => k[1]), ease);
  const camX = interpolate(frame, kf, keys.map((k) => k[2]), ease);
  const camY = interpolate(frame, kf, keys.map((k) => k[3]), ease);
  const alarmOn = frame >= TL.alarm && frame < TL.s7;
  const shake = alarmOn ? Math.sin(frame * 1.7) * 6 * Math.max(0, 1 - (frame - TL.alarm) / 90) : 0;

  // Uang di meja dan di dompet
  const money = interpolate(frame, [0, 4, 22, TL.s2, TL.s2 + 30, TL.s3, TL.s3 + 30, TL.s4, TL.s4 + 20], [0, 0, 1, 1, 0.7, 0.7, 0.25, 0.25, 0.12], clamp);
  const wallet = interpolate(frame, [0, 22], [1, 0.15], clamp);

  // Si Biru
  const body = biruBody(frame);
  const accel = (i: number) => biruTop(i) - 2 * biruTop(i - 1) + biruTop(i - 2);
  const antenna = Math.max(-35, Math.min(35, damped(frame, accel, 0.05, 0.11, 0.35))) + Math.sin(frame * 0.07) * 3;
  const armLag = Math.max(-25, Math.min(25, damped(frame, accel, 0.08, 0.16, 0.25)));
  const biruTalk = talk("biru", frame);
  const reading = scene === "s2" || scene === "s3" || scene === "s8";
  const togaT = spring({ frame: frame - (TL.s4 + 4), fps, config: { damping: 9, stiffness: 160, mass: 0.6 } });
  const toga = scene === "s4" || scene === "s5" || scene === "s6" ? { y: Math.min(0, (1 - togaT) * -700), tassel: Math.sin(frame * 0.12) * 8 - armLag } : null;
  const wave = scene === "s7" ? Math.sin(((frame - TL.s7) / fps) * Math.PI * 2 * 2.2) * 18 * bump(frame, cue("l10").at - 6, cue("l10").at + 80) : 0;
  const cheer = scene === "s4" ? -40 * bump(frame, TL.s4, TL.s4 + 60) : 0;

  // Mas Pengiklan
  const pTalk = talk("pengiklan", frame);
  const mood = MOOD[scene];
  const push = interpolate(frame, [0, 6, 20, 34], [0, 1, 1, 0], clamp);
  const angryShake = scene === "s6" ? Math.sin(frame * 0.9) * 10 * (0.4 + pTalk) : 0;
  const handR: [number, number] =
    scene === "s1"
      ? [interpolate(push, [0, 1], [1000, 1180]), interpolate(push, [0, 1], [560, 540])]
      : scene === "s6" || scene === "s7"
        ? [1040 + angryShake, 360 + angryShake * 0.5]
        : scene === "s5"
          ? [1000, 470]
          : [1000, 560];
  const pengiklanTilt = scene === "s8" ? -8 : mood === "bingung" ? 6 : Math.sin(frame * 0.05) * 2 + pTalk * 4;
  const pengiklanHop = scene === "s4" && frame >= cue("l07").at - 10 ? -30 * bump(frame, cue("l07").at - 10, cue("l07").at + 14) : 0;

  const flash = alarmOn ? (Math.sin(((frame - TL.alarm) / fps) * Math.PI * 2 * 2.3) + 1) / 2 : 0;
  const bannerT = spring({ frame: frame - (TL.alarm + 4), fps, config: { damping: 8, stiffness: 120, mass: 1 } });
  const bannerSwing = alarmOn ? Math.sin((frame - TL.alarm) * 0.12) * 7 * Math.exp(-(frame - TL.alarm) / 70) : 0;
  const csBannerT = spring({ frame: frame - (TL.s7 + 8), fps, config: { damping: 9, stiffness: 120, mass: 1 } });

  const dayCard =
    scene === "s2" ? { label: "Hari 1", at: TL.s2 } : scene === "s3" ? { label: "Hari 3", at: TL.s3 } : scene === "s4" ? { label: "Hari 7", at: TL.s4 } : null;

  const biruX = inCs ? 540 : 790;
  const biruScale = inCs ? 1.35 : 1.0;
  // Di studio Si Biru berdiri di belakang meja, jadi lebih jauh (lebih tinggi di layar) dan mulutnya tetap terlihat.
  const biruFeet = inCs ? 1485 : 1430;
  const bookFlip = scene === "s3" ? spring({ frame: frame - (TL.s3 + 6), fps, config: { damping: 12 } }) : 0;

  return (
    <AbsoluteFill style={{ backgroundColor: "#efe6d2", overflow: "hidden" }}>
      <AbsoluteFill
        style={{
          transform: `translate(${540 - camX + shake}px, ${1100 - camY}px) scale(${cam})`,
          transformOrigin: `${camX}px ${camY}px`,
        }}
      >
        <svg viewBox="0 0 1080 1920" width={1080} height={1920}>
          <defs>
            <pattern id="hatch" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(40)">
              <line x1="0" y1="0" x2="0" y2="9" stroke={INK} strokeWidth="1.4" opacity="0.3" />
            </pattern>
            <pattern id="grain" width="7" height="7" patternUnits="userSpaceOnUse">
              <circle cx="1.5" cy="2" r="0.9" fill="#7a6a4c" opacity="0.18" />
              <circle cx="5" cy="5.5" r="0.7" fill="#7a6a4c" opacity="0.14" />
            </pattern>
          </defs>

          <Studio tint={inCs ? "#e6eefc" : undefined} />

          {/* toga tergantung di paku (tag) */}
          {scene === "s8" && (
            <g>
              <circle cx={700} cy={720} r={7} fill={INK} />
              <g transform={`rotate(${Math.sin(frame * 0.05) * 4} 700 720)`}>
                <line x1={700} y1={720} x2={700} y2={760} stroke={INK} strokeWidth={3} />
                <path d="M610 770 L700 748 L790 770 L700 792 Z" fill={INK} />
                <path d="M700 770 L760 778 L762 820" fill="none" stroke="#e2a53b" strokeWidth={4} />
              </g>
            </g>
          )}

          {/* spanduk CS */}
          {inCs && (
            <g transform={`translate(0 ${(1 - csBannerT) * -560}) rotate(${Math.sin((frame - TL.s7) * 0.1) * 5 * Math.exp(-(frame - TL.s7) / 80)} 540 330)`}>
              <line x1={340} y1={120} x2={330} y2={392} stroke={INK} strokeWidth={4} />
              <line x1={740} y1={120} x2={750} y2={392} stroke={INK} strokeWidth={4} />
              <rect x={250} y={380} width={580} height={120} rx={10} fill={BLUE} stroke={INK} strokeWidth={6} />
              <text x={540} y={458} fontFamily="Georgia, serif" fontSize={52} fill="#fff" textAnchor="middle">
                Layanan Pelanggan
              </text>
            </g>
          )}

          {dayCard && <DayCard label={dayCard.label} t={spring({ frame: frame - dayCard.at, fps, config: { damping: 10, stiffness: 140 } })} />}

          {/* bayangan */}
          {!inCs && <ellipse cx={270} cy={1492} rx={170} ry={26} fill="#d8c9a8" />}
          <ellipse cx={biruX} cy={biruFeet + 7} rx={240 * biruScale * (1 + body.y / 400)} ry={30 * biruScale} fill="#d8c9a8" />

          {/* Mas Pengiklan */}
          {!inCs && (
            <g transform={`translate(270 ${1485 + pengiklanHop}) scale(1.05) translate(-880 -740)`}>
              <MasPengiklan
                mood={mood}
                squashY={1 + pTalk * 0.03 + Math.sin(frame * 0.08) * 0.01}
                headTilt={pengiklanTilt}
                blink={scene === "s8" ? 0.7 : blinkAt(frame, 170, 40)}
                mouthOpen={pTalk}
                handR={handR}
                handL={scene === "s8" ? [790, 640] : [776, 600]}
                walletCash={wallet}
                phone={scene !== "s1"}
              />
            </g>
          )}

          {/* Si Biru */}
          <g transform={`translate(${biruX} ${biruFeet + body.y * biruScale}) scale(${biruScale}) translate(-380 -740)`}>
            <SiBiru
              squashX={body.sx}
              squashY={body.sy}
              antenna={antenna}
              armLeft={armLag + cheer}
              armRight={-armLag + wave + cheer}
              blink={blinkAt(frame, 150, 0)}
              mouthOpen={biruTalk}
              lookY={reading ? 16 : 0}
              lookX={scene === "s5" ? -10 : 0}
              headset={inCs ? { y: 0 } : null}
              toga={toga}
            />
          </g>

          {/* meja + uang + buku (di depan Si Biru) */}
          {!inCs && (
            <g>
              <Desk />
              <Money x={650} y={1300} amount={money} />
              {reading && <Book x={935} y={1292} flip={bookFlip} fresh={scene === "s8"} />}
            </g>
          )}

          <Confetti f={frame} from={TL.s4 + 6} />

          {/* alarm: lampu merah + spanduk dinonaktifkan */}
          {alarmOn && (
            <g>
              <rect width={1080} height={1920} fill="#e5484d" opacity={0.08 + flash * 0.22} />
              <g transform={`translate(0 ${(1 - bannerT) * -620}) rotate(${bannerSwing} 540 330)`}>
                <line x1={330} y1={120} x2={320} y2={600} stroke={INK} strokeWidth={4} />
                <line x1={750} y1={120} x2={760} y2={600} stroke={INK} strokeWidth={4} />
                <rect x={200} y={590} width={680} height={140} rx={12} fill="#e5484d" stroke={INK} strokeWidth={7} />
                <rect x={200} y={590} width={680} height={140} rx={12} fill="url(#hatch)" opacity={0.5} />
                <text x={540} y={682} fontFamily="Georgia, serif" fontSize={64} fill="#fff" textAnchor="middle">
                  Dinonaktifkan
                </text>
              </g>
              <circle cx={540} cy={240} r={40} fill="#e5484d" stroke={INK} strokeWidth={6} opacity={0.6 + flash * 0.4} />
            </g>
          )}

          <rect width={1080} height={1920} fill="url(#grain)" />
        </svg>
      </AbsoluteFill>

      <Overlay frame={frame} />

      {/* ---- audio ---- */}
      <Sequence durationInFrames={TL.s5 + 6}>
        <Audio src={staticFile("drama/music/corporate.mp3")} volume={(f) => interpolate(f, [0, 20, TL.s5, TL.s5 + 6], [0, 0.12, 0.12, 0], clamp)} />
      </Sequence>
      <Sequence from={TL.s7} durationInFrames={TL.trombone - TL.s7}>
        <Audio
          src={staticFile("drama/music/corporate.mp3")}
          startFrom={TL.s7}
          volume={(f) => interpolate(f, [0, 10, TL.trombone - TL.s7 - 20, TL.trombone - TL.s7], [0, 0.1, 0.1, 0], clamp)}
        />
      </Sequence>
      {TL.cues.map((c) => (
        <Sequence key={c.id} from={c.at} durationInFrames={VOICE[c.id].frames + 6}>
          <Audio src={staticFile(VOICE[c.id].src)} />
        </Sequence>
      ))}
      <Sfx name="kaching" at={6} volume={0.45} />
      <Sfx name="whoosh" at={TL.s2} volume={0.35} />
      <Sfx name="whoosh" at={TL.s3} volume={0.35} />
      <Sfx name="whoosh" at={TL.s4} volume={0.35} />
      <Sfx name="pop" at={TL.s4 + 6} volume={0.6} />
      <Sfx name="ding" at={TL.s4 + 8} volume={0.4} />
      <Sfx name="alarm" at={TL.alarm} volume={0.35} />
      <Sfx name="alarm" at={TL.alarm + 66} volume={0.25} />
      <Sfx name="thud" at={cue("l09").at} volume={0.6} />
      <Sfx name="whoosh" at={TL.s7 - 4} volume={0.4} />
      <Sfx name="ding" at={TL.s7 + 12} volume={0.45} />
      <Sfx name="whoosh" at={TL.s8 - 4} volume={0.3} />
      <Sfx name="trombone" at={TL.trombone} volume={0.5} />
    </AbsoluteFill>
  );
};

const Sfx: React.FC<{ name: string; at: number; volume: number }> = ({ name, at, volume }) => (
  <Sequence from={Math.max(0, at)} durationInFrames={150}>
    <Audio src={staticFile(`drama/sfx/${name}.wav`)} volume={volume} />
  </Sequence>
);

// ---- teks layar (tidak ikut kamera) ------------------------------------------
const Overlay: React.FC<{ frame: number }> = ({ frame }) => {
  const active = TL.cues.find((c) => frame >= c.at - 4 && frame < c.end + 14);
  const pov = interpolate(frame, [0, 8, 150, 166], [0, 1, 1, 0], clamp);
  return (
    <>
      {pov > 0 && (
        <div
          style={{
            position: "absolute",
            top: 150,
            left: 0,
            right: 0,
            textAlign: "center",
            opacity: pov,
            transform: `translateY(${(1 - pov) * -20}px)`,
          }}
        >
          <span style={{ background: INK, color: "#f4efe2", fontFamily: "Georgia, serif", fontSize: 48, padding: "14px 30px", borderRadius: 16 }}>
            POV: iklan pertamamu
          </span>
        </div>
      )}
      {active && <SpeechBox frame={frame} c={active} />}
    </>
  );
};

const SpeechBox: React.FC<{ frame: number; c: { id: LineId; at: number } }> = ({ frame, c }) => {
  const who = WHO[c.id];
  const words = VOICE[c.id].words;
  const pop = interpolate(frame, [c.at - 4, c.at + 6], [0.85, 1], { ...clamp, easing: Easing.out(Easing.back(2)) });
  return (
    <div style={{ position: "absolute", left: 80, right: 80, bottom: 150, transform: `scale(${pop})` }}>
      <div
        style={{
          display: "inline-block",
          background: who === "biru" ? BLUE : "#e2a53b",
          color: who === "biru" ? "#fff" : INK,
          border: `5px solid ${INK}`,
          borderBottom: "none",
          borderRadius: "16px 16px 0 0",
          padding: "6px 22px",
          fontFamily: "Georgia, serif",
          fontSize: 34,
          float: who === "biru" ? "right" : "left",
          marginRight: who === "biru" ? 30 : 0,
          marginLeft: who === "biru" ? 0 : 30,
        }}
      >
        {who === "biru" ? "Si Biru" : "Mas Pengiklan"}
      </div>
      <div
        style={{
          clear: "both",
          padding: "24px 32px",
          background: "#fbfaf4",
          border: `5px solid ${INK}`,
          borderRadius: 22,
          fontFamily: "Georgia, serif",
          fontSize: 54,
          lineHeight: 1.25,
          color: INK,
          textAlign: "center",
        }}
      >
        {words.map((w, i) => (
          <span key={i} style={{ opacity: frame >= c.at + Math.round(w.start * DRAMA_FPS) ? 1 : 0.15 }}>
            {w.word}{" "}
          </span>
        ))}
      </div>
    </div>
  );
};
