import React from "react";
import { AbsoluteFill, Audio, Sequence, staticFile, useCurrentFrame } from "remotion";
import { LINES } from "./charger-script";
import { chargerVoice } from "./charger-voice";
import { AMBER, BLUE, Badge, CREAM, EDU_FPS, FONT, GREEN, INK, METAL, METAL_D, RED, Ring, Sfx, Tag, WATER, ease, pop, ramp, stroke, window_ } from "./EduKeran";

// ---------------------------------------------------------------------------
// Edukasi #2 "Charger baru, kok cepat putus lagi?" — sudut panggung berganti
// per baris narasi; waktu diturunkan dari panjang suara (scripts/edu-voice.ts).
// ---------------------------------------------------------------------------

export const CHARGER_FPS = EDU_FPS;
type LineId = (typeof LINES)[number]["id"];
const VOICE = Object.fromEntries(chargerVoice.map((v) => [v.id, v])) as Record<LineId, (typeof chargerVoice)[number]>;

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
export const CHARGER_FRAMES = TL.total;
const at = (id: LineId, sec = 0) => TL.cues[id].at + Math.round(sec * CHARGER_FPS);

const ORDER = LINES.map((l) => l.id);
const stageWindow = (f: number, id: LineId) => {
  const i = ORDER.indexOf(id);
  const a = i === 0 ? 0 : TL.cues[id].at - 2;
  const b = i === ORDER.length - 1 ? TL.total + 4 : TL.cues[ORDER[i + 1]].at - 2;
  return window_(f, a, b, 8);
};

const CABLE = "#fffdf6";
const SKIN = "#f2c9a0";

/** Kabel: garis tebal berkontur. */
const Cable: React.FC<{ d: string; w?: number; color?: string }> = ({ d, w = 14, color = CABLE }) => (
  <g fill="none" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} stroke={INK} strokeWidth={w + 10} />
    <path d={d} stroke={color} strokeWidth={w} />
  </g>
);

const Phone: React.FC<{ x: number; y: number; rot?: number; screen?: string; low?: boolean }> = ({ x, y, rot = 0, screen, low }) => (
  <g transform={`translate(${x} ${y}) rotate(${rot})`}>
    <rect x={-100} y={-190} width={200} height={380} rx={38} fill="#2b2a35" {...stroke} />
    <rect x={-84} y={-168} width={168} height={330} rx={22} fill={low ? "#3b3a48" : "#cfe0ff"} stroke={INK} strokeWidth={3} />
    {low && (
      <g transform="translate(0 -20)">
        <rect x={-38} y={-20} width={70} height={40} rx={8} fill="none" stroke={RED} strokeWidth={6} />
        <rect x={32} y={-9} width={8} height={18} rx={3} fill={RED} />
        <rect x={-32} y={-14} width={14} height={28} rx={3} fill={RED} />
      </g>
    )}
    {screen && (
      <text y={4} textAnchor="middle" fontFamily={FONT} fontWeight={800} fontSize={40} fill={INK}>
        {screen}
      </text>
    )}
  </g>
);

const Adapter: React.FC<{ x: number; y: number }> = ({ x, y }) => (
  <g transform={`translate(${x} ${y})`}>
    <rect x={-22} y={-34} width={22} height={14} fill={METAL_D} {...stroke} strokeWidth={4} />
    <rect x={-22} y={20} width={22} height={14} fill={METAL_D} {...stroke} strokeWidth={4} />
    <rect x={0} y={-62} width={130} height={124} rx={22} fill={METAL} {...stroke} />
    <rect x={92} y={-12} width={26} height={24} rx={6} fill="#2b2a35" stroke={INK} strokeWidth={3} />
  </g>
);

const Hand: React.FC<{ x: number; y: number; rot?: number }> = ({ x, y, rot = 0 }) => (
  <g transform={`translate(${x} ${y}) rotate(${rot})`}>
    <rect x={-46} y={-40} width={92} height={80} rx={30} fill={SKIN} {...stroke} />
    {[-22, -4, 14].map((o) => (
      <line key={o} x1={o} y1={-36} x2={o} y2={-8} stroke={INK} strokeWidth={4} strokeLinecap="round" />
    ))}
    <rect x={30} y={-26} width={70} height={52} rx={22} fill={SKIN} {...stroke} />
  </g>
);

const Spark: React.FC<{ x: number; y: number; f: number }> = ({ x, y, f }) => (
  <g transform={`translate(${x} ${y}) scale(${0.8 + 0.4 * Math.abs(Math.sin(f / 4))})`} opacity={Math.sin(f / 3) > -0.2 ? 1 : 0.2}>
    <path d="M-6 -26 L8 -4 L-2 -4 L10 24 L-12 0 L-2 0 Z" fill="#ffd23f" stroke={INK} strokeWidth={4} strokeLinejoin="round" />
  </g>
);

// ---- panggung -----------------------------------------------------------------
const CABLE_PATH = "M360 840 C 480 1010, 660 1040, 850 852";

const Hook: React.FC<{ f: number }> = ({ f }) => (
  <g>
    <Adapter x={230} y={840} />
    <Cable d={CABLE_PATH} />
    <Phone x={850} y={650} low />
    <Cable d="M850 852 L850 838" w={22} color={METAL} />
    <Spark x={800} y={920} f={f} />
    <g transform={`translate(540 ${280 + Math.sin(f / 6) * 6}) rotate(${Math.sin(f / 9) * 3})`} opacity={pop(f, 4)}>
      <text textAnchor="middle" fontFamily={FONT} fontWeight={800} fontSize={100} fill={RED} stroke={INK} strokeWidth={9} paintOrder="stroke" strokeLinejoin="round">
        CEPAT PUTUS
      </text>
      <text y={100} textAnchor="middle" fontFamily={FONT} fontWeight={800} fontSize={100} fill={RED} stroke={INK} strokeWidth={9} paintOrder="stroke" strokeLinejoin="round">
        LAGI?
      </text>
    </g>
  </g>
);

const Intro: React.FC<{ f: number }> = ({ f }) => {
  const chips = [
    { t: "1", s: "Menarik kabel", c: RED },
    { t: "2", s: "Ditekuk tajam", c: AMBER },
    { t: "3", s: "Digulung ketat", c: BLUE },
  ];
  return (
    <g>
      <Adapter x={230} y={880} />
      <Cable d="M360 880 C 480 1050, 660 1090, 850 892" />
      <Phone x={850} y={690} />
      <Tag x={540} y={290} text="KEBIASAAN KITA" color={INK} t={pop(f, at("l02", 2.6))} size={54} />
      {chips.map((c, i) => (
        <g key={c.t} transform={`translate(${200 + i * 340} 420)`} opacity={pop(f, at("l02", 3.2 + i * 0.35))} >
          <circle r={50} fill={c.c} stroke={INK} strokeWidth={5} />
          <text y={18} textAnchor="middle" fontFamily={FONT} fontWeight={800} fontSize={56} fill="#fff">
            {c.t}
          </text>
        </g>
      ))}
    </g>
  );
};

const Cut: React.FC<{ f: number }> = ({ f }) => {
  const t0 = at("l03", 2.0);
  const bend = f < t0 ? 0 : Math.sin(((f - t0) / 14) * Math.PI) * 24 * ramp(f, t0, t0 + 20) + ramp(f, t0, t0 + 90) * 8;
  const broken = Math.floor(ramp(f, t0 + 10, at("l03", 4.6)) * 7);
  const ys = [-54, -36, -18, 0, 18, 36, 54];
  const strands = (key: string, dim: boolean) =>
    ys.map((y, i) => (
      <path key={key + i} d={`M${key === "L" ? 120 : 540} ${y} L${key === "L" ? 540 : 960} ${y}`} stroke="#d98b3a" strokeWidth={6} strokeLinecap="round" opacity={dim && i < broken ? 0.18 : 1} />
    ));
  return (
    <g transform="translate(0 720)">
      <rect x={100} y={-92} width={440} height={184} rx={20} fill="#e9e4d6" {...stroke} />
      {strands("L", false)}
      <g transform={`rotate(${bend} 540 0)`}>
        <rect x={540} y={-92} width={440} height={184} rx={20} fill="#e9e4d6" {...stroke} />
        {strands("R", true)}
      </g>
      {broken > 0 && <Spark x={540} y={0} f={f} />}
      <Tag x={540} y={-190} text={`serat patah: ${broken} / 7`} color={broken >= 4 ? RED : AMBER} t={pop(f, t0 + 6)} size={44} />
      <Tag x={540} y={230} text="Kabel halus di dalam" t={pop(f, at("l03", 0.9))} size={38} />
    </g>
  );
};

const Panel: React.FC<{ y: number; ok: boolean; hand: "cable" | "head"; t: number; f: number; label: string; sub: string }> = ({ y, ok, hand, t, f, label, sub }) => {
  const pull = Math.sin(f / 7) * 14;
  const col = ok ? GREEN : RED;
  return (
    <g opacity={Math.min(1, t * 1.5)} transform={`translate(0 ${(1 - t) * 30})`}>
      <rect x={60} y={y - 150} width={960} height={300} rx={30} fill="#fffdf6" fillOpacity={0.55} stroke={col} strokeWidth={5} strokeDasharray="14 10" />
      <g transform={`translate(${130 + (hand === "head" ? pull : 0)} ${y})`}>
        <rect x={0} y={-52} width={120} height={104} rx={18} fill={METAL} {...stroke} />
        <rect x={-22} y={-30} width={22} height={14} fill={METAL_D} {...stroke} strokeWidth={4} />
        <rect x={-22} y={16} width={22} height={14} fill={METAL_D} {...stroke} strokeWidth={4} />
      </g>
      <Cable d={`M${250 + (hand === "head" ? pull : 0)} ${y} C 420 ${y + 60}, 600 ${y - 60}, 820 ${y}`} />
      {hand === "cable" ? <Hand x={560 + pull} y={y - 6} /> : <Hand x={200 + pull} y={y - 90} rot={20} />}
      <path d={`M${hand === "cable" ? 640 : 330} ${y + 90} L${hand === "cable" ? 780 : 470} ${y + 90}`} stroke={col} strokeWidth={10} strokeLinecap="round" />
      <path d={`M${hand === "cable" ? 780 : 470} ${y + 90} l-26 -18 m26 18 l-26 18`} stroke={col} strokeWidth={10} strokeLinecap="round" fill="none" />
      <Badge x={930} y={y - 70} ok={ok} t={t} />
      <Tag x={330} y={y - 105} text={label} color={col} t={t} size={34} />
      <Tag x={600} y={y + 125} text={sub} color={col} t={t} size={28} />
    </g>
  );
};

const Pull: React.FC<{ f: number }> = ({ f }) => (
  <g>
    <Panel y={570} ok={false} hand="cable" t={pop(f, at("l04", 0.7))} f={f} label="Tarik kabel" sub="sambungan dalam rusak" />
    <Panel y={910} ok hand="head" t={pop(f, at("l04", 2.7))} f={f} label="Pegang kepala charger" sub="aman" />
  </g>
);

const Bend: React.FC<{ f: number }> = ({ f }) => {
  const wob = Math.sin(f / 9) * 3;
  return (
    <g>
      <Phone x={640} y={640} rot={-14 + wob} screen="GAME" />
      <Cable d="M610 835 L600 900 C 598 960, 520 960, 440 940 C 340 915, 300 960, 260 1010" />
      <Adapter x={150} y={1030} />
      <Ring x={610} y={880} r={80} color={RED} t={pop(f, at("l05", 3.9))} f={f} />
      <Badge x={760} y={930} ok={false} t={pop(f, at("l05", 4.6))} />
      <Tag x={540} y={300} text="DICAS SAMBIL MAIN" color={AMBER} t={pop(f, at("l05", 0.6))} size={44} />
      <Tag x={540} y={390} text="Tekukan tajam di ujung" color={RED} t={pop(f, at("l05", 3.0))} size={38} />
    </g>
  );
};

const Protect: React.FC<{ f: number }> = ({ f }) => {
  const coil = pop(f, at("l06", 1.0));
  const loops = Array.from({ length: 8 }, (_, i) => i);
  return (
    <g>
      <Phone x={640} y={640} />
      <Cable d="M640 835 L640 880 C 640 970, 560 990, 440 960 C 340 935, 300 980, 260 1010" />
      <Adapter x={150} y={1030} />
      <g opacity={coil} transform={`translate(640 ${838}) scale(1 ${coil})`}>
        {loops.map((i) => (
          <ellipse key={i} cx={0} cy={i * 14} rx={22} ry={8} fill="none" stroke={BLUE} strokeWidth={8} />
        ))}
      </g>
      <Badge x={780} y={900} ok t={pop(f, at("l06", 2.0))} />
      <Tag x={540} y={300} text="PELINDUNG KABEL" color={BLUE} t={pop(f, at("l06", 0.7))} size={50} />
      <Tag x={540} y={390} text="atau kabel spiral" t={pop(f, at("l06", 1.3))} size={36} />
    </g>
  );
};

const Loose: React.FC<{ f: number }> = ({ f }) => {
  const tight = pop(f, at("l07", 0.4));
  const loose = pop(f, at("l07", 2.0));
  return (
    <g>
      <g opacity={Math.min(1, tight * 1.5)}>
        <g transform="translate(300 820)">
          <rect x={-60} y={-70} width={120} height={140} rx={22} fill={METAL} {...stroke} />
          {Array.from({ length: 6 }, (_, i) => (
            <ellipse key={i} cx={0} cy={-52 + i * 21} rx={78} ry={14} fill="none" stroke={INK} strokeWidth={15} />
          ))}
          {Array.from({ length: 6 }, (_, i) => (
            <ellipse key={i} cx={0} cy={-52 + i * 21} rx={78} ry={14} fill="none" stroke={CABLE} strokeWidth={8} />
          ))}
        </g>
        <Badge x={300} y={1010} ok={false} t={tight} />
        <Tag x={300} y={560} text="Ketat" color={RED} t={tight} size={46} />
      </g>
      <g opacity={Math.min(1, loose * 1.5)}>
        <g transform="translate(780 820)">
          <rect x={-60} y={-70} width={120} height={140} rx={22} fill={METAL} {...stroke} />
          <Cable d="M-60 0 C -170 -40, -190 190, -60 190 C 60 190, 110 60, 60 20" w={12} />
        </g>
        <Badge x={780} y={1060} ok t={loose} />
        <Tag x={780} y={560} text="Longgar" color={GREEN} t={loose} size={46} />
      </g>
    </g>
  );
};

const Cheap: React.FC<{ f: number }> = ({ f }) => {
  const good = pop(f, at("l08", 3.4));
  return (
    <g>
      <Phone x={540} y={640} />
      {[-70, 0, 70].map((o, i) => (
        <path key={o} d={`M${540 + o} 420 q -20 -30 0 -60 t 0 -60`} fill="none" stroke={RED} strokeWidth={9} strokeLinecap="round" opacity={0.5 + 0.5 * Math.sin(f / 5 + i)} transform={`translate(0 ${-Math.sin(f / 6 + i) * 8})`} />
      ))}
      <Cable d="M540 835 L540 880 C 540 1000, 400 1000, 280 1030" color={good > 0.5 ? "#cfe9d4" : CABLE} />
      <Tag x={540} y={290} text={good > 0.5 ? "KUALITAS JELAS" : "KABEL TANPA STANDAR"} color={good > 0.5 ? GREEN : RED} t={pop(f, at("l08", 0.4))} size={44} />
      <Tag x={760} y={1010} text="HP panas, port rusak" color={RED} t={pop(f, at("l08", 1.6)) * (1 - good)} size={34} />
      <Badge x={780} y={880} ok={good > 0.5} t={pop(f, at("l08", good > 0.5 ? 3.5 : 1.2))} />
    </g>
  );
};

const End: React.FC<{ f: number }> = ({ f }) => {
  const bob = Math.sin(f / 6) * 10;
  return (
    <g>
      <g transform={`translate(540 700) scale(${0.8 + 0.2 * pop(f, at("l09"))})`}>
        <circle r={180} fill="#cfe0ff" stroke={INK} strokeWidth={7} />
        <Cable d="M-110 40 C -110 -120, 110 -120, 110 40 C 110 140, -60 150, -50 50 C -45 0, 40 0, 40 40" w={22} />
        <rect x={20} y={20} width={44} height={46} rx={8} fill={METAL} {...stroke} />
      </g>
      <g transform={`translate(540 ${1010 + bob})`} opacity={pop(f, at("l09", 1.2))}>
        <path d="M-50 -40 L50 -40 L50 -2 L86 -2 L0 64 L-86 -2 L-50 -2 Z" fill={BLUE} stroke={INK} strokeWidth={6} strokeLinejoin="round" />
      </g>
      <Tag x={540} y={400} text="Link ada di komentar" color={BLUE} t={pop(f, at("l09", 0.3))} size={50} />
    </g>
  );
};

const STAGE_VIEW: Record<LineId, React.FC<{ f: number }>> = { l01: Hook, l02: Intro, l03: Cut, l04: Pull, l05: Bend, l06: Protect, l07: Loose, l08: Cheap, l09: End };

// ---- teks per kata ------------------------------------------------------------
const Caption: React.FC<{ f: number }> = ({ f }) => {
  const line = LINES.find((l) => f >= TL.cues[l.id].at - 2 && f < TL.cues[l.id].end + 8);
  if (!line) return null;
  const c = TL.cues[line.id];
  const words = VOICE[line.id].words;
  const local = (f - c.at) / CHARGER_FPS;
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

export const EduCharger: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ backgroundColor: CREAM, fontFamily: FONT }}>
      <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: "absolute", inset: 0 }}>
        <rect x={0} y={0} width={1080} height={1920} fill={CREAM} />
        <g transform="translate(540 120)">
          <rect x={-250} y={-34} width={500} height={68} rx={34} fill="#fffdf6" stroke={INK} strokeWidth={5} />
          <text textAnchor="middle" y={13} fontFamily={FONT} fontWeight={800} fontSize={34} fill={INK}>
            KENAPA BISA BEGINI? #2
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
      <Sfx file="thud" frame={at("l04", 0.7)} volume={0.3} />
      <Sfx file="pop" frame={at("l04", 2.7)} volume={0.35} />
      <Sfx file="click" frame={at("l05", 4.6)} volume={0.35} />
      <Sfx file="ding" frame={at("l06", 2.0)} volume={0.35} />
      <Sfx file="ding" frame={at("l08", 3.5)} volume={0.35} />
    </AbsoluteFill>
  );
};

void METAL_D;
void WATER;
void ease;
