/**
 * Kursor + klik pada elemen `screen`: fungsi murni dari waktu + titik sasaran (callout).
 * Posisi dalam koordinat ASET; pemanggil memproyeksikannya dengan kamera saat itu sehingga
 * kursor tetap menempel pada isi gambar ketika kamera zoom/pan.
 */
export type CursorTarget = { atMs: number; x: number; y: number };
export type CursorPose = {
  x: number;
  y: number;
  opacity: number;
  /** 0.86..1: kursor sedikit "menekan" saat klik */
  press: number;
  /** 0..1 progres gelombang klik; null = tidak sedang klik */
  ripple: number | null;
};

export const CURSOR_APPROACH_MS = 480;
export const CURSOR_FADE_IN_MS = 220;
export const CURSOR_RIPPLE_MS = 460;
const PRESS_MS = 180;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOut = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);

/**
 * @param nowMs     waktu relatif awal beat
 * @param targets   sasaran terurut waktu (pusat region callout, koordinat aset)
 * @param asset     ukuran aset, untuk titik awal kursor (masuk dari kanan-bawah target pertama)
 * @param settled   true = pose akhir (still/moodboard): kursor di sasaran terakhir, tanpa gelombang
 */
export function cursorAt(nowMs: number, targets: CursorTarget[], asset: { w: number; h: number }, settled = false): CursorPose | null {
  if (targets.length === 0) return null;
  const ts = [...targets].sort((a, b) => a.atMs - b.atMs);
  if (settled) {
    const l = ts[ts.length - 1];
    return { x: l.x, y: l.y, opacity: 1, press: 1, ripple: null };
  }
  // awal gerak tiap sasaran: APPROACH sebelum cue, tetapi tidak sebelum 120 ms setelah klik sebelumnya
  const starts = ts.map((t, i) => {
    const lead = i === 0 ? CURSOR_APPROACH_MS + CURSOR_FADE_IN_MS : CURSOR_APPROACH_MS;
    const floor = i === 0 ? -Infinity : ts[i - 1].atMs + 120;
    return Math.min(t.atMs, Math.max(t.atMs - lead, floor));
  });
  if (nowMs < starts[0]) return null;
  const first = ts[0];
  const from0 = { x: Math.min(asset.w, first.x + asset.w * 0.18), y: Math.min(asset.h, first.y + asset.h * 0.12) };

  // segmen aktif = sasaran terakhir yang awal geraknya sudah lewat
  let i = 0;
  for (let k = 0; k < ts.length; k++) if (nowMs >= starts[k]) i = k;
  const t = ts[i];
  const prev = i === 0 ? from0 : { x: ts[i - 1].x, y: ts[i - 1].y };
  const moveStart = i === 0 ? t.atMs - CURSOR_APPROACH_MS : starts[i];
  const moveEnd = t.atMs;
  const p = moveEnd > moveStart ? easeOut((nowMs - moveStart) / (moveEnd - moveStart)) : 1;
  const x = nowMs < moveStart ? prev.x : prev.x + (t.x - prev.x) * p;
  const y = nowMs < moveStart ? prev.y : prev.y + (t.y - prev.y) * p;
  const opacity = i === 0 ? clamp01((nowMs - starts[0]) / CURSOR_FADE_IN_MS) : 1;
  const since = nowMs - t.atMs;
  const press = since >= 0 && since < PRESS_MS ? 1 - 0.14 * Math.sin((since / PRESS_MS) * Math.PI) : 1;
  const ripple = since >= 0 && since < CURSOR_RIPPLE_MS ? since / CURSOR_RIPPLE_MS : null;
  return { x, y, opacity, press, ripple };
}
