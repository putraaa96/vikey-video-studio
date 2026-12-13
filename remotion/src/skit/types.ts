// ---------------------------------------------------------------------------
// Skit Studio — kontrak data satu skit (dua karakter, beat berurutan).
// Satu beat = satu bidikan: close-up karakter yang bicara, atau kartu
// transisi (jam / grafik). Semua visual diturunkan dari data ini secara
// deterministik — tidak ada panggilan LLM per beat.
// ---------------------------------------------------------------------------

export type BosExpression = "bangga" | "percayaDiri" | "santai" | "tersinggung" | "kesal" | "menyalahkan" | "kaget";
export type PandaExpression = "mengantuk" | "siap" | "datar" | "tertidur" | "melek";
/** Sama dengan SKIT_SFX di core/audio/skit-sfx.ts (file public/skit/sfx/<nama>.wav). */
export type SkitSfxName = "ding" | "kaching" | "trombone" | "snore" | "whoosh" | "click" | "thud";

export interface SkitBeat {
  seconds: number;
  shot: "bos" | "panda" | "jam" | "grafik";
  expression?: BosExpression | PandaExpression;
  /** Kalimat yang diucapkan (juga caption). Kosong = diam. */
  text?: string;
  /** Jeda sebelum mulai bicara (detik), untuk beat "...Siap, Pak." */
  speechDelay?: number;
  setting?: "kantor" | "rumah";
  /**
   * Bidikan (daftar tertutup, dipilih agent sutradara nanti):
   * "dekat" = setengah badan (default), "wajah" = close-up wajah,
   * "dua" = kedua tokoh satu frame, yang bicara menonjol.
   */
  camera?: "dekat" | "wajah" | "dua";
  /** "dorong" = zoom-in pelan sepanjang beat; "snap" = zoom cepat ke wajah + bunyi "dug". */
  move?: "dorong" | "snap";
  /** Ekspresi tokoh yang mendengarkan pada bidikan "dua". */
  listenerExpression?: BosExpression | PandaExpression;
  prop?: "uang";
  /** Bunyi tambahan pada beat ini; `at` = detik dari awal beat (default 0). */
  sfx?: Array<{ name: SkitSfxName; at?: number }>;
  /** Kartu jam. */
  time?: string;
  chat?: string;
  /** Kartu grafik. */
  title?: string;
  target?: string;
  result?: string;
}

/** Suara satu baris (scripts/skit-voice.ts): file di public/, durasi, mulut "1"/"0" per frame. */
export type SkitVoiceClip = {
  src: string;
  seconds: number;
  mouth: string;
};

export type SkitProps = {
  beats: SkitBeat[];
  /** Sejajar dengan beats (null = beat tanpa suara). Tanpa voice = render bisu. */
  voice?: (SkitVoiceClip | null)[];
  /** Teks layar "POV: ..." (besar 0–3 dtk, lalu mengecil). Kosong = tidak tampil. */
  pov?: string;
  /** Tulisan papan di tembok kantor. Kosong = papan tidak ditampilkan. */
  poster?: string;
};

export const SKIT_FPS = 30;

/** Jeda setelah kalimat selesai sebelum potong ke beat berikutnya. */
const SPEECH_TAIL_SECONDS = 0.35;

/** Dengan suara, durasi beat = jeda + panjang audio + ekor; tanpa suara = `seconds`. */
export function beatFrames(beat: SkitBeat, fps = SKIT_FPS, clip?: SkitVoiceClip | null): number {
  const seconds = clip ? (beat.speechDelay ?? 0) + clip.seconds + SPEECH_TAIL_SECONDS : beat.seconds;
  return Math.max(1, Math.round(seconds * fps));
}

export function skitDurationFrames(beats: SkitBeat[], voice?: (SkitVoiceClip | null)[], fps = SKIT_FPS): number {
  return beats.reduce((sum, b, i) => sum + beatFrames(b, fps, voice?.[i]), 0);
}
