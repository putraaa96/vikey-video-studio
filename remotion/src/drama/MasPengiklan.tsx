import React from "react";

// ---------------------------------------------------------------------------
// Mas Pengiklan — pemilik usaha kecil yang membayar iklan (Drama Marketing).
// Gambar dari assets/drama-marketing/characters-v2.svg; koordinat asli
// dipertahankan, (880, 740) = tengah telapak kaki. Lengan digambar sebagai
// kurva dari bahu ke posisi tangan, jadi pose cukup diatur lewat titik tangan.
// ---------------------------------------------------------------------------

export type PengiklanMood = "senang" | "bingung" | "marah" | "kaget";

export interface PengiklanPose {
  mood?: PengiklanMood;
  squashX?: number;
  squashY?: number;
  headTilt?: number; // derajat
  blink?: number; // 0..1
  mouthOpen?: number; // 0..1
  handL?: [number, number]; // tangan kiri (dompet)
  handR?: [number, number]; // tangan kanan (HP)
  walletCash?: number; // 0 kosong .. 1 tebal
  phone?: boolean;
  uid?: string;
}

const INK = "#1d1b24";
const SKIN = "#f2c29b";
const SKIN_DARK = "#e4ad85";
const MOUTH = "#5a1f33";

const Arm: React.FC<{ s: [number, number]; h: [number, number]; uid: string }> = ({ s, h, uid }) => {
  const d = `M${s[0]} ${s[1]} Q${h[0]} ${s[1]} ${h[0]} ${h[1]}`;
  return (
    <g>
      <path d={d} fill="none" stroke={INK} strokeWidth={40} strokeLinecap="round" />
      <path d={d} fill="none" stroke={`url(#${uid}-plaid)`} strokeWidth={30} strokeLinecap="round" />
    </g>
  );
};

function Brows({ mood }: { mood: PengiklanMood }) {
  const p = (d: string, k: string) => <path key={k} d={d} fill="none" stroke={INK} strokeWidth={9} strokeLinecap="round" />;
  switch (mood) {
    case "marah":
      return <>{p("M818 300 C834 304 850 314 866 326", "l")}{p("M894 326 C910 314 926 304 942 300", "r")}</>;
    case "kaget":
      return <>{p("M818 296 C832 280 852 278 866 286", "l")}{p("M894 286 C908 278 928 280 942 296", "r")}</>;
    case "bingung":
      return <>{p("M818 314 C832 310 852 312 866 316", "l")}{p("M894 300 C908 288 928 290 942 302", "r")}</>;
    default:
      return <>{p("M818 318 C832 304 852 302 866 310", "l")}{p("M894 310 C908 302 928 304 942 318", "r")}</>;
  }
}

function Eyes({ mood, blink }: { mood: PengiklanMood; blink: number }) {
  if (blink > 0.5) {
    return (
      <g fill="none" stroke={INK} strokeWidth={7} strokeLinecap="round">
        <path d="M828 356 Q842 364 856 356" />
        <path d="M904 356 Q918 364 932 356" />
      </g>
    );
  }
  if (mood === "kaget") {
    return (
      <g>
        <circle cx={842} cy={350} r={16} fill="#fff" stroke={INK} strokeWidth={5} />
        <circle cx={918} cy={350} r={16} fill="#fff" stroke={INK} strokeWidth={5} />
        <circle cx={842} cy={352} r={6} fill={INK} />
        <circle cx={918} cy={352} r={6} fill={INK} />
      </g>
    );
  }
  const ry = mood === "marah" ? 12 : 17;
  return (
    <g>
      <ellipse cx={842} cy={354} rx={13} ry={ry} fill={INK} />
      <ellipse cx={918} cy={354} rx={13} ry={ry} fill={INK} />
      <circle cx={847} cy={347} r={5} fill="#fff" />
      <circle cx={923} cy={347} r={5} fill="#fff" />
    </g>
  );
}

function Mouth({ mood, open }: { mood: PengiklanMood; open: number }) {
  const m = Math.max(0, Math.min(1, open));
  if (mood === "senang") {
    return (
      <g>
        <path d={`M836 400 Q880 ${452 + m * 18} 924 400 Q880 ${414 - m * 6} 836 400 Z`} fill={MOUTH} stroke={INK} strokeWidth={5} strokeLinejoin="round" />
        <path d="M844 404 Q880 414 916 404 L912 414 Q880 422 848 414 Z" fill="#fff" />
      </g>
    );
  }
  if (mood === "marah") {
    const h = 18 + m * 34;
    return (
      <g>
        <path d={`M840 ${410 - h / 2} Q880 ${398 - h / 2} 920 ${410 - h / 2} L914 ${410 + h / 2} Q880 ${420 + h / 2} 846 ${410 + h / 2} Z`} fill={MOUTH} stroke={INK} strokeWidth={5} strokeLinejoin="round" />
        <path d={`M846 ${410 - h / 2 + 2} Q880 ${402 - h / 2} 914 ${410 - h / 2 + 2} L912 ${418 - h / 2} Q880 ${412 - h / 2} 848 ${418 - h / 2} Z`} fill="#fff" />
      </g>
    );
  }
  // bingung / kaget: mulut bulat yang membesar saat bicara
  const r = (mood === "kaget" ? 16 : 9) + m * 12;
  return <ellipse cx={882} cy={414} rx={r * 0.8} ry={r} fill={MOUTH} stroke={INK} strokeWidth={5} />;
}

export const MasPengiklan: React.FC<PengiklanPose> = ({
  mood = "senang",
  squashX = 1,
  squashY = 1,
  headTilt = 0,
  blink = 0,
  mouthOpen = 0,
  handL = [776, 600],
  handR = [1012, 432],
  walletCash = 1,
  phone = true,
  uid = "pengiklan",
}) => {
  const cash = Math.max(0, Math.min(1, walletCash));
  return (
    <g transform={`translate(880 740) scale(${squashX} ${squashY}) translate(-880 -740)`}>
      <defs>
        <pattern id={`${uid}-hatch`} width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(40)">
          <line x1="0" y1="0" x2="0" y2="9" stroke={INK} strokeWidth="1.4" opacity="0.32" />
        </pattern>
        <pattern id={`${uid}-plaid`} width="26" height="26" patternUnits="userSpaceOnUse">
          <rect width="26" height="26" fill="#e2a53b" />
          <rect x="0" y="10" width="26" height="6" fill="#c9862a" opacity="0.7" />
          <rect x="10" y="0" width="6" height="26" fill="#c9862a" opacity="0.7" />
          <line x1="0" y1="22" x2="26" y2="22" stroke="#8c3b1e" strokeWidth="1.5" opacity="0.6" />
        </pattern>
        <clipPath id={`${uid}-torso`}>
          <path d="M808 478 C840 462 920 462 952 478 C966 540 962 600 954 652 L806 652 C798 600 794 540 808 478 Z" />
        </clipPath>
      </defs>

      {/* kaki + sepatu */}
      <g stroke={INK} strokeWidth={5} strokeLinejoin="round">
        <path d="M818 640 L874 640 L870 722 L826 722 Z" fill="#3d5a80" />
        <path d="M886 640 L942 640 L934 722 L890 722 Z" fill="#3d5a80" />
        <path d="M806 716 C806 704 822 700 846 700 C866 700 874 708 874 722 L874 740 L804 740 Z" fill="#f4efe2" />
        <path d="M888 716 C888 704 904 700 926 700 C948 700 958 708 958 724 L958 740 L886 740 Z" fill="#f4efe2" />
      </g>
      <line x1={806} y1={732} x2={872} y2={732} stroke="#e5484d" strokeWidth={4} />
      <line x1={888} y1={732} x2={956} y2={732} stroke="#e5484d" strokeWidth={4} />

      {/* badan */}
      <path d="M808 478 C840 462 920 462 952 478 C966 540 962 600 954 652 L806 652 C798 600 794 540 808 478 Z" fill={`url(#${uid}-plaid)`} />
      <g clipPath={`url(#${uid}-torso)`}>
        <path d="M850 470 L910 470 L904 660 L856 660 Z" fill="#f6f1e6" />
        <path d="M920 470 L980 470 L980 660 L930 660 C944 600 940 520 920 470 Z" fill={`url(#${uid}-hatch)`} />
      </g>
      <path d="M808 478 C840 462 920 462 952 478 C966 540 962 600 954 652 L806 652 C798 600 794 540 808 478 Z" fill="none" stroke={INK} strokeWidth={6} strokeLinejoin="round" />
      <path d="M850 474 L856 652 M910 474 L904 652" stroke={INK} strokeWidth={4} />
      <path d="M854 474 L880 506 L906 474" fill="#f6f1e6" stroke={INK} strokeWidth={4} strokeLinejoin="round" />
      <path d="M822 482 L946 628" stroke="#7a4a22" strokeWidth={12} strokeLinecap="round" />
      <path d="M822 482 L946 628" stroke={INK} strokeWidth={2} strokeDasharray="6 8" />
      <rect x={920} y={610} width={56} height={44} rx={8} fill="#9a5d2c" stroke={INK} strokeWidth={5} />
      <line x1={922} y1={626} x2={974} y2={626} stroke={INK} strokeWidth={4} />

      {/* lengan kiri + dompet */}
      <Arm s={[812, 492]} h={handL} uid={uid} />
      <g transform={`translate(${handL[0] - 776} ${handL[1] - 600}) rotate(-12 760 610)`}>
        {cash > 0.05 && (
          <>
            <rect x={734} y={588 - 22 * cash} width={54} height={22 * cash + 4} fill="#6fbf73" stroke={INK} strokeWidth={3} />
            {cash > 0.5 && <rect x={740} y={580 - 22 * cash} width={46} height={14} fill="#8fdf93" stroke={INK} strokeWidth={3} />}
          </>
        )}
        <rect x={726} y={584} width={70} height={52} rx={8} fill="#5b3a1f" stroke={INK} strokeWidth={5} />
        <line x1={726} y1={606} x2={796} y2={606} stroke={INK} strokeWidth={3} />
        <circle cx={784} cy={616} r={5} fill="#e2a53b" stroke={INK} strokeWidth={2} />
      </g>
      <circle cx={handL[0]} cy={handL[1]} r={17} fill={SKIN} stroke={INK} strokeWidth={5} />

      {/* lengan kanan + HP */}
      <Arm s={[950, 494]} h={handR} uid={uid} />
      {phone && (
        <g transform={`translate(${handR[0] - 1012} ${handR[1] - 432}) rotate(10 1030 400)`}>
          <rect x={998} y={340} width={64} height={112} rx={10} fill={INK} />
          <rect x={1006} y={352} width={48} height={86} rx={4} fill="#e6f2ff" />
          <path d="M1012 424 L1024 408 L1034 414 L1048 386" fill="none" stroke="#2fa14a" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}
      <circle cx={handR[0]} cy={handR[1]} r={17} fill={SKIN} stroke={INK} strokeWidth={5} />

      {/* kepala */}
      <g transform={`rotate(${headTilt} 880 460)`}>
        <rect x={862} y={440} width={36} height={36} fill={SKIN_DARK} stroke={INK} strokeWidth={5} />
        <circle cx={778} cy={352} r={22} fill={SKIN} stroke={INK} strokeWidth={5} />
        <circle cx={982} cy={352} r={22} fill={SKIN} stroke={INK} strokeWidth={5} />
        <path d="M880 246 C944 246 986 292 986 352 C986 418 942 458 880 458 C818 458 774 418 774 352 C774 292 816 246 880 246 Z" fill={mood === "marah" ? "#f0a98c" : SKIN} stroke={INK} strokeWidth={6} />
        <path d="M960 300 C990 340 986 420 930 452 C960 410 968 360 960 300 Z" fill={`url(#${uid}-hatch)`} />
        <path d="M776 334 C766 278 806 228 864 226 C900 212 950 222 972 252 C996 270 1000 310 986 336 C972 312 950 300 930 296 C936 284 932 272 924 266 C910 286 880 292 850 290 C852 278 848 268 840 262 C826 286 800 304 776 334 Z" fill="#2b2420" stroke={INK} strokeWidth={5} strokeLinejoin="round" />
        <path d="M850 232 C860 214 878 206 896 210" fill="none" stroke="#4b3f37" strokeWidth={5} strokeLinecap="round" />
        <Brows mood={mood} />
        <Eyes mood={mood} blink={blink} />
        <path d="M880 362 C874 376 874 384 884 386" fill="none" stroke="#b9805a" strokeWidth={5} strokeLinecap="round" />
        <ellipse cx={812} cy={392} rx={18} ry={10} fill="#f28a9a" opacity={mood === "marah" ? 0.9 : 0.55} />
        <ellipse cx={948} cy={392} rx={18} ry={10} fill="#f28a9a" opacity={mood === "marah" ? 0.9 : 0.55} />
        <Mouth mood={mood} open={mouthOpen} />
        {mood === "marah" && (
          <g stroke="#e5484d" strokeWidth={6} strokeLinecap="round">
            <path d="M952 262 L966 248 M960 276 L980 270 M944 252 L946 234" />
          </g>
        )}
      </g>
    </g>
  );
};
