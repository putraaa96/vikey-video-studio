/**
 * Tema tampilan (warna + pola latar) untuk storyboard. Font, tata letak, dan gerak SAMA di semua tema.
 * Tema kurasi (bukan pemilih warna bebas): tiap tema lolos uji kontras otomatis (scripts/test-themes.ts).
 * Semua tema berlatar terang: token `ink` tetap gelap sehingga teks di kartu/stiker tetap terbaca.
 */
export type ThemePattern = "dots" | "grid" | "none";

export type StyleTheme = {
  id: string;
  name: string;
  description: string;
  pattern: ThemePattern;
  colors: Record<string, string>;
};

const BASE: Record<string, string> = {
  bg: "#EFEDE8", bgDot: "#CFCBC3", ink: "#111111", accent: "#FF4A1C", accentSoft: "#FF6A4A", chat: "#2AABEE", chatOut: "#E1F7CB",
  paper: "#FFFFFF", bar: "#E4E1DA", captionBg: "#1C1C1F", captionInk: "#FFFFFF", sticker: "#FFD84A", muted: "#9A978F", ok: "#2BB673",
};

export const THEMES: Record<string, StyleTheme> = {
  "krem-oranye": { id: "krem-oranye", name: "Krem Oranye", description: "Bawaan: latar krem bertitik, aksen oranye hangat.", pattern: "dots", colors: { ...BASE } },
  "biru-bersih": {
    id: "biru-bersih", name: "Biru Bersih", description: "Latar biru muda berpetak, aksen biru tegas; kesan rapi dan tepercaya.", pattern: "grid",
    colors: { ...BASE, bg: "#EEF3FA", bgDot: "#C9D6EA", ink: "#0F1B2D", accent: "#1E5FE0", accentSoft: "#5B8DEF", chatOut: "#DCEBFF", bar: "#DCE4F0", captionBg: "#0F1B2D", muted: "#6B7A90" },
  },
  "hijau-segar": {
    id: "hijau-segar", name: "Hijau Segar", description: "Latar hijau pucat bertitik, aksen hijau daun; kesan segar dan ramah.", pattern: "dots",
    colors: { ...BASE, bg: "#EDF4EC", bgDot: "#C7D8C4", ink: "#10241A", accent: "#16803F", accentSoft: "#4CB57A", chatOut: "#DDF3DF", bar: "#DAE6D6", captionBg: "#10241A", muted: "#6F8277" },
  },
  "ungu-kreatif": {
    id: "ungu-kreatif", name: "Ungu Kreatif", description: "Latar lavender polos, aksen ungu; kesan kreatif dan modern.", pattern: "none",
    colors: { ...BASE, bg: "#F4EFFA", bgDot: "#D9CCEB", ink: "#1B1030", accent: "#7A3FF2", accentSoft: "#9B6BFF", chatOut: "#E9DDFB", bar: "#E6DDF2", captionBg: "#1B1030", muted: "#6F6585" },
  },
};

export const THEME_IDS = Object.keys(THEMES) as [string, ...string[]];
export const DEFAULT_THEME_ID = "krem-oranye";

export function resolveStyleTheme(id?: string | null): StyleTheme {
  return (id && THEMES[id]) || THEMES[DEFAULT_THEME_ID];
}

/**
 * Terapkan warna tema ke tabel token yang dibaca komponen (dipanggil di awal render; idempoten).
 * `target` = STYLE_COLORS (diberikan pemanggil: modul ini tanpa impor runtime agar bisa dibundel Remotion).
 */
export function applyTheme(id: string | null | undefined, target: Record<string, string>): StyleTheme {
  const theme = resolveStyleTheme(id);
  Object.assign(target, theme.colors);
  return theme;
}

/** Luminans relatif WCAG dan rasio kontras (untuk uji tema). */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}
