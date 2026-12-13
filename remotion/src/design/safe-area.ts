import type { CSSProperties } from "react";

// ---------------------------------------------------------------------------
// PROMPT-v2 Fase 2 — safe area kanvas 9:16 (§4.4). Nilai dalam px desain
// 1080x1920: jangan diubah per template; ubah KONSTANTA ini bila perlu
// tuning setelah cek di HP nyata. Mode draft (scale 0.5) mengecilkan seluruh
// render sehingga nilai desain tetap berlaku.
// ---------------------------------------------------------------------------

export const SAFE_AREA = {
  /** Margin atas: UI platform (status bar, judul akun). */
  top: 250,
  /** Margin bawah: UI platform (caption, tombol like/share). */
  bottom: 380,
  /** Margin kiri/kanan. */
  side: 64,
} as const;

export interface SafeAreaBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

export function safeAreaBox(width = 1080, height = 1920): SafeAreaBox {
  const left = SAFE_AREA.side;
  const top = SAFE_AREA.top;
  return {
    left,
    top,
    right: width - SAFE_AREA.side,
    bottom: height - SAFE_AREA.bottom,
    width: width - SAFE_AREA.side * 2,
    height: height - SAFE_AREA.top - SAFE_AREA.bottom,
  };
}

/** AbsoluteFill yang isinya DIJAMIN berada di dalam safe area. */
export function safeAreaInsetStyle(width = 1080, height = 1920): CSSProperties {
  const b = safeAreaBox(width, height);
  return {
    position: "absolute",
    left: b.left,
    right: width - b.right,
    top: b.top,
    bottom: SAFE_AREA.bottom,
  };
}
