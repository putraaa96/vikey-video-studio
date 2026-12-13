/**
 * Kamera layar (zoom/pan ke area aset) — murni & deterministik.
 * Koordinat dalam piksel ASET; viewport = area tampil di dalam bingkai perangkat.
 */
export type Rect = { x: number; y: number; w: number; h: number };
export type CamKey = { atMs: number; rect: Rect; /** pengali zoom relatif fit-lebar (kosong = otomatis) */ scale?: number };
export type CamState = { scale: number; tx: number; ty: number };

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const CAMERA_MAX_ZOOM = 2.6;

/** Keadaan awal: seluruh aset terlihat (fit-lebar), dipusatkan secara vertikal. */
export function baseState(viewport: { w: number; h: number }, asset: { w: number; h: number }): CamState {
  const s = viewport.w / asset.w;
  return { scale: s, tx: 0, ty: Math.max(0, (viewport.h - asset.h * s) / 2) };
}

/** Keadaan kamera saat memfokus `rect`: tampil penuh dengan margin 12%, tanpa tepi kosong. */
export function focusState(rect: Rect, viewport: { w: number; h: number }, asset: { w: number; h: number }, scale?: number): CamState {
  const s0 = viewport.w / asset.w;
  const fit = Math.min(viewport.w / (rect.w * 1.24), viewport.h / (rect.h * 1.24));
  const s = scale ? s0 * scale : Math.min(Math.max(fit, s0), s0 * CAMERA_MAX_ZOOM);
  const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
  const place = (center: number, view: number, size: number) => {
    const full = size * s;
    if (full <= view) return (view - full) / 2; // aset lebih kecil dari viewport: pusatkan
    return Math.min(0, Math.max(view - full, view / 2 - center * s));
  };
  return { scale: s, tx: place(cx, viewport.w, asset.w), ty: place(cy, viewport.h, asset.h) };
}

/** Transform kamera pada waktu `nowMs`; kunci diurutkan menurut atMs, transisi `moveMs` ms. */
export function cameraAt(nowMs: number, keys: CamKey[], viewport: { w: number; h: number }, asset: { w: number; h: number }, moveMs = 750): CamState {
  let cur = baseState(viewport, asset);
  const ordered = [...keys].sort((a, b) => a.atMs - b.atMs);
  for (const k of ordered) {
    if (nowMs < k.atMs) break;
    const target = focusState(k.rect, viewport, asset, k.scale);
    const u = Math.min(1, Math.max(0, (nowMs - k.atMs) / moveMs));
    if (u >= 1) { cur = target; continue; }
    const e = easeInOut(u);
    return { scale: cur.scale + (target.scale - cur.scale) * e, tx: cur.tx + (target.tx - cur.tx) * e, ty: cur.ty + (target.ty - cur.ty) * e };
  }
  return cur;
}

/** Proyeksikan rect aset ke koordinat viewport pada keadaan kamera `st`. */
export function project(rect: Rect, st: CamState): Rect {
  return { x: rect.x * st.scale + st.tx, y: rect.y * st.scale + st.ty, w: rect.w * st.scale, h: rect.h * st.scale };
}

/** Geometri bingkai perangkat: kotak viewport (relatif kotak elemen) + total tinggi. */
export const DEVICE_CHROME: Record<string, { top: number; bottom: number; side: number }> = {
  browser: { top: 62, bottom: 12, side: 12 },
  phone: { top: 40, bottom: 40, side: 18 },
  laptop: { top: 22, bottom: 40, side: 22 },
  none: { top: 10, bottom: 10, side: 10 },
};

export function frameGeometry(device: string, availableWidth: number, asset: { w: number; h: number }, maxHeight: number): { width: number; height: number; inner: Rect } {
  const c = DEVICE_CHROME[device] ?? DEVICE_CHROME.none;
  let width = availableWidth;
  let innerW = width - 2 * c.side;
  // aset lebar (landscape) di kanvas vertikal: viewport minimal 0,85 × lebar agar zoom punya ruang
  let innerH = Math.max(Math.round((innerW * asset.h) / asset.w), Math.round(innerW * 0.85));
  if (innerH + c.top + c.bottom > maxHeight) {
    innerH = Math.max(120, maxHeight - c.top - c.bottom);
    // aset potret menyempit mengikuti rasio; aset lebar tetap selebar tersedia (kamera yang memotong)
    innerW = Math.min(innerW, Math.round((innerH * asset.w) / asset.h));
    width = innerW + 2 * c.side;
  }
  return { width, height: innerH + c.top + c.bottom, inner: { x: c.side, y: c.top, w: innerW, h: innerH } };
}
