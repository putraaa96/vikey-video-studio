import React from "react";

// ---------------------------------------------------------------------------
// Si Biru — parodi platform iklan sosmed (Drama Marketing). Gambar diambil dari
// assets/drama-marketing/characters-v2.svg; koordinat asli dipertahankan dan
// titik (380, 740) = tengah telapak kaki, jadi semua squash/stretch berporos di
// lantai. Setiap bagian yang bergerak punya prop sendiri.
// ---------------------------------------------------------------------------

export interface SiBiruPose {
  squashX?: number; // 1 = normal
  squashY?: number;
  antenna?: number; // derajat, poros di pangkal antena
  armLeft?: number; // derajat relatif pose dasar
  armRight?: number;
  blink?: number; // 0 terbuka .. 1 tertutup
  mouthOpen?: number; // 0 senyum tertutup .. 1 terbuka
  lookX?: number; // px pupil
  lookY?: number;
  headset?: { y: number; opacity?: number } | null; // y relatif posisi pasang
  toga?: { y: number; tassel?: number } | null; // tassel = sudut ayun rumbai
  uid?: string; // id unik untuk clipPath bila dirender lebih dari sekali
}

const INK = "#1d1b24";
const BLUE = "#3b74d9";
const BLUE_DARK = "#2c5cb3";
const BLUE_LIGHT = "#86aef0";
const NAVY = "#2b2f4a";

const BODY =
  "M270 332 C330 326 440 328 492 334 C520 337 532 356 533 390 C536 460 535 560 530 604 C527 630 510 642 482 643 C410 647 330 646 276 642 C248 640 232 626 230 598 C226 530 227 440 231 380 C233 350 246 334 270 332 Z";
const SHADE =
  "M462 320 C530 330 545 380 545 420 L545 660 L220 660 L220 610 C320 622 450 620 482 572 C512 520 512 400 462 320 Z";

const Arm: React.FC<{ sx: number; sy: number; dir: 1 | -1; angle: number }> = ({ sx, sy, dir, angle }) => (
  <g transform={`rotate(${angle} ${sx} ${sy})`}>
    <rect
      x={dir === 1 ? sx - 14 : sx - 76}
      y={sy - 21}
      width={90}
      height={42}
      rx={21}
      fill={BLUE}
      stroke={INK}
      strokeWidth={5}
    />
  </g>
);

const Eye: React.FC<{ cx: number; cy: number; blink: number; lookX: number; lookY: number; id: string }> = ({
  cx,
  cy,
  blink,
  lookX,
  lookY,
  id,
}) => {
  const lid = Math.max(0, Math.min(1, blink)) * 110;
  return (
    <g>
      <clipPath id={id}>
        <circle cx={cx} cy={cy} r={47} />
      </clipPath>
      <circle cx={cx} cy={cy} r={52} fill="#fbfaf4" />
      <g clipPath={`url(#${id})`}>
        <path d={`M${cx - 28} ${cy - 32} L${cx - 4} ${cy - 42}`} stroke="#dbe6fa" strokeWidth={8} strokeLinecap="round" />
        <circle cx={cx + 10 + lookX} cy={cy + 8 + lookY} r={16} fill={INK} />
        <circle cx={cx + 16 + lookX} cy={cy + 2 + lookY} r={5} fill="#fff" />
        <rect x={cx - 55} y={cy - 55} width={110} height={lid} fill={BLUE} />
        {blink > 0.6 && (
          <path d={`M${cx - 40} ${cy - 55 + lid} L${cx + 40} ${cy - 55 + lid}`} stroke={INK} strokeWidth={6} strokeLinecap="round" />
        )}
      </g>
      <circle cx={cx} cy={cy} r={52} fill="none" stroke={INK} strokeWidth={11} />
    </g>
  );
};

export const SiBiru: React.FC<SiBiruPose> = ({
  squashX = 1,
  squashY = 1,
  antenna = 0,
  armLeft = 0,
  armRight = 0,
  blink = 0,
  mouthOpen = 0,
  lookX = 0,
  lookY = 0,
  headset = null,
  toga = null,
  uid = "biru",
}) => {
  const m = Math.max(0, Math.min(1, mouthOpen));
  const w = m * 8; // sudut mulut sedikit melebar saat terbuka
  const mouth = `M${344 - w} 548 Q380 ${596 + m * 46} ${416 + w} 548 Q380 ${562 - m * 26} ${344 - w} 548 Z`;
  return (
    <g transform={`translate(380 740) scale(${squashX} ${squashY}) translate(-380 -740)`}>
      <defs>
        <pattern id={`${uid}-hatch`} width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(40)">
          <line x1="0" y1="0" x2="0" y2="9" stroke={INK} strokeWidth="1.4" opacity="0.32" />
        </pattern>
        <clipPath id={`${uid}-body`}>
          <path d={BODY} />
        </clipPath>
      </defs>

      {/* kaki + sepatu */}
      <g stroke={INK} strokeWidth={5} strokeLinejoin="round">
        <rect x={300} y={628} width={44} height={100} rx={12} fill={BLUE_DARK} />
        <rect x={416} y={628} width={44} height={100} rx={12} fill={BLUE_DARK} />
        <path d="M286 712 C286 698 300 692 322 692 C346 692 360 700 362 716 L362 738 L284 738 Z" fill={NAVY} />
        <path d="M400 712 C400 698 414 692 436 692 C460 692 474 700 476 716 L476 738 L398 738 Z" fill={NAVY} />
      </g>
      <line x1={290} y1={728} x2={358} y2={728} stroke="#f4efe2" strokeWidth={5} />
      <line x1={404} y1={728} x2={472} y2={728} stroke="#f4efe2" strokeWidth={5} />

      <Arm sx={246} sy={478} dir={-1} angle={-32 + armLeft} />
      <Arm sx={518} sy={430} dir={1} angle={-38 + armRight} />

      {/* antena */}
      <g transform={`rotate(${antenna} 382 334)`}>
        <path d="M382 332 C380 300 392 276 400 252" fill="none" stroke={INK} strokeWidth={6} strokeLinecap="round" />
        <circle cx={402} cy={236} r={20} fill="#e5484d" stroke={INK} strokeWidth={5} />
        <ellipse cx={395} cy={229} rx={6} ry={4} fill="#fff" opacity={0.85} />
      </g>

      {/* badan */}
      <path d={BODY} fill={BLUE} />
      <g clipPath={`url(#${uid}-body)`}>
        <path d={SHADE} fill={BLUE_DARK} />
        <path d={SHADE} fill={`url(#${uid}-hatch)`} />
      </g>
      <path d={BODY} fill="none" stroke={INK} strokeWidth={6} strokeLinejoin="round" />
      <path d="M256 378 C258 360 266 350 288 348" fill="none" stroke={BLUE_LIGHT} strokeWidth={7} strokeLinecap="round" />
      <path d="M252 404 L252 430" stroke={BLUE_LIGHT} strokeWidth={7} strokeLinecap="round" />

      {/* alis: naik sedikit saat mulut terbuka */}
      <g transform={`translate(0 ${-m * 6})`}>
        <path d="M280 384 C300 370 330 368 350 378" fill="none" stroke={INK} strokeWidth={7} strokeLinecap="round" />
        <path d="M410 378 C430 368 460 370 480 384" fill="none" stroke={INK} strokeWidth={7} strokeLinecap="round" />
      </g>

      <Eye cx={320} cy={452} blink={blink} lookX={lookX} lookY={lookY} id={`${uid}-eyeL`} />
      <Eye cx={440} cy={452} blink={blink} lookX={lookX} lookY={lookY} id={`${uid}-eyeR`} />
      <path d="M370 446 Q380 434 390 446" fill="none" stroke={INK} strokeWidth={9} strokeLinecap="round" />

      <ellipse cx={270} cy={540} rx={22} ry={12} fill="#f28a9a" opacity={0.55} />
      <ellipse cx={490} cy={540} rx={22} ry={12} fill="#f28a9a" opacity={0.55} />
      <path d={mouth} fill="#5a1f33" stroke={INK} strokeWidth={5} strokeLinejoin="round" />
      <path d={`M364 ${568 + m * 22} Q380 ${580 + m * 30} 396 ${568 + m * 22}`} fill="none" stroke="#e86a7e" strokeWidth={5 + m * 5} strokeLinecap="round" />

      {/* tanda pengenal */}
      <g transform="rotate(7 486 598)">
        <rect x={460} y={568} width={54} height={66} rx={6} fill="#fbfaf4" stroke={INK} strokeWidth={4} />
        <rect x={470} y={580} width={20} height={20} rx={3} fill={BLUE_LIGHT} stroke={INK} strokeWidth={2} />
        <line x1={470} y1={612} x2={504} y2={612} stroke={INK} strokeWidth={3} />
        <line x1={470} y1={622} x2={496} y2={622} stroke={INK} strokeWidth={3} />
        <rect x={478} y={560} width={18} height={12} rx={3} fill={NAVY} />
      </g>

      {/* headset CS */}
      {headset && (
        <g transform={`translate(0 ${headset.y})`} opacity={headset.opacity ?? 1}>
          <path d="M222 470 C212 250 548 250 538 470" fill="none" stroke={INK} strokeWidth={22} strokeLinecap="round" />
          <path d="M222 470 C212 250 548 250 538 470" fill="none" stroke={NAVY} strokeWidth={12} strokeLinecap="round" />
          <path d="M240 380 C252 334 290 312 330 306" fill="none" stroke="#6b7099" strokeWidth={4} strokeLinecap="round" />
          <rect x={200} y={436} width={40} height={78} rx={16} fill={NAVY} stroke={INK} strokeWidth={5} />
          <rect x={520} y={436} width={40} height={78} rx={16} fill={NAVY} stroke={INK} strokeWidth={5} />
          <path d="M222 506 C226 572 282 594 326 586" fill="none" stroke={INK} strokeWidth={7} strokeLinecap="round" />
          <ellipse cx={334} cy={585} rx={14} ry={10} fill={INK} />
          <ellipse cx={330} cy={582} rx={4} ry={3} fill="#6b7099" />
        </g>
      )}

      {/* topi toga */}
      {toga && (
        <g transform={`translate(0 ${toga.y})`}>
          <path d="M300 336 L300 312 Q380 296 460 312 L460 336 Q380 322 300 336 Z" fill={INK} />
          <path d="M240 300 L380 262 L520 300 L380 338 Z" fill={INK} stroke={INK} strokeWidth={5} strokeLinejoin="round" />
          <path d="M262 298 L380 268" stroke="#3a3846" strokeWidth={5} strokeLinecap="round" />
          <circle cx={380} cy={300} r={8} fill="#e2a53b" stroke={INK} strokeWidth={3} />
          <g transform={`rotate(${toga.tassel ?? 0} 380 300)`}>
            <path d="M380 300 L470 312 L472 372" fill="none" stroke="#e2a53b" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
            <path d="M464 368 L480 368 L476 392 L468 392 Z" fill="#e2a53b" stroke={INK} strokeWidth={3} />
          </g>
        </g>
      )}
    </g>
  );
};
