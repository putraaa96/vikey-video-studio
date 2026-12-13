import React from "react";
import { AbsoluteFill, Audio, Easing, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { SiBiru } from "./SiBiru";
import { BIRU_CS_VOICE } from "./biru-cs-voice";

// ---------------------------------------------------------------------------
// Uji gerak Drama Marketing panel 7: Si Biru jatuh ke set, headset CS jatuh
// ke kepalanya, lalu ia menyapa. 4 detik @60 fps. Gerak sekunder (antena,
// spanduk) disimulasikan sebagai pegas teredam yang digerakkan percepatan
// badan, jadi tetap deterministik per frame.
// ---------------------------------------------------------------------------

export const BIRU_CS_FPS = 60;
const TALK_FROM = 146;
const VOICE_FRAMES = Math.round(BIRU_CS_VOICE.durationSec * BIRU_CS_FPS);
export const BIRU_CS_FRAMES = Math.max(240, TALK_FROM + VOICE_FRAMES + 36);

const INK = "#1d1b24";
const FEET_X = 540;
const FEET_Y = 1500;
const SCALE = 1.5;
const HEADSET_AT = 100;
const BANNER_AT = 118;
// Kata + amplop suara dari scripts/drama-voice (Piper sekarang, ElevenLabs nanti).
const CAPTION = BIRU_CS_VOICE.words.map((w) => w.word);
const WORD_AT = BIRU_CS_VOICE.words.map((w) => TALK_FROM + Math.round(w.start * BIRU_CS_FPS));

const HOP_FROM = 72;
const HOP_LAND = 90;
const HOP_HEIGHT = 70;

type Body = { y: number; sx: number; sy: number };

function bodyAt(f: number, fps: number): Body {
  const s = spring({ frame: f, fps, config: { damping: 11, stiffness: 110, mass: 0.9 } });
  const v = s - spring({ frame: f - 1, fps, config: { damping: 11, stiffness: 110, mass: 0.9 } });
  const h = spring({ frame: f - HEADSET_AT, fps, config: { damping: 10, stiffness: 150, mass: 0.7 } });
  // Lompatan kecil "siap kerja" di jeda: ancang-ancang, melayang, mendarat.
  const crouch = bump(f, HOP_FROM - 10, HOP_FROM + 1) * 0.09 + bump(f, HOP_LAND - 1, HOP_LAND + 9) * 0.1;
  const hopT = (f - HOP_FROM) / (HOP_LAND - HOP_FROM);
  const hop = hopT > 0 && hopT < 1 ? -4 * HOP_HEIGHT * hopT * (1 - hopT) : 0;
  const hopStretch = hopT > 0 && hopT < 1 ? Math.abs(1 - 2 * hopT) * 0.07 : 0;
  const squash = Math.max(0, s - 1) * 1.3 + Math.max(0, h - 1) * 0.7 + crouch;
  const stretch = Math.min(0.14, Math.max(0, v) * 2.6) + hopStretch;
  const breathe = f > 60 ? Math.sin((f / 60) * Math.PI * 2 * 0.7) * 0.012 : 0;
  return {
    y: Math.min(0, (1 - s) * -1500) + hop,
    sx: 1 + squash * 0.8 - stretch * 0.5 - breathe * 0.5,
    sy: 1 - squash + stretch + breathe,
  };
}

// Puncak kepala (koordinat karakter) naik-turun karena posisi + squash.
const topY = (b: Body) => b.y + (332 - 740) * b.sy;

function damped(frame: number, drive: (i: number) => number, k: number, c: number, gain: number): number {
  let theta = 0;
  let vel = 0;
  for (let i = 0; i <= frame; i++) {
    vel += -k * theta - c * vel + drive(i) * gain;
    theta += vel;
  }
  return theta;
}

const bump = (f: number, a: number, b: number) =>
  interpolate(f, [a, (a + b) / 2, b], [0, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

export const BiruCsTest: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const body = bodyAt(frame, fps);
  const accel = (i: number) => {
    const t = (j: number) => topY(bodyAt(Math.max(0, j), fps));
    return t(i) - 2 * t(i - 1) + t(i - 2);
  };
  const antenna = Math.max(-40, Math.min(40, damped(frame, accel, 0.05, 0.11, 0.35)));
  const armLag = Math.max(-30, Math.min(30, damped(frame, accel, 0.08, 0.16, 0.25)));

  const h = spring({ frame: frame - HEADSET_AT, fps, config: { damping: 10, stiffness: 150, mass: 0.7 } });
  const headsetY = Math.min(0, (1 - h) * -1000);

  const banner = spring({ frame: frame - BANNER_AT, fps, config: { damping: 9, stiffness: 120, mass: 1 } });
  const bannerY = (1 - banner) * -520;
  const bannerAccel = (i: number) => {
    const y = (j: number) => (1 - spring({ frame: j - BANNER_AT, fps, config: { damping: 9, stiffness: 120, mass: 1 } })) * -520;
    return y(i) - 2 * y(i - 1) + y(i - 2);
  };
  const bannerSwing = Math.max(-12, Math.min(12, damped(frame, bannerAccel, 0.03, 0.06, 0.12)));

  const blink = Math.max(bump(frame, 62, 70), bump(frame, BIRU_CS_FRAMES - 14, BIRU_CS_FRAMES - 6));
  const lookY = interpolate(frame, [80, 92, 112, 124], [0, -14, -14, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Di jeda: melirik kiri-kanan memeriksa set sebelum melompat.
  const lookX = interpolate(frame, [34, 40, 48, 54, 62, 68], [0, -16, -16, 16, 16, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.inOut(Easing.quad),
  });

  // Mulut mengikuti kekerasan suara; dihaluskan 3 frame supaya tidak bergetar.
  const env = BIRU_CS_VOICE.envelope;
  const at = (i: number) => env[i - TALK_FROM] ?? 0;
  const mouthOpen = Math.min(1, ((at(frame - 1) + 2 * at(frame) + at(frame + 1)) / 4) * 1.15);
  const talkEnd = TALK_FROM + VOICE_FRAMES;
  const waveEnv = bump(frame, TALK_FROM - 8, Math.min(talkEnd, TALK_FROM + 70));
  const armRight = Math.sin(((frame - 140) / fps) * Math.PI * 2 * 2.2) * 18 * waveEnv - armLag;

  const cam =
    interpolate(frame, [0, BIRU_CS_FRAMES], [1, 1.08], { easing: Easing.inOut(Easing.cubic) }) +
    Math.max(0, h - 1) * 0.12;
  const shake = Math.max(0, spring({ frame, fps, config: { damping: 11, stiffness: 110, mass: 0.9 } }) - 1) * 40;
  const shadow = 1 - Math.min(0.6, -body.y / 1500);

  return (
    <AbsoluteFill style={{ backgroundColor: "#efe6d2", overflow: "hidden" }}>
      <Sequence from={TALK_FROM}>
        <Audio src={staticFile("drama/biru-cs.wav")} />
      </Sequence>
      <AbsoluteFill style={{ transform: `translateY(${shake}px) scale(${cam})`, transformOrigin: "540px 1100px" }}>
        <svg viewBox="0 0 1080 1920" width={1080} height={1920}>
          <defs>
            <pattern id="bg-hatch" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(40)">
              <line x1="0" y1="0" x2="0" y2="9" stroke={INK} strokeWidth="1.4" opacity="0.3" />
            </pattern>
            <pattern id="grain" width="7" height="7" patternUnits="userSpaceOnUse">
              <circle cx="1.5" cy="2" r="0.9" fill="#7a6a4c" opacity="0.18" />
              <circle cx="5" cy="5.5" r="0.7" fill="#7a6a4c" opacity="0.14" />
            </pattern>
          </defs>

          {/* dinding studio */}
          <rect width="1080" height="1920" fill="#efe6d2" />
          <g stroke="#d8cbb0" strokeWidth={4}>
            {[90, 270, 450, 630, 810, 990].map((x) => (
              <line key={x} x1={x} y1={560} x2={x} y2={1230} />
            ))}
          </g>
          <rect x={0} y={540} width={1080} height={22} fill="#e2d6bb" stroke={INK} strokeWidth={3} />
          <rect x={0} y={0} width={1080} height={120} fill="#e2d6bb" />
          <line x1={0} y1={120} x2={1080} y2={120} stroke={INK} strokeWidth={3} />

          {/* lampu sorot */}
          <polygon points="470,300 230,1500 850,1500 610,300" fill="#fff8e4" opacity={0.6} />
          <line x1={540} y1={120} x2={540} y2={200} stroke={INK} strokeWidth={5} />
          <path d="M470 200 L610 200 L626 280 L454 280 Z" fill="#2b2f4a" stroke={INK} strokeWidth={5} strokeLinejoin="round" />
          <rect x={462} y={274} width={156} height={20} rx={5} fill="#fff3c4" stroke={INK} strokeWidth={5} />

          {/* lantai papan */}
          <rect x={0} y={1230} width={1080} height={690} fill="#e8dbbd" />
          <line x1={0} y1={1230} x2={1080} y2={1230} stroke={INK} strokeWidth={4} />
          <g stroke="#c9b48c" strokeWidth={3}>
            {[-300, -60, 180, 420, 660, 900, 1140, 1380].map((x, i) => (
              <line key={i} x1={540 + (x - 540) * 0.45} y1={1230} x2={x} y2={1920} />
            ))}
            <line x1={0} y1={1390} x2={1080} y2={1390} />
            <line x1={0} y1={1620} x2={1080} y2={1620} />
          </g>

          {/* spanduk */}
          <g transform={`translate(0 ${bannerY}) rotate(${bannerSwing} 540 330)`}>
            <line x1={340} y1={120} x2={330} y2={392} stroke={INK} strokeWidth={4} />
            <line x1={740} y1={120} x2={750} y2={392} stroke={INK} strokeWidth={4} />
            <rect x={250} y={380} width={580} height={120} rx={10} fill="#2f6fe0" stroke={INK} strokeWidth={6} />
            <rect x={250} y={380} width={580} height={120} rx={10} fill="url(#bg-hatch)" opacity={0.5} />
            <text x={540} y={458} fontFamily="Georgia, serif" fontSize={52} fill="#ffffff" textAnchor="middle">
              Layanan Pelanggan
            </text>
          </g>

          {/* bayangan lantai */}
          <ellipse cx={FEET_X} cy={FEET_Y + 10} rx={300 * shadow} ry={40 * shadow} fill="#d8c9a8" />
          <ellipse cx={FEET_X} cy={FEET_Y + 10} rx={300 * shadow} ry={40 * shadow} fill="url(#bg-hatch)" />

          {/* Si Biru: (380,740) karakter = telapak kaki */}
          <g transform={`translate(${FEET_X} ${FEET_Y + body.y * SCALE}) scale(${SCALE}) translate(-380 -740)`}>
            <SiBiru
              squashX={body.sx}
              squashY={body.sy}
              antenna={antenna}
              armLeft={armLag}
              armRight={armRight}
              blink={blink}
              mouthOpen={mouthOpen}
              lookX={lookX}
              lookY={lookY}
              headset={frame >= HEADSET_AT - 2 ? { y: headsetY } : null}
            />
          </g>

          <rect width="1080" height="1920" fill="url(#grain)" />
        </svg>
      </AbsoluteFill>

      {/* teks dialog (tidak ikut zoom kamera) */}
      {frame >= WORD_AT[0] && (
        <div
          style={{
            position: "absolute",
            left: 90,
            right: 90,
            bottom: 170,
            padding: "26px 34px",
            background: "#fbfaf4",
            border: `5px solid ${INK}`,
            borderRadius: 22,
            fontFamily: "Georgia, serif",
            fontSize: 54,
            lineHeight: 1.25,
            color: INK,
            textAlign: "center",
            transform: `scale(${interpolate(frame, [WORD_AT[0], WORD_AT[0] + 10], [0.85, 1], {
              extrapolateRight: "clamp",
              easing: Easing.out(Easing.back(2)),
            })})`,
          }}
        >
          {CAPTION.map((w, i) => (
            <span key={i} style={{ opacity: frame >= WORD_AT[i] ? 1 : 0.15 }}>
              {w}{" "}
            </span>
          ))}
        </div>
      )}
    </AbsoluteFill>
  );
};
