import type { MotionTemplateId } from "../templates/schema";
import { SAFE_AREA, safeAreaBox } from "./safe-area";

// ---------------------------------------------------------------------------
// PROMPT-v2 Fase 3 — geometri LAYOUT (§4.4): posisi maskot per template +
// kotak konten utama per template + zona subtitle. Semua nilai dalam px desain
// 1080x1920. Modul MURNI (tanpa React/remotion) supaya bisa diuji langsung
// dari backend (scripts/test-mascot-layout.ts) dan dipakai komponen — satu
// sumber kebenaran: yang diuji BENAR-BENAR yang dirender.
//
// Aturan: maskot tidak pernah menutupi teks/subtitle — box maskot selalu di
// dalam safe area, tidak beririsan dengan kotak konten utama template dan
// tidak menyentuh zona subtitle (di bawah safe area).
// ---------------------------------------------------------------------------

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type MascotPosition = "bottom-left" | "bottom-right" | "bottom-center";

export const CANVAS = { width: 1080, height: 1920 } as const;

/** Zona subtitle karaoke FFmpeg: DI BAWAH safe area (380px terbawah). */
export function subtitleZone(width = CANVAS.width, height = CANVAS.height): Rect {
  return { left: 0, top: height - SAFE_AREA.bottom, right: width, bottom: height };
}

/** Posisi + ukuran maskot per template — di dalam safe area semuanya. */
export const MASCOT_LAYOUT: Record<MotionTemplateId, { position: MascotPosition; size: number }> = {
  kinetic_text: { position: "bottom-right", size: 290 },
  phone_mock: { position: "bottom-right", size: 300 },
  ui_cards: { position: "bottom-right", size: 270 },
  checklist: { position: "bottom-left", size: 280 },
  cta_card: { position: "bottom-right", size: 280 },
  // Template opsional (belum dirender di registry, Fase 3) — nilai aman.
  before_after: { position: "bottom-right", size: 280 },
  stat_counter: { position: "bottom-right", size: 280 },
};

/** Box maskot di kanvas untuk satu posisi/ukuran (geometry = MascotSlot). */
export function mascotBox(position: MascotPosition, size: number, width = CANVAS.width, height = CANVAS.height): Rect {
  const bottom = height - SAFE_AREA.bottom;
  const top = bottom - size;
  if (position === "bottom-center") {
    const left = Math.round((width - size) / 2);
    return { left, top, right: left + size, bottom };
  }
  if (position === "bottom-left") {
    return { left: SAFE_AREA.side, top, right: SAFE_AREA.side + size, bottom };
  }
  return { left: width - SAFE_AREA.side - size, top, right: width - SAFE_AREA.side, bottom };
}

/** Box maskot final untuk sebuah template. */
export function mascotBoxForTemplate(template: MotionTemplateId): Rect {
  const l = MASCOT_LAYOUT[template];
  return mascotBox(l.position, l.size);
}

/**
 * Kotak konten utama tiap template (bagian ber-teks yang TIDAK boleh
 * ditimpa maskot). Nilai = geometri yang benar-benar dipakai komponen
 * template (impor konstanta yang sama, bukan tebakan).
 */
export const CONTENT_BOXES: Record<MotionTemplateId, Rect> = {
  // KineticText: teks tengah, maxWidth 92% dari safe area, band vertikal tengah.
  kinetic_text: { left: 64, top: 660, right: 1016, bottom: 1190 },
  // PhoneMock: bingkai HP 560x1010 di tengah-kiri (layar + header + rows).
  phone_mock: { left: 96, top: 400, right: 656, bottom: 1410 },
  // UiCards: kolom kartu selebar safe area, berhenti di atas area maskot.
  ui_cards: { left: 64, top: 430, right: 1016, bottom: 1240 },
  // Checklist: kartu daftar di tengah (maks 5 item + tombol simpan).
  checklist: { left: 120, top: 400, right: 960, bottom: 1240 },
  // CtaCard: kolom wordmark/tagline/poin/tombol, agak sempit di kanan.
  cta_card: { left: 100, top: 430, right: 950, bottom: 1230 },
  // Template opsional: belum dirender — nilai konservatif sama dengan cta.
  before_after: { left: 100, top: 430, right: 950, bottom: 1230 },
  stat_counter: { left: 100, top: 430, right: 950, bottom: 1230 },
};

function intersects(a: Rect, b: Rect): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

function inside(outer: Rect, inner: Rect): boolean {
  return (
    inner.left >= outer.left &&
    inner.right <= outer.right &&
    inner.top >= outer.top &&
    inner.bottom <= outer.bottom
  );
}

export interface LayoutCheckResult {
  template: MotionTemplateId;
  mascot: Rect;
  content: Rect;
  withinSafeArea: boolean;
  overlapsContent: boolean;
  overlapsSubtitle: boolean;
}

/** Pemeriksaan lengkap satu template — dipakai test gerbang Fase 3. */
export function checkMascotLayout(template: MotionTemplateId): LayoutCheckResult {
  const mascot = mascotBoxForTemplate(template);
  const content = CONTENT_BOXES[template];
  const safe = safeAreaBox(CANVAS.width, CANVAS.height);
  const safeRect: Rect = { left: safe.left, top: safe.top, right: safe.right, bottom: safe.bottom };
  return {
    template,
    mascot,
    content,
    withinSafeArea: inside(safeRect, mascot),
    overlapsContent: intersects(mascot, content),
    overlapsSubtitle: intersects(mascot, subtitleZone()),
  };
}

export function checkAllMascotLayouts(templates: MotionTemplateId[]): LayoutCheckResult[] {
  return templates.map(checkMascotLayout);
}
