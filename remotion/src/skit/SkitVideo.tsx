import React from "react";
import { AbsoluteFill, Audio, Sequence, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { Bos } from "./characters/Bos";
import { Panda } from "./characters/Panda";
import {
  beatFrames,
  type BosExpression,
  type PandaExpression,
  type SkitBeat,
  type SkitProps,
  type SkitSfxName,
  type SkitVoiceClip,
} from "./types";

// ---------------------------------------------------------------------------
// Skit Studio — komposisi skit dua karakter (1080×1920). Setiap beat menjadi
// satu <Sequence>: close-up karakter (punch-in kecil + bob) dengan caption
// kata-aktif, atau kartu transisi (jam / grafik). Gerak mulut diturunkan dari
// teks (slot per kata) sampai suara + word timing tersedia (Fase 3).
// Aturan §4.3 tetap: tanpa filter/blur/shadow, hanya transform/opacity.
// ---------------------------------------------------------------------------

/** SFX hanya aktif bila skrip suara sudah dijalankan (file ada di public/skit/sfx). */
const SfxEnabled = React.createContext(false);

/** Satu bunyi pada frame lokal `at` beat ini. */
const Sfx: React.FC<{ name: SkitSfxName; at: number; volume: number }> = ({ name, at, volume }) => {
  const enabled = React.useContext(SfxEnabled);
  if (!enabled) return null;
  return (
    <Sequence from={at}>
      <Audio src={staticFile(`skit/sfx/${name}.wav`)} volume={volume} />
    </Sequence>
  );
};

const DISPLAY = '"Bricolage Grotesque", sans-serif';
const MONO = '"JetBrains Mono", monospace';

/** Indeks kata aktif + apakah mulut terbuka, dari posisi frame dalam jendela bicara. */
export function speechState(text: string | undefined, local: number, start: number, end: number): { word: number; open: boolean } {
  const words = (text ?? "").split(/\s+/).filter(Boolean);
  if (words.length === 0 || local < start || local >= end) return { word: local >= end ? words.length - 1 : -1, open: false };
  const weights = words.map((w) => w.replace(/[^\p{L}\p{N}]/gu, "").length + 2);
  const total = weights.reduce((a, b) => a + b, 0);
  const pos = ((local - start) / (end - start)) * total;
  let acc = 0;
  for (let i = 0; i < words.length; i++) {
    if (pos < acc + weights[i]) {
      const frac = (pos - acc) / weights[i];
      return { word: i, open: frac < 0.75 && Math.floor(local / 3) % 2 === 0 };
    }
    acc += weights[i];
  }
  return { word: words.length - 1, open: false };
}

/** Tulisan papan tembok kantor (props video); kosong = papan tidak tampil. */
const PosterContext = React.createContext<string | undefined>(undefined);

const Background: React.FC<{ setting: "kantor" | "rumah" }> = ({ setting }) => {
  const poster = React.useContext(PosterContext);
  return setting === "rumah" ? (
    <AbsoluteFill style={{ backgroundColor: "#4a3428" }}>
      <div style={{ position: "absolute", left: 80, top: 260, width: 14, height: 520, backgroundColor: "#2a1c15" }} />
      <div style={{ position: "absolute", left: 10, top: 200, width: 160, height: 110, borderRadius: "80px 80px 10px 10px", backgroundColor: "#ffd166" }} />
      <div style={{ position: "absolute", left: 0, right: 0, top: 1240, bottom: 0, backgroundColor: "#7a3e2b" }} />
      <div style={{ position: "absolute", left: 0, right: 0, top: 1240, height: 18, backgroundColor: "#5a2c1e" }} />
    </AbsoluteFill>
  ) : (
    <AbsoluteFill style={{ backgroundColor: "#2b2f45" }}>
      {poster && (
        <div
          style={{
            position: "absolute", left: 70, top: 250, width: 330, height: 220, borderRadius: 16, padding: 20,
            backgroundColor: "#f2efe8", border: "6px solid #1b1b22", transform: "rotate(-3deg)",
            display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center",
            fontFamily: DISPLAY, fontWeight: 800, fontSize: poster.length > 11 ? 52 : 70, lineHeight: 1.05, color: "#e5484d",
          }}
        >
          {poster}
        </div>
      )}
      <div style={{ position: "absolute", left: 0, right: 0, top: 1300, bottom: 0, backgroundColor: "#1e2136" }} />
      <div style={{ position: "absolute", left: 0, right: 0, top: 1300, height: 18, backgroundColor: "#141626" }} />
    </AbsoluteFill>
  );
};

/** Teks POV: besar di 0–3 dtk, lalu mengecil ke atas dan tetap tampil sampai akhir. */
const PovOverlay: React.FC<{ text: string }> = ({ text }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = interpolate(frame, [3 * fps, 3 * fps + 15], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const enter = interpolate(frame, [0, 8], [0, 1], { extrapolateRight: "clamp" });
  const fontSize = interpolate(t, [0, 1], [72, 42]);
  return (
    <div style={{ position: "absolute", left: 40, right: 40, top: interpolate(t, [0, 1], [70, 36]), display: "flex", justifyContent: "center", opacity: enter }}>
      <div
        style={{
          padding: "14px 30px", borderRadius: 24, backgroundColor: "rgba(10,11,18,0.85)", border: "4px solid #ffd166",
          fontFamily: DISPLAY, fontWeight: 800, fontSize, lineHeight: 1.1, color: "#fff", textAlign: "center",
        }}
      >
        {text}
      </div>
    </div>
  );
};

const Caption: React.FC<{ speaker: string; text: string; activeWord: number; visible: boolean }> = ({ speaker, text, activeWord, visible }) => {
  const words = text.split(/\s+/).filter(Boolean);
  return (
    <div style={{ position: "absolute", left: 60, right: 60, top: 1430, opacity: visible ? 1 : 0 }}>
      <div
        style={{
          display: "inline-block", padding: "8px 22px", borderRadius: 12, marginBottom: 14,
          backgroundColor: speaker === "Panda" ? "#4a6cf7" : "#ff7a59", color: "#fff",
          fontFamily: DISPLAY, fontWeight: 800, fontSize: 36,
        }}
      >
        {speaker}
      </div>
      <div
        style={{
          padding: "26px 32px", borderRadius: 24, backgroundColor: "rgba(10,11,18,0.82)",
          fontFamily: DISPLAY, fontWeight: 800, fontSize: 64, lineHeight: 1.15, color: "#fff",
        }}
      >
        {words.map((w, i) => (
          <span key={i} style={{ color: i === activeWord ? "#ffd166" : i < activeWord ? "#fff" : "rgba(255,255,255,0.55)" }}>
            {w}{i < words.length - 1 ? " " : ""}
          </span>
        ))}
      </div>
    </div>
  );
};

/** Uang dipegang tokoh: lembar naik dari bawah frame bersama tangan pemegangnya. */
const MoneyProp: React.FC<{ local: number; holder: "bos" | "panda"; at: { left: number; top: number } }> = ({ local, holder, at }) => {
  const y = interpolate(local, [0, 8], [420, 0], { extrapolateRight: "clamp" });
  const bob = Math.sin(local / 6) * 6;
  const hand = holder === "bos" ? { fill: "#e8b48c", stroke: "#1b1b22" } : { fill: "#1b1b22", stroke: "#1b1b22" };
  return (
    <div style={{ position: "absolute", left: at.left, top: at.top, transform: `translate(0px, ${y + bob}px) rotate(-10deg)` }}>
      {/* lengan dari bawah frame ke tangan */}
      <div style={{ position: "absolute", left: 10, top: 120, width: 70, height: 420, borderRadius: 30, backgroundColor: holder === "bos" ? "#f2efe8" : "#4a6cf7", border: "6px solid #1b1b22" }} />
      <div
        style={{
          position: "relative", width: 360, height: 180, borderRadius: 18,
          backgroundColor: "#3fae6a", border: "6px solid #1b1b22",
          display: "flex", alignItems: "center", justifyContent: "center",
          fontFamily: DISPLAY, fontWeight: 800, fontSize: 64, color: "#eafff1",
        }}
      >
        Rp50.000
      </div>
      {/* tangan menjepit tepi kiri lembar uang */}
      <div style={{ position: "absolute", left: -10, top: 90, width: 110, height: 100, borderRadius: 50, backgroundColor: hand.fill, border: `6px solid ${hand.stroke}` }} />
    </div>
  );
};

const Sleepy: React.FC<{ local: number }> = ({ local }) => (
  <>
    {[0, 1, 2].map((i) => {
      const t = (local - i * 12) / 40;
      if (t < 0) return null;
      const p = t % 1;
      return (
        <div
          key={i}
          style={{
            position: "absolute", left: 720 + i * 60, top: 420 - p * 220, opacity: 1 - p,
            fontFamily: DISPLAY, fontWeight: 800, fontSize: 70 + i * 24, color: "#9aa5ff",
          }}
        >
          z
        </div>
      );
    })}
  </>
);

/** Karakter + mulut/kedip; dipakai bidikan tunggal maupun "dua". */
const Character: React.FC<{ who: "bos" | "panda"; expression?: string; mouthOpen: boolean; blink: boolean; width: number }> = ({
  who,
  expression,
  mouthOpen,
  blink,
  width,
}) =>
  who === "bos" ? (
    <Bos expression={(expression as BosExpression) ?? "percayaDiri"} mouthOpen={mouthOpen} blink={blink} width={width} />
  ) : (
    <Panda expression={(expression as PandaExpression) ?? "mengantuk"} mouthOpen={mouthOpen} blink={blink} width={width} />
  );

/** Titik wajah (px kanvas) untuk bidikan tunggal: karakter 1000px di (40, 330). */
const FACE_ORIGIN = "540px 790px";

/**
 * Skala kamera per bidikan. "wajah" = 1.7× ke wajah; "snap" = mulai dari
 * setengah badan lalu zoom ke wajah dalam 4 frame; "dorong" = zoom pelan
 * sepanjang beat; default = punch-in kecil di awal potongan.
 */
export function cameraScale(camera: SkitBeat["camera"], move: SkitBeat["move"], local: number, dur: number): { scale: number; origin: string } {
  const drift = 1 + 0.035 * (local / dur);
  if (move === "snap") return { scale: interpolate(local, [0, 4], [1, 1.7], { extrapolateRight: "clamp" }) * drift, origin: FACE_ORIGIN };
  if (camera === "wajah") return { scale: 1.7 * drift, origin: FACE_ORIGIN };
  if (move === "dorong") return { scale: interpolate(local, [0, dur], [1, 1.14]), origin: FACE_ORIGIN };
  return { scale: interpolate(local, [0, 6], [1.08, 1], { extrapolateRight: "clamp" }) * drift, origin: "50% 45%" };
}

const CharacterShot: React.FC<{ beat: SkitBeat; local: number; dur: number; clip: SkitVoiceClip | null }> = ({ beat, local, dur, clip }) => {
  const { fps } = useVideoConfig();
  const frame = useCurrentFrame();
  const start = Math.round((beat.speechDelay ?? 0) * fps);
  // Dengan suara: jendela bicara = panjang audio, mulut dari envelope energi
  // audio. Tanpa suara: perkiraan dari panjang kata (fallback bisu).
  const end = clip ? start + Math.round(clip.seconds * fps) : Math.max(start + 1, dur - Math.round(0.3 * fps));
  const speech = speechState(beat.text, local, start, end);
  const word = speech.word;
  const open = clip ? clip.mouth[local - start] === "1" : speech.open;
  const blink = (frame + (beat.shot === "panda" ? 40 : 0)) % 96 < 4;
  const bob = Math.sin(frame / 11) * 6;
  const speaker = beat.shot as "bos" | "panda";
  const listener: "bos" | "panda" = speaker === "bos" ? "panda" : "bos";
  const { scale, origin } = cameraScale(beat.camera, beat.move, local, dur);
  return (
    <AbsoluteFill>
      <Background setting={beat.setting ?? "kantor"} />
      <AbsoluteFill style={{ transform: `scale(${scale})`, transformOrigin: origin }}>
        {beat.camera === "dua" ? (
          <>
            {/* Bos selalu kiri, Panda kanan; yang bicara lebih besar dan digambar terakhir (di depan). */}
            {[listener, speaker].map((who) => {
                const active = who === speaker;
                const w = active ? 640 : 580;
                const left = who === "bos" ? -30 : 470;
                return (
                  <div key={who} style={{ position: "absolute", left, top: (active ? 640 : 700) + (active ? bob : 0), opacity: active ? 1 : 0.88 }}>
                    <Character
                      who={who}
                      expression={active ? beat.expression : beat.listenerExpression}
                      mouthOpen={active && open}
                      blink={(frame + (who === "panda" ? 40 : 0)) % 96 < 4}
                      width={w}
                    />
                  </div>
                );
              })}
          </>
        ) : (
          <div style={{ position: "absolute", left: 40, top: 330 + bob }}>
            <Character who={speaker} expression={beat.expression} mouthOpen={open} blink={blink} width={1000} />
          </div>
        )}
        {beat.prop === "uang" && (
          <MoneyProp
            local={local}
            holder={beat.camera === "dua" ? "panda" : speaker}
            at={beat.camera === "dua" ? { left: 600, top: 1130 } : { left: 600, top: 1060 }}
          />
        )}
        {speaker === "panda" && beat.expression === "tertidur" && <Sleepy local={local} />}
      </AbsoluteFill>
      {beat.move === "snap" && beat.expression !== "menyalahkan" && <Sfx name="thud" at={2} volume={0.7} />}
      {clip && (
        <Sequence from={start}>
          <Audio src={staticFile(clip.src)} />
        </Sequence>
      )}
      {beat.prop === "uang" && beat.shot === "bos" && <Sfx name="kaching" at={8} volume={0.45} />}
      {beat.sfx?.map((s, i) => (
        <Sfx key={i} name={s.name} at={Math.round((s.at ?? 0) * fps)} volume={s.name === "trombone" ? 0.5 : 0.6} />
      ))}
      {beat.expression === "menyalahkan" && <Sfx name="thud" at={0} volume={0.7} />}
      {beat.shot === "panda" && beat.expression === "tertidur" && <Sfx name="snore" at={4} volume={0.6} />}
      {beat.text && <Caption speaker={beat.shot === "bos" ? "Pak Bos" : "Panda"} text={beat.text} activeWord={word} visible={local >= start} />}
    </AbsoluteFill>
  );
};

const ClockCard: React.FC<{ beat: SkitBeat; local: number }> = ({ beat, local }) => {
  const [h, m] = (beat.time ?? "22.47").split(".").map(Number);
  const minuteAngle = m * 6;
  const hourAngle = ((h % 12) + m / 60) * 30;
  const bubbleY = interpolate(local, [12, 22], [400, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const hand = (angle: number, len: number, w: number) => (
    <line x1={0} y1={0} x2={Math.sin((angle * Math.PI) / 180) * len} y2={-Math.cos((angle * Math.PI) / 180) * len} stroke="#1b1b22" strokeWidth={w} strokeLinecap="round" />
  );
  return (
    <AbsoluteFill style={{ backgroundColor: "#141626" }}>
      <Sfx name="whoosh" at={0} volume={0.3} />
      {[0, 15, 30, 45].map((at) => (
        <Sfx key={at} name="click" at={at} volume={0.2} />
      ))}
      <Sfx name="ding" at={12} volume={0.55} />
      <svg width={1080} height={1100} viewBox="-540 -560 1080 1100" style={{ position: "absolute", top: 120 }}>
        <circle r={300} fill="#f2efe8" stroke="#1b1b22" strokeWidth={18} />
        {Array.from({ length: 12 }, (_, i) => (
          <line key={i} x1={0} y1={-262} x2={0} y2={-232} stroke="#1b1b22" strokeWidth={10} transform={`rotate(${i * 30})`} />
        ))}
        {hand(hourAngle, 150, 22)}
        {hand(minuteAngle, 230, 14)}
        <circle r={18} fill="#e5484d" />
      </svg>
      <div style={{ position: "absolute", top: 1000, width: "100%", textAlign: "center", fontFamily: MONO, fontSize: 110, color: "#ffd166" }}>
        {beat.time}
      </div>
      <div
        style={{
          position: "absolute", left: 80, right: 80, top: 1240, padding: "28px 34px", borderRadius: 28,
          backgroundColor: "#2fbf71", border: "6px solid #1b1b22", transform: `translateY(${bubbleY}px)`,
          fontFamily: DISPLAY, fontWeight: 800, color: "#08311b",
        }}
      >
        <div style={{ fontSize: 40 }}>Pak Bos</div>
        <div style={{ fontSize: 54, color: "#fff" }}>{beat.chat}</div>
      </div>
    </AbsoluteFill>
  );
};

const ChartCard: React.FC<{ beat: SkitBeat; local: number; dur: number }> = ({ beat, local, dur }) => {
  const progress = interpolate(local, [6, dur * 0.45], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const pts = [
    [0, 120], [150, 160], [300, 260], [450, 380], [600, 520], [760, 640],
  ];
  const path = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x},${y}`).join(" ");
  const length = 1200;
  return (
    <AbsoluteFill style={{ backgroundColor: "#141626" }}>
      <Sfx name="whoosh" at={0} volume={0.3} />
      <Sfx name="trombone" at={8} volume={0.5} />
      <div style={{ position: "absolute", top: 220, width: "100%", textAlign: "center", fontFamily: DISPLAY, fontWeight: 800, fontSize: 88, color: "#fff" }}>
        {beat.title}
      </div>
      <svg width={900} height={800} viewBox="-40 -40 840 760" style={{ position: "absolute", left: 90, top: 460 }}>
        <line x1={0} y1={0} x2={0} y2={700} stroke="#4b5365" strokeWidth={6} />
        <line x1={0} y1={700} x2={800} y2={700} stroke="#4b5365" strokeWidth={6} />
        <line x1={0} y1={60} x2={800} y2={60} stroke="#3fae6a" strokeWidth={5} strokeDasharray="22 16" />
        <text x={10} y={40} fill="#3fae6a" fontFamily={MONO} fontSize={38}>{beat.target}</text>
        <path d={path} fill="none" stroke="#e5484d" strokeWidth={14} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={length} strokeDashoffset={length * (1 - progress)} />
      </svg>
      <div
        style={{
          position: "absolute", top: 1330, width: "100%", textAlign: "center", fontFamily: DISPLAY, fontWeight: 800,
          fontSize: 120, color: "#e5484d", opacity: progress >= 1 ? 1 : 0,
        }}
      >
        {beat.result}
      </div>
    </AbsoluteFill>
  );
};

const BeatView: React.FC<{ beat: SkitBeat; dur: number; clip: SkitVoiceClip | null }> = ({ beat, dur, clip }) => {
  const local = useCurrentFrame();
  if (beat.shot === "jam") return <ClockCard beat={beat} local={local} />;
  if (beat.shot === "grafik") return <ChartCard beat={beat} local={local} dur={dur} />;
  return <CharacterShot beat={beat} local={local} dur={dur} clip={clip} />;
};

export const SkitVideo: React.FC<SkitProps> = ({ beats, voice, pov, poster }) => {
  const { fps } = useVideoConfig();
  let from = 0;
  return (
    <SfxEnabled.Provider value={Boolean(voice)}>
      <PosterContext.Provider value={poster}>
      <AbsoluteFill style={{ backgroundColor: "#141626" }}>
        {beats.map((beat, i) => {
          const clip = voice?.[i] ?? null;
          const dur = beatFrames(beat, fps, clip);
          const seq = (
            <Sequence key={i} from={from} durationInFrames={dur}>
              <BeatView beat={beat} dur={dur} clip={clip} />
            </Sequence>
          );
          from += dur;
          return seq;
        })}
        {pov && <PovOverlay text={pov} />}
      </AbsoluteFill>
      </PosterContext.Provider>
    </SfxEnabled.Provider>
  );
};
