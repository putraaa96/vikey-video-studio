import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { SAFE_AREA } from "./safe-area";

// ---------------------------------------------------------------------------
// PROMPT-v2 Fase 2 — MascotSlot (§4.4): SLOT posisi maskot di dalam safe
// area, bukan maskotnya. Karakter (DefaultMascot / aset PNG pemilik) baru
// masuk di Fase 3 lewat remotion/src/mascot/.
//
// Prioritas sumber (§4.4): aset pemilik > DefaultMascot > off. Slot ini:
// - visible=false (mascot off) atau tanpa children -> tidak merender apa pun,
//   layout tetap rapi karena slot TIDAK menempati alur utama (absolute).
// - Selalu di dalam safe area: tidak pernah menutupi zona subtitle/konten.
// ---------------------------------------------------------------------------

export type MascotPosition = "bottom-left" | "bottom-right" | "bottom-center";

export const MascotSlot: React.FC<{
  position?: MascotPosition;
  /** Ukuran desain (px) sisi kotak maskot. */
  size?: number;
  visible?: boolean;
  children?: React.ReactNode;
}> = ({ position = "bottom-right", size = 300, visible = true, children }) => {
  const frame = useCurrentFrame();
  if (!visible || !children) return null;

  // Masuk murah: geser kecil + fade (transform/opacity saja, §4.3).
  const appear = interpolate(frame, [4, 16], [0, 1], { extrapolateRight: "clamp", extrapolateLeft: "clamp" });
  const offsetX = position === "bottom-left" ? -24 : 24;

  const posStyle: React.CSSProperties =
    position === "bottom-center"
      ? { left: "50%", transform: `translateX(-50%) translateY(${(1 - appear) * 12}px)` }
      : position === "bottom-left"
        ? { left: SAFE_AREA.side, transform: `translateX(${offsetX * (1 - appear)}px)` }
        : { right: SAFE_AREA.side, transform: `translateX(${-offsetX * (1 - appear)}px)` };

  return (
    <div
      style={{
        position: "absolute",
        bottom: SAFE_AREA.bottom,
        width: size,
        height: size,
        opacity: appear,
        ...posStyle,
      }}
    >
      {children}
    </div>
  );
};
