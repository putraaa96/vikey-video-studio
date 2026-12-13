import type { Rect } from "./camera.js";

/** Perkiraan ukuran label callout (font display 34px, padding 10/18). Murni; diuji. */
export function calloutLabelSize(text: string): { w: number; h: number } {
  return { w: Math.round(text.length * 34 * 0.56 + 36), h: 54 };
}

const overlap = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const GAP = 8;

/** Posisi mentah tiap kandidat: atas-kiri, bawah-kiri, atas-kanan, bawah-kanan, di dalam sorotan (terakhir). */
function candidates(box: Rect, label: { w: number; h: number }): Array<{ left: number; top: number }> {
  return [
    { left: box.x, top: box.y - GAP - label.h },
    { left: box.x, top: box.y + box.h + GAP },
    { left: box.x + box.w - label.w, top: box.y - GAP - label.h },
    { left: box.x + box.w - label.w, top: box.y + box.h + GAP },
    { left: box.x + GAP, top: box.y + GAP },
  ];
}

/** Posisi kandidat `index` pada kotak sorotan saat ini, dijepit ke viewport. Murni; dipanggil tiap frame. */
export function positionCallout(index: number, box: Rect, label: { w: number; h: number }, viewport: { w: number; h: number }): { left: number; top: number } {
  const c = candidates(box, label)[index] ?? candidates(box, label)[0];
  return {
    left: Math.max(0, Math.min(c.left, Math.max(0, viewport.w - label.w))),
    top: Math.max(6, Math.min(c.top, Math.max(6, viewport.h - label.h - 6))),
  };
}

/**
 * Pilih SISI label (indeks kandidat) sekali, pada pose kamera akhir, supaya label tidak berpindah-pindah
 * ketika kamera bergerak. Skor = luas label yang menimpa region LAIN (proksi isi layar yang tidak boleh
 * tertutup) + separuh luas yang menimpa sorotannya sendiri + penalti geser karena kepotong tepi.
 * Seri → urutan preferensi (atas-kiri dulu).
 */
export function chooseCalloutSide(box: Rect, label: { w: number; h: number }, viewport: { w: number; h: number }, obstacles: Rect[]): number {
  let best = 0;
  let bestScore = Infinity;
  candidates(box, label).forEach((c, i) => {
    const p = positionCallout(i, box, label, viewport);
    const rect: Rect = { x: p.left, y: p.top, w: label.w, h: label.h };
    const shift = Math.abs(p.left - c.left) + Math.abs(p.top - c.top);
    const score = obstacles.reduce((s, o) => s + overlap(rect, o), 0) + 0.5 * overlap(rect, box) + shift * 60 + i;
    if (score < bestScore) { bestScore = score; best = i; }
  });
  return best;
}
