import { childLogger } from "../../core/logger/index.js";
import type { TimelineScene } from "../timeline/index.js";
import { cueStart } from "../timeline/cues.js";

const log = childLogger("ass");

/**
 * ASS subtitle/card generator (scene-relative timing; the file is burned over
 * one scene's strip). Everything is plain libass: no Remotion/Chromium.
 *
 * Font: "DejaVu Sans" Bold — installed system-wide in the worker images
 * (fonts-dejavu-core), full Indonesian Latin coverage. No font bundling or
 * downloads needed; libass falls back gracefully if absent on other hosts.
 */

export interface VideoPalette {
  bg0: string; // dark gradient start (#rrggbb)
  bg1: string; // dark gradient end
  accent: string; // accent color for highlights/keywords
}

const PALETTES: VideoPalette[] = [
  { bg0: "#0f2027", bg1: "#2c5364", accent: "#ffd166" },
  { bg0: "#1a1a2e", bg1: "#16213e", accent: "#4cc9f0" },
  { bg0: "#0f0c29", bg1: "#302b63", accent: "#f72585" },
  { bg0: "#141e30", bg1: "#243b55", accent: "#90e0ef" },
];

/** Deterministic palette per job id so every clip in one video looks uniform. */
export function paletteForJob(jobId: string): VideoPalette {
  let h = 0;
  for (let i = 0; i < jobId.length; i++) h = (Math.imul(31, h) + jobId.charCodeAt(i)) | 0;
  return PALETTES[Math.abs(h) % PALETTES.length];
}

/** &HAABBGGRR from "#rrggbb" (ASS is BGR-ordered, fully opaque). */
function assColor(hex: string): string {
  const r = hex.slice(1, 3);
  const g = hex.slice(3, 5);
  const b = hex.slice(5, 7);
  return `&H00${b}${g}${r}`.toUpperCase();
}

export function assTime(seconds: number): string {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const cs = Math.floor((s - Math.floor(s)) * 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function clean(text: string): string {
  return (text ?? "")
    .replace(/[{}]/g, "")
    .replace(/\\/g, "＼")
    .replace(/\r?\n/g, " ")
    .trim();
}

/* Tahap E: gaya subtitle dari preset (tanpa preset = nilai lama persis). */
export interface SubtitleStyle {
  fontSizeScale?: number;
  position?: "bottom" | "top";
}

const KARAOKE_BASE_FONTSIZE = 64;
const KARAOKE_POS_BOTTOM_Y = 1344;
const KARAOKE_POS_TOP_Y = 400;

export function karaokeFontsize(style?: SubtitleStyle): number {
  const scale = style?.fontSizeScale ?? 1;
  return Math.round(KARAOKE_BASE_FONTSIZE * scale);
}

export function karaokePosition(style?: SubtitleStyle): string {
  const y = style?.position === "top" ? KARAOKE_POS_TOP_Y : KARAOKE_POS_BOTTOM_Y;
  return `\\an2\\pos(540, ${y})`;
}

const HEADER = (w: number, h: number, pal: VideoPalette, style?: SubtitleStyle) => `[Script Info]
; Vikey Video Studio v2 - generated per-scene overlay
ScriptType: v4.00+
PlayResX: ${w}
PlayResY: ${h}
WrapStyle: 0
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Karaoke,DejaVu Sans,${karaokeFontsize(style)},${assColor(pal.accent)},&H00FFFFFF,&H00000000,&H96000000,-1,0,0,0,100,100,0,0,1,4,2,2,100,100,520,1
Style: HookTitle,DejaVu Sans,96,&H00FFFFFF,&H00FFFFFF,&H00000000,&H96000000,-1,0,0,0,100,100,1,0,1,5,3,8,90,90,150,1
Style: CardBig,DejaVu Sans,170,${assColor(pal.accent)},&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,5,3,8,90,90,600,1
Style: CardLabel,DejaVu Sans,54,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,3,2,8,120,120,940,1
Style: CardText,DejaVu Sans,86,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,4,3,8,100,100,640,1
Style: CardItem,DejaVu Sans,64,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,3,2,4,130,130,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

/** Group karaoke words into caption events of 3-5 words (max 2 lines). */
export function groupKaraokeWords<T extends { startMs: number; endMs: number; word: string }>(
  words: T[],
  minWords = 3,
  maxWords = 5,
): T[][] {
  const groups: T[][] = [];
  let cur: T[] = [];
  for (let i = 0; i < words.length; i++) {
    cur.push(words[i]);
    const endsSentence = /[.!?]$/.test(words[i].word);
    const nextGap = i + 1 < words.length ? words[i + 1].startMs - words[i].endMs : Infinity;
    if (cur.length >= maxWords || (cur.length >= minWords && (endsSentence || nextGap > 700))) {
      groups.push(cur);
      cur = [];
    }
  }
  if (cur.length > 0) {
    if (cur.length < 2 && groups.length > 0) {
      groups[groups.length - 1].push(...cur); // avoid a 1-word orphan line
    } else {
      groups.push(cur);
    }
  }
  return groups;
}

function karaokeEvents(scene: TimelineScene, style?: SubtitleStyle): string[] {
  // Build raw groups, then MERGE any pair that would overlap in time (a
  // hanging/shifted line can never be shown side-by-side: libass gets ONE
  // karaoke event instead) and CLAMP ends so End(A) <= Start(B) always.
  const raw = groupKaraokeWords(scene.wordTimings).map((g) => ({
    words: g,
    startMs: g[0].startMs,
    endMs: g[g.length - 1].endMs,
  }));
  const groups: typeof raw = [];
  for (const g of raw) {
    const prev = groups[groups.length - 1];
    if (prev && g.startMs < prev.endMs) {
      prev.words.push(...g.words);
      prev.endMs = Math.max(prev.endMs, g.endMs);
    } else {
      groups.push({ ...g, words: [...g.words] });
    }
  }
  for (let i = 0; i < groups.length; i++) {
    if (i + 1 < groups.length) {
      groups[i].endMs = Math.min(groups[i].endMs, groups[i + 1].startMs - 1);
    }
    groups[i].endMs = Math.max(groups[i].endMs, groups[i].startMs + 1);
  }

  const events: string[] = [];
  // Explicit position: bottom-center anchor at ~70% height (1080x1920), or
  // preset "top". Positioned events bypass libass collision handling, so
  // nothing ever gets auto-shifted.
  const POS = karaokePosition(style);
  for (const g of groups) {
    const startS = g.startMs / 1000;
    const endS = Math.max(startS + 0.25, g.endMs / 1000);
    const parts = g.words.map((w) => {
      const cs = Math.max(1, Math.round((w.endMs - w.startMs) / 10));
      return `{\\kf${cs}}${clean(w.word)}`;
    });
    // Split long groups across 2 lines (max 2 lines per event).
    let text: string;
    if (parts.length > 5) {
      const mid = Math.ceil(parts.length / 2);
      text = parts.slice(0, mid).join(" ") + "\\N" + parts.slice(mid).join(" ");
    } else {
      text = parts.join(" ");
    }
    events.push(
      `Dialogue: 0,${assTime(startS)},${assTime(endS)},Karaoke,,0,0,0,,{${POS}\\fad(50,50)}${text}`,
    );
  }
  return events;
}

/**
 * Hook title: only the first <=3s of scene 0, top area, its OWN style
 * (never the Karaoke style), no karaoke tags, higher layer (2) so it sits
 * above card backgrounds. When scene 0 is a card (whose typography also
 * lives in the upper area), the hook is shortened to 1.6s and the card's
 * events are delayed past it — they never show at the same time.
 */
function hookTitleEvent(scene: TimelineScene): { events: string[]; cardDelayS: number } {
  if (scene.sceneIndex !== 0 || !scene.textOverlay?.trim()) return { events: [], cardDelayS: 0 };
  const durS = scene.endSecond - scene.startSecond;
  const isCard = scene.sceneType !== "broll";
  const end = isCard ? Math.min(1.6, Math.max(0.8, durS / 3)) : Math.min(3, Math.max(1.5, durS - 0.2));
  const cardDelayS = isCard ? end + 0.1 : 0;
  const text = clean(scene.textOverlay).toUpperCase();
  return {
    events: [`Dialogue: 2,0:00:00.00,${assTime(end)},HookTitle,,0,0,0,,{\\fad(220,220)}${text}`],
    cardDelayS,
  };
}

/** Longest non-trivial word = the accent-colored keyword of a textcard. */
function accentKeyword(text: string): string {
  const words = clean(text).split(/\s+/);
  let best = words[0] ?? "";
  for (const w of words) {
    if (w.length > best.length) best = w;
  }
  return best;
}

/** Item list: string lama ATAU objek bercue (kompatibel mundur, Fase 1). */
type ListItem = string | { text?: string; cue?: string };

/**
 * Jadwal satu item list (detik scene-relatif) + penanda QA.
 * - item dengan `cue`: mulai saat frasa pemicunya diucapkan (cueStart pada
 *   wordTimings rentang SUARA); tidak ketemu -> fallback proporsional pada
 *   rentang suara + cueMissing=true (log peringatan, tidak diam-diam).
 * - item string tanpa cue: formula lama persis (pembagian rata).
 */
export function scheduleListItems(
  scene: TimelineScene,
  delayS: number,
  endS: number,
): Array<{ text: string; startS: number; cueMissing: boolean; dimS: number | null }> {
  const items = ((scene.card?.items ?? []) as ListItem[]).slice(0, 4);
  if (items.length === 0) return [];
  const span = Math.max(1, endS - delayS);

  const hasAnyCue = items.some((it) => typeof it !== "string" && Boolean(it.cue));
  if (!hasAnyCue) {
    // Perilaku lama TETAP SAMA PERSIS untuk item string (tanpa dim).
    return items.map((item, i) => ({
      text: typeof item === "string" ? item : String(item.text ?? ""),
      startS: delayS + (span * (i + 1)) / (items.length + 1),
      cueMissing: false,
      dimS: null,
    }));
  }

  // Fase 1: overlay dijadwalkan dari cue (audio = master clock).
  const voiceStartS = (scene.voiceStartMs ?? 0) / 1000;
  const voiceEndS = Math.min(endS, (scene.voiceEndMs ?? endS * 1000) / 1000);
  const voiceSpan = Math.max(0.5, voiceEndS - voiceStartS);
  const clamp = (s: number) => Math.min(Math.max(s, delayS + 0.1), Math.max(delayS + 0.4, endS - 0.05));

  let fallbackIdx = 0;
  const n = items.length;
  const out = items.map((item, i) => {
    const text = typeof item === "string" ? item : String(item.text ?? "");
    const cue = typeof item === "string" ? undefined : item.cue;
    if (cue) {
      const cueMs = cueStart(scene.wordTimings, cue);
      if (cueMs !== null) return { text, startS: clamp(cueMs / 1000), cueMissing: false, dimS: null };
      log.warn({ sceneIndex: scene.sceneIndex, item: i, cue }, "cue tidak ditemukan di narasi; fallback proporsional pada rentang suara");
    }
    const startS = clamp(voiceStartS + (voiceSpan * (fallbackIdx + 1)) / (n + 1));
    fallbackIdx++;
    return { text, startS, cueMissing: Boolean(cue), dimS: null };
  });
  // Urutkan agar daftar tampil berurutan (cue bisa tak-monoton bila naskah
  // menyebut item terakhir lebih dulu). Item lama diredupkan saat item
  // baru masuk: dimS = startS item berikutnya (0 = tidak ada).
  return out
    .sort((a, b) => a.startS - b.startS)
    .map((it, i, arr) => {
      const next = arr[i + 1];
      return { ...it, dimS: next && next.startS > it.startS + 0.15 ? next.startS : null };
    });
}

function cardEvents(scene: TimelineScene, pal: VideoPalette, delayS: number, cardEndS: number): string[] {
  const events: string[] = [];
  const durS = Math.max(0.8, scene.endSecond - scene.startSecond);
  const accent = assColor(pal.accent);
  const white = "&H00FFFFFF";
  const card = scene.card ?? {};
  // Card text must not float over the broll tail that follows a >4s card:
  // clamp every card event to the card segment.
  const endS = Math.max(delayS + 0.4, Math.min(durS, cardEndS) - 0.05);

  if (scene.sceneType === "stat") {
    const big = clean(card.big ?? "");
    const label = clean(card.label ?? "");
    if (big) {
      events.push(
        `Dialogue: 1,${assTime(delayS)},${assTime(endS)},CardBig,,0,0,0,,{\\fad(160,160)\\fscx80\\fscy80\\t(0,300,\\fscx100\\fscy100)}${big}`,
      );
    }
    if (label) {
      events.push(
        `Dialogue: 1,${assTime(delayS + Math.min(0.35, (endS - delayS) / 4))},${assTime(endS)},CardLabel,,0,0,0,,{\\fad(260,160)}${label}`,
      );
    }
  } else if (scene.sceneType === "list") {
    const sched = scheduleListItems(scene, delayS, endS);
    sched.forEach((it, i) => {
      const y = 700 + i * 150;
      // Fase 1 (mode cue): item lama "diredupkan" saat item baru masuk —
      // alpha turun pada momen item berikutnya muncul. Jalur string lama
      // (dimS null) memakai event lama persis.
      const dim =
        it.dimS !== null
          ? `\\t(${Math.round((it.dimS - it.startS) * 1000)},${Math.round((it.dimS - it.startS) * 1000) + 250},\\alpha&H55&)`
          : "";
      events.push(
        `Dialogue: 1,${assTime(it.startS)},${assTime(endS)},CardItem,,0,0,0,,{\\an4\\pos(150,${y})\\fad(180,140)${dim}}• ${clean(it.text)}`,
      );
    });
  } else if (scene.sceneType === "textcard") {
    const text = clean(card.text ?? "");
    if (text) {
      const keyword = accentKeyword(text);
      const styled =
        keyword && text.includes(keyword)
          ? clean(text).replace(keyword, `{\\c${accent}}${keyword}{\\c${white}}`)
          : clean(text);
      events.push(
        `Dialogue: 1,${assTime(delayS)},${assTime(endS)},CardText,,0,0,0,,{\\fad(180,180)\\fscx80\\fscy80\\t(0,280,\\fscx100\\fscy100)}${styled}`,
      );
    }
  }
  return events;
}

/**
 * Builds the .ass for ONE scene (times are scene-relative). Karaoke subtitles
 * are always present; hook title (top area) and card typography layer on top.
 * Card text sits center-upper; karaoke stays around 70% height — no overlap.
 * Tahap E: `style` (opsional) mengubah ukuran/posisi subtitle dari preset.
 */
export function buildSceneAss(
  scene: TimelineScene,
  width: number,
  height: number,
  pal: VideoPalette,
  style?: SubtitleStyle,
): string {
  const hook = hookTitleEvent(scene);
  const events: string[] = [];
  events.push(...hook.events);
  if (scene.sceneType !== "broll") {
    const durS = scene.endSecond - scene.startSecond;
    // Card segment ends at its first shot (<= ~4s); a broll tail may follow.
    const cardEndS = scene.shots.length > 1 ? scene.shots[0].endSecond - scene.startSecond : durS;
    events.push(...cardEvents(scene, pal, hook.cardDelayS, cardEndS));
  }
  events.push(...karaokeEvents(scene, style));
  return HEADER(width, height, pal, style) + events.join("\n") + "\n";
}
