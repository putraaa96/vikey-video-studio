/**
 * Motion storyboard — murni & deterministik (tanpa Math.random/Date.now).
 * Input: intent `enter`/`actions` dari storyboard + frame + timing token.
 * Tidak ada transform bebas: hanya preset yang dikenal (katalog:
 * config/motion-presets.json). Hanya transform/opacity/clip-path inset (§4.3).
 *
 * Nilai default (durasi/jarak/easing) berasal dari kartu acuan
 * awesome-ai-motion — ditulis ulang di sini sebagai fungsi murni.
 */
export type TokenTimeFn = (tokenId: string, offsetMs?: number) => number;

type MotionSpec = { preset?: string; at?: { tokenId?: string; offsetMs?: number }; durationMs?: number; params?: Record<string, number>; target?: string };

export type WordMotion = { startFrame: number; gapFrames: number; durFrames: number; dist: number };

export type ElementPose = {
  opacity: number;
  dx: number;
  dy: number;
  scale: number;
  rot: number;
  /** rotasi X (perspectiveTilt), derajat */
  rotX: number;
  /** 0..1 = reveal clip-path dari atas ke bawah (maskReveal); null = tanpa mask */
  reveal: number | null;
  /** 0..1 progres hitung angka (countUp); null = bukan countUp */
  countProgress: number | null;
  /** 0..1 progres garis bawah kata beraksen (underlineDraw); null = tanpa */
  underline: number | null;
  /** 0..1 progres kilau (lightSweep); null = tanpa */
  sweep: number | null;
  /** gerak per kata judul (wordStagger); null = tanpa */
  words: WordMotion | null;
  /** true = caption memakai pop per kata sesuai wordTimings (wordPop) */
  wordPop: boolean;
  /** progres 0..1 aksi bertarget bagian elemen (mis. `ticks` pada bubble chat); kosong = tanpa aksi */
  parts: Record<string, number>;
  startFrame: number;
  durFrames: number;
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const expoOut = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
const cubicOut = (t: number) => 1 - Math.pow(1 - t, 3);
const quadOut = (t: number) => 1 - (1 - t) * (1 - t);
const power1InOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const backOut = (t: number) => { const c = 1.70158; const x = t - 1; return 1 + (c + 1) * x * x * x + c * x * x; };

const toFrames = (ms: number, fps: number) => Math.round((ms / 1000) * fps);

/** Preset yang memiliki implementasi di sini — dicek tes katalog. */
export const IMPLEMENTED_PRESETS = [
  "none", "fade", "slideFromBottom", "slideFromLeft", "slideFromRight", "tiltSettle", "drawLine", "stampHit", "popIn",
  "pulse", "press", "glow", "alignLock", "shake",
  "stagger", "maskReveal", "wordStagger", "underlineDraw", "lightSweep", "perspectiveTilt", "countUp", "wordPop",
  // Scene Composer: exit/moveTo = transform elemen utuh (di sini); sisanya = progres bagian (`target`) yang digambar Prop.tsx
  "exit", "moveTo", "strike", "rise", "fall", "countTo", "tick", "skip", "send", "unread", "reply", "typing", "offline",
  "check", "fill", "empty", "stampOn", "mood",
] as const;

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const travelOf = (element: Record<string, unknown>) => ((element.resolved ?? {}) as { travel?: { dx: number; dy: number } }).travel ?? { dx: 0, dy: 0 };

/** Pose elemen pada `frame`. `settled` = pose akhir (still/moodboard). */
export function elementPose(element: Record<string, unknown>, frame: number, fps: number, tokenMs: TokenTimeFn, settled = false): ElementPose {
  const enter = (element.enter ?? {}) as MotionSpec;
  const startFrame = enter.at?.tokenId ? toFrames(tokenMs(enter.at.tokenId, enter.at.offsetMs ?? 0), fps) : 0;
  const preset = enter.preset ?? "fade";
  const p = enter.params ?? {};
  const defaultDur = preset === "maskReveal" ? 1050 : preset === "countUp" ? 1650 : preset === "stagger" ? 550 : 450;
  const durFrames = Math.max(1, toFrames(enter.durationMs ?? defaultDur, fps));
  const pose: ElementPose = {
    opacity: 1, dx: 0, dy: 0, scale: 1, rot: 0, rotX: 0, reveal: null, countProgress: null, underline: null, sweep: null,
    words: null, wordPop: false, parts: {}, startFrame, durFrames,
  };

  const actions = (Array.isArray(element.actions) ? element.actions : []) as MotionSpec[];
  // Indikator yang berlaku juga pada pose akhir (moodboard menampilkan hasil jadi).
  const hasAction = (name: string) => actions.some((a) => a.preset === name && !a.target);
  if (settled) {
    for (const a of actions) if (a.target) pose.parts[a.target] = 1;
    if (preset === "countUp") pose.countProgress = 1;
    if (hasAction("underlineDraw")) pose.underline = 1;
    // pose akhir: benda yang diganti/menghilang tidak tampil; benda yang berpindah sudah di tujuan
    if (hasAction("exit")) pose.opacity = 0;
    if (hasAction("moveTo")) { const tr = travelOf(element); pose.dx = tr.dx; pose.dy = tr.dy; }
    return pose;
  }

  const t = clamp01((frame - startFrame) / durFrames);
  const e = expoOut(t);
  const visible = frame >= startFrame;
  switch (preset) {
    case "none": break;
    case "fade": pose.opacity = e; break;
    case "slideFromBottom": pose.opacity = visible ? Math.min(1, t * 3) : 0; pose.dy = (1 - e) * (p.fromY ?? 60); break;
    case "slideFromLeft": pose.opacity = visible ? Math.min(1, t * 3) : 0; pose.dx = -(1 - e) * (p.fromX ?? 160); break;
    case "slideFromRight": pose.opacity = visible ? Math.min(1, t * 3) : 0; pose.dx = (1 - e) * (p.fromX ?? 160); break;
    case "tiltSettle": pose.opacity = visible ? Math.min(1, t * 3) : 0; pose.dy = (1 - e) * (p.fromY ?? 40); pose.rot = (1 - e) * (p.tiltDeg ?? 3); break;
    case "popIn": pose.opacity = visible ? Math.min(1, t * 4) : 0; pose.scale = 0.6 + 0.4 * backOut(t); break;
    case "stampHit": {
      pose.opacity = visible ? Math.min(1, t * 6) : 0;
      pose.scale = 1 + 0.7 * (1 - expoOut(Math.min(1, t * 2.2)));
      // getar kecil setelah menghantam
      const s = clamp01((t - 0.45) / 0.55);
      pose.dx = Math.sin(s * 18) * 8 * (1 - s);
      break;
    }
    case "alignLock": pose.opacity = visible ? Math.min(1, t * 3) : 0; pose.dx = (1 - e) * (p.fromX ?? 60); pose.rot = (1 - e) * (p.tiltDeg ?? 2); break;
    case "drawLine": pose.opacity = visible ? 1 : 0; break; // gambar dikerjakan konektor sendiri
    case "pulse": case "press": case "glow": case "shake": pose.opacity = visible ? 1 : 0; break;
    // — preset baru (Fase 5, katalog motion-presets.json) —
    case "stagger": // jeda antar saudara diatur pola lewat at.offsetMs; kartu acuan: 24px, power3.out
      pose.opacity = visible ? Math.min(1, t * 3) : 0; pose.dy = (1 - cubicOut(t)) * (p.fromY ?? 24); break;
    case "maskReveal": { // kartu acuan: mask-reveal 1050ms power3.out
      const r = cubicOut(t);
      pose.opacity = visible ? 1 : 0; pose.reveal = visible ? r : 0; pose.dy = (1 - r) * (p.fromY ?? 14); break;
    }
    case "wordStagger": // kartu acuan: char-stagger, per KATA: jeda 90ms, naik 32px, 620ms
      pose.opacity = visible ? 1 : 0;
      pose.words = { startFrame, gapFrames: Math.max(1, toFrames(p.gapMs ?? 90, fps)), durFrames: Math.max(1, toFrames(p.wordDurMs ?? 620, fps)), dist: p.fromY ?? 32 };
      break;
    case "perspectiveTilt": // kartu acuan: perspective-tilt, versi ringan untuk kartu (8–14°)
      pose.opacity = visible ? Math.min(1, t * 3) : 0; pose.rotX = (1 - cubicOut(t)) * (p.tiltX ?? 12); pose.dy = (1 - cubicOut(t)) * 20; break;
    case "countUp": // kartu acuan: count-up 1650ms power2.out
      pose.opacity = visible ? Math.min(1, t * 6) : 0; pose.countProgress = quadOut(t); break;
    default: pose.opacity = e;
  }

  // Aksi tambahan setelah masuk (tanpa target = elemen utuh; bagian bernama ditangani komponen).
  for (const raw of actions) {
    const a0 = raw.at?.tokenId ? toFrames(tokenMs(raw.at.tokenId, raw.at.offsetMs ?? 0), fps) : startFrame + durFrames;
    const defaultActionMs = raw.preset === "underlineDraw" ? 1350 : raw.preset === "lightSweep" ? 1500 : 450;
    const d = Math.max(1, toFrames(raw.durationMs ?? defaultActionMs, fps));
    const u = clamp01((frame - a0) / d);
    // tick = waktu berjalan rata (linear); bagian lain melambat di akhir
    if (raw.target) { pose.parts[raw.target] = frame < a0 ? 0 : raw.preset === "tick" ? u : cubicOut(u); continue; }
    // exit/moveTo bertahan setelah selesai (benda tetap hilang / tetap di tujuan)
    if (raw.preset === "exit") { if (frame >= a0) { pose.opacity *= 1 - u; pose.scale *= 1 - 0.12 * u; } continue; }
    if (raw.preset === "moveTo") {
      if (frame >= a0) { const tr = travelOf(element); const k = easeInOut(u); pose.dx += tr.dx * k; pose.dy += tr.dy * k - Math.sin(u * Math.PI) * 46; }
      continue;
    }
    if (raw.preset === "wordPop") { pose.wordPop = true; continue; }
    if (raw.preset === "underlineDraw") { pose.underline = frame < a0 ? 0 : u; continue; } // linear, kartu acuan ease none
    if (raw.preset === "lightSweep") { pose.sweep = frame < a0 || u >= 1 ? null : power1InOut(u); continue; }
    if (frame < a0 || u >= 1) continue;
    switch (raw.preset) {
      case "pulse": pose.scale *= 1 + 0.06 * Math.sin(u * Math.PI); break;
      case "press": pose.scale *= 1 - 0.06 * Math.sin(u * Math.PI); break;
      case "shake": pose.dx += Math.sin(u * 24) * 8 * (1 - u); break;
      case "popIn": pose.scale *= 0.85 + 0.15 * backOut(u); break;
      case "glow": pose.scale *= 1 + 0.03 * Math.sin(u * Math.PI); break; // "menyala" = angkat halus (tanpa filter, §4.3)
      default: break;
    }
  }
  return pose;
}

/** Peta tokenId → ms relatif awal beat, dari word timings scene (indeks token = urutan kata). */
export function makeTokenTime(startTokenId: string | undefined, words: Array<{ startMs: number }> | undefined, fallbackWordMs = 350): TokenTimeFn {
  const base = Number(String(startTokenId ?? "").split(":t")[1] ?? 0);
  return (tokenId, offsetMs = 0) => {
    const idx = Number(tokenId.split(":t")[1] ?? base) - base;
    const w = words?.[Math.max(0, idx)];
    return Math.max(0, (w ? w.startMs : Math.max(0, idx) * fallbackWordMs) + offsetMs);
  };
}

/** Pop per kata caption (wordPop): 0.9→1.04→1 dalam ~160 ms (dipersempit agar kata tetangga tidak bertabrakan); kata belum diucapkan redup. */
export function wordPopStyle(frame: number, fps: number, startMs: number | undefined): { opacity: number; scale: number } {
  if (startMs == null) return { opacity: 1, scale: 1 };
  const start = toFrames(startMs, fps);
  if (frame < start) return { opacity: 0.3, scale: 1 };
  const u = clamp01((frame - start) / Math.max(1, toFrames(160, fps)));
  const scale = u < 0.6 ? 0.9 + (1.04 - 0.9) * (u / 0.6) : 1.04 - 0.04 * ((u - 0.6) / 0.4);
  return { opacity: 1, scale };
}
