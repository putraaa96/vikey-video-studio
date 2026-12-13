import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { MotionExpression, MotionPose } from "../templates/schema";
import type { MotionTheme } from "../design/tokens";
import type { WordTiming } from "../timeline-types";

// ---------------------------------------------------------------------------
// PROMPT-v2 Fase 3 — DefaultMascot: karakter 2D VEKTOR ORISINAL buatan kode
// ("kacang Vikey": kepala bulat + jambul daun sederhana + badan setengah).
// BUKAN tiruan karakter 3D halftone pada video referensi — sengaja flat dan
// sederhana; untuk tampilan 3D/halftone pakai aset buatan pemilik lewat
// manifest (lihat remotion/README.md).
//
// Aturan §4.3: SVG murni, bentuk dasar + gradien linear sederhana; TANPA
// filter, blur, atau shadow. Animasi murah: transform/opacity saja.
// Pose = konfigurasi sudut lengan + ekspresi (data, bukan gambar terpisah);
// perpindahan pose diinterpolasi (spring). Lip-sync sederhana dari
// wordTimings: mulut terbuka saat ada kata aktif (2 bentuk, tanpa fonem).
// ---------------------------------------------------------------------------

interface PoseConfig {
  /** Sudut lengan kiri/kanan; 0 = menggantung, negatif = ke atas. */
  leftArm: number;
  rightArm: number;
  /** Posisi tangan kanan khusus (thumbsup: kepalan; think: ke dagu). */
  hand?: "fist" | "chin" | "open";
}

const REST: PoseConfig = { leftArm: 14, rightArm: -14, hand: "open" };

const POSES: Record<MotionPose, PoseConfig> = {
  idle: { leftArm: 14, rightArm: -14, hand: "open" },
  wave: { leftArm: 10, rightArm: -148, hand: "open" },
  point: { leftArm: 12, rightArm: -96, hand: "open" },
  thumbsup: { leftArm: 14, rightArm: -140, hand: "fist" },
  think: { leftArm: 18, rightArm: -128, hand: "chin" },
};

/** Kedipan mata periodik (frame ke- berapa mata tertutup). */
const BLINK_PERIOD = 96;
const BLINK_LEN = 5;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Kata aktif pada waktu `nowMs` (ms scene-relatif) — untuk lip-sync. */
function activeWordSpan(timings: WordTiming[] | undefined, nowMs: number): { open: number } {
  if (!timings || timings.length === 0) return { open: 0 };
  for (const t of timings) {
    if (nowMs >= t.startMs && nowMs < t.endMs) {
      // Kata panjang -> bukaan sedang; kata pendek tekanan -> bukaan penuh.
      const len = Math.max(1, t.endMs - t.startMs);
      return { open: len < 260 ? 1 : 0.65 };
    }
  }
  return { open: 0 };
}

export const DefaultMascot: React.FC<{
  theme: MotionTheme;
  pose?: MotionPose;
  expression?: MotionExpression;
  wordTimings?: WordTiming[];
  bobPixels?: number;
}> = ({ theme, pose = "idle", expression = "neutral", wordTimings, bobPixels = 8 }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();

  // --- Masuk: naik halus + pose "bangun" dari REST ke target (spring). ------
  const wake = spring({ frame, fps, config: { damping: 12, stiffness: 110, mass: 0.7 }, durationInFrames: 22 });
  const target = POSES[pose] ?? POSES.idle;
  const leftArm = lerp(REST.leftArm, target.leftArm, wake);
  const rightArm = lerp(REST.rightArm, target.rightArm, wake);
  const waveOsc = pose === "wave" ? Math.sin((frame / 1000) * fps * 2.4) * 7 * wake : 0;

  // --- Bob naik-turun halus (transform translateY saja). --------------------
  const bob = Math.sin((frame / 1000) * fps * 1.5) * (bobPixels / 2);

  // --- Kedip periodik. -------------------------------------------------------
  const blinkPhase = frame % BLINK_PERIOD;
  const eyeScale = blinkPhase < BLINK_LEN ? 0.12 : 1;

  // --- Lip-sync: mulut buka saat kata diucapkan, tutup saat jeda. ------------
  const nowMs = Math.round((frame * 1000) / fps);
  const { open } = activeWordSpan(wordTimings, nowMs);
  const mouthOpen = interpolate(open, [0, 1], [0, 1]);

  // --- Ekspresi: mata/alis mulut. -------------------------------------------
  const surprised = expression === "surprised";
  const happy = expression === "happy";
  const eyeRy = surprised ? 12 : 9;
  const browY = surprised ? 88 : 94;

  // Maskot adalah karakter brand Vikey — warna tubuh konsisten (biru hangat Vikey),
  // bukan berubah jadi ungu pucat/pudar saat latar gelap.
  const mascotBase = theme.name === "dark" ? "#3B5BDB" : theme.accent;
  const dark = shade(mascotBase, -0.28);
  const light = shade(mascotBase, 0.22);
  const face = "#FDFBF7";
  // KRUSIAL: Garis mata, alis, dan mulut WAJIB selalu gelap (#1B1D28)
  // karena berada di atas panel wajah krem. JANGAN memakai theme.text
  // (pada latar gelap, theme.text = putih -> mata & alis putih di atas wajah putih = hantu tanpa mata!).
  const line = "#1B1D28";

  return (
    <svg viewBox="0 0 300 300" width="100%" height="100%" role="img" aria-label="maskot">
      <defs>
        <linearGradient id={`body-${theme.name}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={light} />
          <stop offset="100%" stopColor={dark} />
        </linearGradient>
      </defs>

      <g transform={`translate(0 ${bob.toFixed(2)})`}>
        {/* Badan setengah (bean) — bagian bawah memang di-cut slot. */}
        <path
          d="M 62 300 C 58 240 74 196 150 192 C 226 196 242 240 238 300 Z"
          fill={`url(#body-${theme.name})`}
          stroke={theme.name === "dark" ? "rgba(255,255,255,0.20)" : "none"}
          strokeWidth={theme.name === "dark" ? 2 : 0}
        />
        {/* Lengan kiri (pivot bahu). */}
        <g transform={`rotate(${leftArm.toFixed(2)} 84 214)`}>
          <rect x={76} y={210} width={17} height={64} rx={8.5} fill={dark} />
          <circle cx={84.5} cy={274} r={12} fill={dark} />
        </g>
        {/* Lengan kanan (pose). */}
        <g transform={`rotate(${(rightArm + waveOsc).toFixed(2)} 216 214)`}>
          <rect x={207.5} y={210} width={17} height={64} rx={8.5} fill={dark} />
          {target.hand === "fist" ? (
            <g>
              <circle cx={216} cy={272} r={13} fill={dark} />
              {/* Jempol ke atas (thumbsup). */}
              <rect x={211} y={250} width={10} height={22} rx={5} fill={dark} />
            </g>
          ) : (
            <circle cx={216} cy={274} r={12} fill={dark} />
          )}
          {target.hand === "chin" ? (
            <circle cx={216} cy={274} r={12} fill={dark} />
          ) : null}
        </g>

        {/* Kepala bulat + panel wajah. */}
        <circle
          cx={150}
          cy={128}
          r={82}
          fill={`url(#body-${theme.name})`}
          stroke={theme.name === "dark" ? "rgba(255,255,255,0.20)" : "none"}
          strokeWidth={theme.name === "dark" ? 2 : 0}
        />
        <ellipse cx={150} cy={142} rx={62} ry={58} fill={face} />

        {/* Jambul daun orisinal (bentuk daun tunggal sederhana). */}
        <path d="M 150 48 C 138 20 158 4 176 8 C 182 26 170 44 150 48 Z" fill={light} />
        <rect x={147} y={40} width={6} height={14} rx={3} fill={dark} />

        {/* Alis. */}
        <g opacity={0.85}>
          <rect x={104} y={browY} width={26} height={5} rx={2.5} fill={line} transform={`rotate(${surprised ? -12 : -6} 117 ${browY + 2})`} />
          <rect x={170} y={browY} width={26} height={5} rx={2.5} fill={line} transform={`rotate(${surprised ? 12 : 6} 183 ${browY + 2})`} />
        </g>

        {/* Mata (kedip via transform scale). */}
        <g transform={`translate(0 ${((1 - eyeScale) * 118).toFixed(2)}) scale(1 ${eyeScale})`}>
          <ellipse cx={122} cy={118} rx={surprised ? 10 : 8.5} ry={eyeRy} fill={line} />
          <ellipse cx={178} cy={118} rx={surprised ? 10 : 8.5} ry={eyeRy} fill={line} />
          <circle cx={125} cy={114} r={2.6} fill="#FFFFFF" opacity={0.9} />
          <circle cx={181} cy={114} r={2.6} fill="#FFFFFF" opacity={0.9} />
        </g>

        {/* Pipi (senang) — rona merah muda lembut, bukan biru/aksen. */}
        {happy ? (
          <g opacity={0.6}>
            <circle cx={106} cy={146} r={9} fill="#FF7B7B" />
            <circle cx={194} cy={146} r={9} fill="#FF7B7B" />
          </g>
        ) : null}

        {/* Mulut: lip-sync 2 bentuk (tutup / buka) + senyum default. */}
        {mouthOpen > 0.08 ? (
          <ellipse
            cx={150}
            cy={162}
            rx={11 + mouthOpen * 4}
            ry={3 + mouthOpen * 11}
            fill="#7A2E2E"
          />
        ) : happy ? (
          <path d="M 132 156 Q 150 172 168 156" fill="none" stroke={line} strokeWidth={5} strokeLinecap="round" />
        ) : (
          <rect x={138} y={158} width={24} height={5} rx={2.5} fill={line} />
        )}
      </g>
    </svg>
  );
};

/** Pointer-safe darken/lighten hex (#rgb/#rrggbb) tanpa dependensi. */
export function shade(hex: string, amount: number): string {
  const m = hex.replace("#", "");
  const full = m.length === 3 ? m.split("").map((c) => c + c).join("") : m;
  const num = parseInt(full, 16);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const r = clamp(((num >> 16) & 255) * (1 + amount));
  const g = clamp(((num >> 8) & 255) * (1 + amount));
  const b = clamp((num & 255) * (1 + amount));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}
