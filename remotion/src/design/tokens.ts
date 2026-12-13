import type { MotionThemeName } from "../templates/schema.js";

// ---------------------------------------------------------------------------
// PROMPT-v2 Fase 2 — design tokens: tiga tema (light / accent / dark) untuk
// "ganti suasana" antar scene seperti referensi. Aksen diambil dari
// brand.accent bila ada (valid), kalau tidak memakai default netral.
// ---------------------------------------------------------------------------

export interface MotionTheme {
  name: MotionThemeName;
  bg: string;
  /** Permukaan kartu — boleh semi-transparan solid (bukan blur, §4.3). */
  surface: string;
  surfaceBorder: string;
  text: string;
  textDim: string;
  accent: string;
  /** Warna teks yang terbaca DI ATAS aksen (tombol CTA, badge). */
  onAccent: string;
}

/** Aksen default netral bila brief tidak menyediakan brand.accent. */
export const DEFAULT_ACCENT = "#3B5BDB";

const THEMES: Record<MotionThemeName, MotionTheme> = {
  light: {
    name: "light",
    bg: "#F4F4EF",
    surface: "#FFFFFF",
    surfaceBorder: "#E3E3DB",
    text: "#141414",
    textDim: "#5C5C66",
    accent: DEFAULT_ACCENT,
    onAccent: "#FFFFFF",
  },
  // Scene "ganti suasana": satu warna solid penuh (biru pada referensi).
  accent: {
    name: "accent",
    bg: "#2438C9",
    surface: "rgba(255,255,255,0.12)",
    surfaceBorder: "rgba(255,255,255,0.28)",
    text: "#FFFFFF",
    textDim: "rgba(255,255,255,0.72)",
    accent: "#FFFFFF",
    onAccent: "#2438C9",
  },
  dark: {
    name: "dark",
    bg: "#0E0F14",
    surface: "#1A1C24",
    surfaceBorder: "#2A2D38",
    text: "#F2F2F5",
    textDim: "#9A9DAB",
    accent: "#7C93FF",
    onAccent: "#0E0F14",
  },
};

/** Terima hanya hex valid (#rgb / #rrggbb); selain itu null (pakai default). */
export function normalizeHexAccent(input: string | null | undefined): string | null {
  if (!input) return null;
  const t = input.trim();
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(t) ? t : null;
}

/**
 * Resolve tema final. brandAccent menimpa aksen tema; pada tema `accent`
 * (latar = warna aksen solid) latar ikut warna brand supaya "ganti suasana"
 * tetap terasa sementara identitas brand konsisten.
 */
export function resolveTheme(name: MotionThemeName, brandAccent?: string | null): MotionTheme {
  const base = THEMES[name] ?? THEMES.light;
  const brand = normalizeHexAccent(brandAccent);
  if (!brand) return base;
  if (name === "accent") {
    return { ...base, bg: brand, onAccent: brand };
  }
  return { ...base, accent: brand };
}

/** Tema berurutan deterministik antar scene (bukan keputusan LLM). */
export function themeForSceneIndex(i: number, override?: MotionThemeName): MotionThemeName {
  if (override) return override;
  return (["light", "accent", "dark"] as const)[((i % 3) + 3) % 3];
}
