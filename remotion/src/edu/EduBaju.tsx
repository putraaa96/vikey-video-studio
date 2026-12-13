import React from "react";
import { AbsoluteFill, Audio, Sequence, staticFile, useCurrentFrame } from "remotion";
import { LINES } from "./baju-script";
import { bajuVoice } from "./baju-voice";
import { AMBER, BLUE, Badge, CREAM, EDU_FPS, FONT, GREEN, INK, METAL, METAL_D, RED, Sfx, Tag, WATER, pop, ramp, stroke, window_ } from "./EduKeran";

// ---------------------------------------------------------------------------
// Edukasi #3 "Baju putih kok jadi kuning terus?" — sudut panggung berganti per
// baris narasi; waktu diturunkan dari panjang suara (scripts/edu-voice.ts).
// ---------------------------------------------------------------------------

export const BAJU_FPS = EDU_FPS;
type LineId = (typeof LINES)[number]["id"];
const VOICE = Object.fromEntries(bajuVoice.map((v) => [v.id, v])) as Record<LineId, (typeof bajuVoice)[number]>;

function buildTimeline() {
  let t = 8;
  const cues = {} as Record<LineId, { at: number; end: number }>;
  for (const line of LINES) {
    cues[line.id] = { at: t, end: t + VOICE[line.id].frames };
    t += VOICE[line.id].frames + 12;
  }
  return { cues, total: t + 36 };
}
const TL = buildTimeline();
export const BAJU_FRAMES = TL.total;
const at = (id: LineId, sec = 0) => TL.cues[id].at + Math.round(sec * BAJU_FPS);

const ORDER = LINES.map((l) => l.id);
const stageWindow = (f: number, id: LineId) => {
  const i = ORDER.indexOf(id);
  const a = i === 0 ? 0 : TL.cues[id].at - 2;
  const b = i === ORDER.length - 1 ? TL.total + 4 : TL.cues[ORDER[i + 1]].at - 2;
  return window_(f, a, b, 8);
};

const YELLOW = "#e2b93b";

/** Kaos putih; `stain` 0..1 = seberapa kuning ketiak dan kerah, `dull` 0..1 = kusam. */
const Shirt: React.FC<{ x: number; y: number; s?: number; stain?: number; dull?: number }> = ({ x, y, s = 1, stain = 0, dull = 0 }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <path d="M-110 -250 L-250 -170 L-200 -60 L-140 -90 L-140 250 L140 250 L140 -90 L200 -60 L250 -170 L110 -250 Q0 -190 -110 -250 Z" fill="#ffffff" {...stroke} />
    <path d="M-110 -250 L-250 -170 L-200 -60 L-140 -90 L-140 250 L140 250 L140 -90 L200 -60 L250 -170 L110 -250 Q0 -190 -110 -250 Z" fill="#9a97a6" opacity={dull * 0.35} />
    <path d="M-92 -246 Q0 -172 92 -246" fill="none" stroke={INK} strokeWidth={4} />
    <ellipse cx={-146} cy={-72} rx={38 * (0.5 + 0.5 * stain)} ry={54 * (0.5 + 0.5 * stain)} fill={YELLOW} opacity={0.9 * stain} />
    <ellipse cx={146} cy={-72} rx={38 * (0.5 + 0.5 * stain)} ry={54 * (0.5 + 0.5 * stain)} fill={YELLOW} opacity={0.9 * stain} />
    <ellipse cx={0} cy={-208} rx={74} ry={18} fill={YELLOW} opacity={0.85 * stain} />
  </g>
);

const Bottle: React.FC<{ x: number; y: number; rot?: number; label: string; color?: string; s?: number }> = ({ x, y, rot = 0, label, color = BLUE, s = 1 }) => (
  <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>
    <rect x={-50} y={-70} width={100} height={150} rx={22} fill={color} {...stroke} />
    <rect x={-22} y={-104} width={44} height={36} rx={8} fill={METAL} {...stroke} />
    <rect x={-36} y={-30} width={72} height={60} rx={10} fill="#fffdf6" stroke={INK} strokeWidth={3} />
    <text y={10} textAnchor="middle" fontFamily={FONT} fontWeight={800} fontSize={20} fill={INK}>
      {label}
    </text>
  </g>
);

const Cup: React.FC<{ x: number; y: number; fill: number; mark?: boolean }> = ({ x, y, fill, mark }) => (
  <g transform={`translate(${x} ${y})`}>
    <path d="M-70 -90 L70 -90 L56 90 L-56 90 Z" fill="#fffdf6" fillOpacity={0.7} {...stroke} />
    <path d={`M${-70 + 14 * (1 - fill)} ${90 - 180 * fill} L${70 - 14 * (1 - fill)} ${90 - 180 * fill} L56 90 L-56 90 Z`} fill="#8fb4e8" stroke={INK} strokeWidth={3} />
    {mark && <line x1={-70} y1={-10} x2={70} y2={-10} stroke={GREEN} strokeWidth={6} strokeDasharray="10 8" />}
  </g>
);

const Sparkle: React.FC<{ x: number; y: number; f: number; k: number }> = ({ x, y, f, k }) => (
  <g transform={`translate(${x} ${y}) scale(${0.6 + 0.5 * Math.abs(Math.sin(f / 7 + k))})`} opacity={0.5 + 0.5 * Math.sin(f / 5 + k)}>
    <path d="M0 -26 L7 -7 L26 0 L7 7 L0 26 L-7 7 L-26 0 L-7 -7 Z" fill="#ffd23f" stroke={INK} strokeWidth={3} strokeLinejoin="round" />
  </g>
);

// ---- panggung ---------------------------------------------------------------
const Hook: React.FC<{ f: number }> = ({ f }) => (
  <g>
    <Shirt x={540} y={720} stain={Math.min(1, 0.6 + ramp(f, 4, 30) * 0.4)} />
    <g transform={`translate(540 ${280 + Math.sin(f / 6) * 6}) rotate(${Math.sin(f / 9) * 3})`} opacity={pop(f, 3)}>
      <text textAnchor="middle" fontFamily={FONT} fontWeight={800} fontSize={104} fill={RED} stroke={INK} strokeWidth={9} paintOrder="stroke" strokeLinejoin="round">
        KUNING
      </text>
      <text y={104} textAnchor="middle" fontFamily={FONT} fontWeight={800} fontSize={104} fill={RED} stroke={INK} strokeWidth={9} paintOrder="stroke" strokeLinejoin="round">
        TERUS?
      </text>
    </g>
  </g>
);

const Intro: React.FC<{ f: number }> = ({ f }) => {
  const chips = [
    { t: "1", s: "Keringat + deodoran", c: RED },
    { t: "2", s: "Sisa deterjen", c: AMBER },
    { t: "3", s: "Lembap & mineral", c: BLUE },
  ];
  return (
    <g>
      <Shirt x={540} y={800} s={0.8} stain={1} />
      <Tag x={540} y={290} text="3 PENYEBAB" color={INK} t={pop(f, at("l02", 1.6))} size={54} />
      {chips.map((c, i) => (
        <g key={c.t} transform={`translate(${190 + i * 350} 440)`} opacity={pop(f, at("l02", 2.0 + i * 0.5))}>
          <circle r={46} fill={c.c} stroke={INK} strokeWidth={5} />
          <text y={17} textAnchor="middle" fontFamily={FONT} fontWeight={800} fontSize={52} fill="#fff">
            {c.t}
          </text>
          <Tag x={0} y={96} text={c.s} color={c.c} t={1} size={26} />
        </g>
      ))}
    </g>
  );
};

const Sweat: React.FC<{ f: number }> = ({ f }) => {
  const patch = ramp(f, at("l03", 4.2), at("l03", 5.8));
  return (
    <g>
      <g opacity={pop(f, at("l03", 0.3))}>
        {[0, 1, 2].map((i) => {
          const p = ((f + i * 12) % 36) / 36;
          return <path key={i} d="M0 -15 C 9 0 11 9 0 13 C -11 9 -9 0 0 -15 Z" transform={`translate(${200 + i * 44} ${620 + p * 90}) scale(1.4)`} fill={WATER} stroke={INK} strokeWidth={3} opacity={1 - p * 0.6} />;
        })}
        <Tag x={250} y={790} text="keringat" t={1} size={34} />
      </g>
      <g opacity={pop(f, at("l03", 1.5))} transform="translate(520 700)">
        <rect x={-46} y={-100} width={92} height={200} rx={24} fill={METAL} {...stroke} />
        <rect x={-18} y={-132} width={36} height={36} rx={6} fill={METAL_D} {...stroke} />
        <text y={20} textAnchor="middle" fontFamily={FONT} fontWeight={800} fontSize={44} fill={INK}>
          Al
        </text>
        <Tag x={0} y={170} text="deodoran" t={1} size={34} />
      </g>
      <text x={400} y={715} textAnchor="middle" fontFamily={FONT} fontWeight={800} fontSize={90} fill={INK} opacity={pop(f, at("l03", 2.2))}>
        +
      </text>
      <text x={650} y={715} textAnchor="middle" fontFamily={FONT} fontWeight={800} fontSize={90} fill={INK} opacity={pop(f, at("l03", 3.4))}>
        =
      </text>
      <g opacity={patch}>
        <circle cx={840} cy={700} r={30 + 70 * patch} fill={YELLOW} stroke={INK} strokeWidth={5} />
        <Tag x={840} y={850} text="noda kuning" color={AMBER} t={patch} size={34} />
      </g>
      <Tag x={540} y={300} text="KERINGAT + DEODORAN" color={RED} t={pop(f, at("l03", 0.1))} size={46} />
    </g>
  );
};

const Residue: React.FC<{ f: number }> = ({ f }) => {
  const pourT = pop(f, at("l04", 1.0));
  const overflow = ramp(f, at("l04", 1.6), at("l04", 3.2));
  const dull = ramp(f, at("l04", 4.4), at("l04", 6.0));
  return (
    <g>
      <Bottle x={230} y={640} rot={-70 * pourT} label="SABUN" />
      <Cup x={400} y={850} fill={0.3 + 0.7 * overflow} />
      {overflow > 0.6 &&
        [0, 1, 2, 3].map((i) => (
          <circle key={i} cx={350 + i * 32} cy={745 - Math.abs(Math.sin(f / 8 + i)) * 14} r={16} fill="#ffffff" stroke={INK} strokeWidth={3} />
        ))}
      <Tag x={540} y={300} text="TERLALU BANYAK DETERJEN" color={RED} t={pop(f, at("l04", 1.4))} size={42} />
      <g opacity={dull}>
        <Shirt x={820} y={800} s={0.55} dull={1} />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <circle key={i} cx={760 + (i % 3) * 36} cy={760 + Math.floor(i / 3) * 40} r={6} fill="#ffffff" stroke="#c9ccd6" strokeWidth={2} />
        ))}
        <Tag x={820} y={1010} text="kusam" color={AMBER} t={dull} size={36} />
      </g>
    </g>
  );
};

const Damp: React.FC<{ f: number }> = ({ f }) => (
  <g>
    <g opacity={pop(f, at("l05", 0.2))}>
      <rect x={90} y={520} width={330} height={400} rx={14} fill="#e6dac3" {...stroke} />
      <line x1={110} y1={600} x2={400} y2={600} stroke={INK} strokeWidth={6} />
      <g transform="translate(255 690) scale(0.38)">
        <path d="M-110 -250 L-250 -170 L-200 -60 L-140 -90 L-140 250 L140 250 L140 -90 L200 -60 L250 -170 L110 -250 Q0 -190 -110 -250 Z" fill="#ffffff" {...stroke} />
      </g>
      {[0, 1, 2, 3].map((i) => (
        <circle key={i} cx={150 + i * 80} cy={800 + ((f / 6 + i * 3) % 6) * 12} r={8} fill={WATER} stroke={INK} strokeWidth={2.5} />
      ))}
      {[0, 1, 2].map((i) => (
        <circle key={i} cx={130 + i * 110} cy={890} r={14} fill="#6b8f5a" opacity={0.7} />
      ))}
      <Tag x={255} y={470} text="LEMBAP" color={RED} t={1} size={40} />
    </g>
    <g opacity={pop(f, at("l05", 2.2))}>
      <path d="M640 560 L780 560 L780 600 L700 600 L700 640 L660 640 L660 600 L640 600 Z" fill={METAL} {...stroke} />
      {[0, 1, 2].map((i) => {
        const p = ((f + i * 10) % 30) / 30;
        return <path key={i} d="M0 -15 C 9 0 11 9 0 13 C -11 9 -9 0 0 -15 Z" transform={`translate(${680} ${660 + p * 130}) scale(1.2)`} fill={WATER} stroke={INK} strokeWidth={3} opacity={1 - p * 0.6} />;
      })}
      {[0, 1, 2, 3, 4].map((i) => (
        <rect key={i} x={620 + i * 42} y={780 + ((i * 17 + f / 3) % 50)} width={16} height={16} transform={`rotate(45 ${628 + i * 42} ${788})`} fill="#aab1bd" stroke={INK} strokeWidth={2.5} />
      ))}
      <Tag x={720} y={470} text="AIR BERMINERAL" color={AMBER} t={1} size={38} />
    </g>
  </g>
);

const Soak: React.FC<{ f: number }> = ({ f }) => {
  const t0 = at("l06", 1.2);
  const clock = ramp(f, t0, at("l06", 3.4)) * 360;
  const stain = 1 - ramp(f, at("l06", 1.4), at("l06", 5.6));
  return (
    <g>
      <path d="M300 740 L780 740 L730 1000 L350 1000 Z" fill="#bfe3ff" {...stroke} />
      <Shirt x={540} y={700} s={0.34} stain={stain} />
      <path d="M300 740 L780 740 L730 1000 L350 1000 Z" fill="#bfe3ff" fillOpacity={0.55} stroke="none" />
      {[420, 540, 660].map((x, i) => (
        <path key={x} d={`M${x} 700 q -22 -30 0 -60 t 0 -60`} fill="none" stroke="#9aa3b2" strokeWidth={8} strokeLinecap="round" opacity={0.5 + 0.5 * Math.sin(f / 6 + i)} transform={`translate(0 ${-Math.sin(f / 7 + i) * 8})`} />
      ))}
      <g transform="translate(860 480)" opacity={pop(f, t0 - 6)}>
        <circle r={70} fill="#fffdf6" {...stroke} />
        <line x1={0} y1={0} x2={0} y2={-46} stroke={INK} strokeWidth={8} strokeLinecap="round" transform={`rotate(${clock})`} />
        <circle r={7} fill={INK} />
      </g>
      <Tag x={860} y={610} text="30 menit" color={BLUE} t={pop(f, t0)} size={34} />
      <Tag x={540} y={300} text="RENDAM AIR HANGAT" color={RED} t={pop(f, at("l06", 0.3))} size={46} />
      <Tag x={540} y={390} text="+ deterjen, gosok yang kuning" t={pop(f, at("l06", 4.0))} size={34} />
    </g>
  );
};

const Measure: React.FC<{ f: number }> = ({ f }) => (
  <g>
    <g opacity={pop(f, at("l07", 0.2))}>
      <Cup x={290} y={760} fill={0.5} mark />
      <Badge x={290} y={930} ok t={pop(f, at("l07", 0.9))} />
      <Tag x={290} y={540} text="Takaran pas" color={GREEN} t={1} size={38} />
    </g>
    <g opacity={pop(f, at("l07", 1.4))}>
      <path d="M640 560 L780 560 L780 600 L700 600 L700 640 L660 640 L660 600 L640 600 Z" fill={METAL} {...stroke} />
      {[0, 1, 2, 3].map((i) => {
        const p = ((f + i * 7) % 28) / 28;
        return <path key={i} d="M0 -15 C 9 0 11 9 0 13 C -11 9 -9 0 0 -15 Z" transform={`translate(${665 + i * 16} ${650 + p * 150}) scale(1.1)`} fill={WATER} stroke={INK} strokeWidth={3} opacity={1 - p * 0.5} />;
      })}
      <Badge x={730} y={930} ok t={pop(f, at("l07", 2.2))} />
      <Tag x={720} y={470} text="Bilas sampai bersih" color={GREEN} t={1} size={38} />
    </g>
  </g>
);

const Bleach: React.FC<{ f: number }> = ({ f }) => {
  const bad = pop(f, at("l08", 3.6));
  return (
    <g>
      <g opacity={pop(f, at("l08", 0.4))}>
        <Bottle x={290} y={780} label="PUTIH" color="#8fb4e8" s={1.4} />
        <Badge x={290} y={990} ok t={pop(f, at("l08", 1.6))} />
        <Tag x={290} y={540} text="Khusus kain putih" color={GREEN} t={1} size={34} />
      </g>
      <g opacity={bad}>
        <Bottle x={690} y={780} label="A" color="#e8a8a8" s={1.1} />
        <Bottle x={850} y={780} label="B" color="#a8e8b4" s={1.1} />
        <text x={770} y={800} textAnchor="middle" fontFamily={FONT} fontWeight={800} fontSize={70} fill={INK}>
          +
        </text>
        <Badge x={770} y={950} ok={false} t={bad} />
        <Tag x={770} y={540} text="Jangan dicampur" color={RED} t={bad} size={36} />
      </g>
    </g>
  );
};

const End: React.FC<{ f: number }> = ({ f }) => {
  const bob = Math.sin(f / 6) * 10;
  return (
    <g>
      <Shirt x={540} y={700} s={0.8 + 0.1 * pop(f, at("l09"))} />
      {[[300, 520], [790, 560], [330, 860], [770, 880]].map(([x, y], i) => (
        <Sparkle key={i} x={x} y={y} f={f} k={i * 1.7} />
      ))}
      <g transform={`translate(540 ${1020 + bob})`} opacity={pop(f, at("l09", 1.2))}>
        <path d="M-50 -40 L50 -40 L50 -2 L86 -2 L0 64 L-86 -2 L-50 -2 Z" fill={BLUE} stroke={INK} strokeWidth={6} strokeLinejoin="round" />
      </g>
      <Tag x={540} y={330} text="Link ada di komentar" color={BLUE} t={pop(f, at("l09", 0.3))} size={50} />
    </g>
  );
};

const STAGE_VIEW: Record<LineId, React.FC<{ f: number }>> = { l01: Hook, l02: Intro, l03: Sweat, l04: Residue, l05: Damp, l06: Soak, l07: Measure, l08: Bleach, l09: End };

// ---- teks per kata ------------------------------------------------------------
const Caption: React.FC<{ f: number }> = ({ f }) => {
  const line = LINES.find((l) => f >= TL.cues[l.id].at - 2 && f < TL.cues[l.id].end + 8);
  if (!line) return null;
  const c = TL.cues[line.id];
  const words = VOICE[line.id].words;
  const local = (f - c.at) / BAJU_FPS;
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
        padding: "20px 30px", fontFamily: FONT, fontWeight: 800, fontSize: line.text.length > 100 ? 48 : line.text.length > 70 ? 54 : 64, lineHeight: 1.22, textAlign: "center", opacity: op,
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

export const EduBaju: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ backgroundColor: CREAM, fontFamily: FONT }}>
      <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: "absolute", inset: 0 }}>
        <rect x={0} y={0} width={1080} height={1920} fill={CREAM} />
        <g transform="translate(540 120)">
          <rect x={-250} y={-34} width={500} height={68} rx={34} fill="#fffdf6" stroke={INK} strokeWidth={5} />
          <text textAnchor="middle" y={13} fontFamily={FONT} fontWeight={800} fontSize={34} fill={INK}>
            KENAPA BISA BEGINI? #3
          </text>
        </g>
        {ORDER.map((id) => {
          const o = stageWindow(f, id);
          if (o <= 0.01) return null;
          const View = STAGE_VIEW[id];
          return (
            <g key={id} opacity={o}>
              <View f={f} />
            </g>
          );
        })}
      </svg>

      <Caption f={f} />

      {f >= at("l09") - 2 && (
        <div style={{ position: "absolute", left: 80, right: 80, top: 1580, textAlign: "center", fontFamily: FONT, fontWeight: 800, fontSize: 34, color: "#6b6878", opacity: ramp(f, at("l09", 0.6), at("l09", 1.0)) }}>
          Link afiliasi · harga untukmu tidak berubah
        </div>
      )}

      {LINES.map((l) => (
        <Sequence key={l.id} from={TL.cues[l.id].at}>
          <Audio src={staticFile(VOICE[l.id].src)} />
        </Sequence>
      ))}
      <Audio src={staticFile("drama/music/corporate.mp3")} volume={(fr) => 0.07 * Math.min(ramp(fr, 0, 20), 1 - ramp(fr, TL.total - 30, TL.total))} />
      <Sfx file="pop" frame={at("l03", 4.2)} volume={0.35} />
      <Sfx file="thud" frame={at("l04", 1.6)} volume={0.3} />
      <Sfx file="ding" frame={at("l07", 0.9)} volume={0.35} />
      <Sfx file="ding" frame={at("l08", 1.6)} volume={0.35} />
      <Sfx file="click" frame={at("l08", 3.6)} volume={0.35} />
    </AbsoluteFill>
  );
};
