export type StoryboardTextToken = "heading" | "caption" | "cardTitle" | "cardMono" | "sticker" | "stickerSubtext";

export type StoryboardTextStyle = {
  fontFamily: string;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: string;
  whiteSpace: "normal" | "pre-wrap";
  overflowWrap: "normal" | "anywhere";
  wordBreak: "normal" | "break-word";
  textAlign: "left" | "center";
  fontKerning: "normal" | "none";
  fontVariationSettings: string;
  fontFeatureSettings: string;
  transformOrigin: string;
};

const TOKENS: Record<StoryboardTextToken, StoryboardTextStyle> = {
  heading: { fontFamily: "Bricolage Grotesque", fontWeight: 800, lineHeight: 1.05, letterSpacing: "0px", whiteSpace: "normal", overflowWrap: "normal", wordBreak: "normal", textAlign: "left", fontKerning: "normal", fontVariationSettings: '"wght" 800', fontFeatureSettings: "normal", transformOrigin: "center center" },
  caption: { fontFamily: "Bricolage Grotesque", fontWeight: 800, lineHeight: 1.15, letterSpacing: "0px", whiteSpace: "normal", overflowWrap: "normal", wordBreak: "normal", textAlign: "left", fontKerning: "normal", fontVariationSettings: '"wght" 800', fontFeatureSettings: "normal", transformOrigin: "center center" },
  cardTitle: { fontFamily: "Bricolage Grotesque", fontWeight: 800, lineHeight: 1.1, letterSpacing: "0px", whiteSpace: "normal", overflowWrap: "normal", wordBreak: "normal", textAlign: "left", fontKerning: "normal", fontVariationSettings: '"wght" 800', fontFeatureSettings: "normal", transformOrigin: "center center" },
  cardMono: { fontFamily: "JetBrains Mono", fontWeight: 500, lineHeight: 1.25, letterSpacing: "0px", whiteSpace: "pre-wrap", overflowWrap: "anywhere", wordBreak: "break-word", textAlign: "left", fontKerning: "normal", fontVariationSettings: '"wght" 500', fontFeatureSettings: "normal", transformOrigin: "center center" },
  sticker: { fontFamily: "Bricolage Grotesque", fontWeight: 800, lineHeight: 1.05, letterSpacing: "0px", whiteSpace: "normal", overflowWrap: "normal", wordBreak: "normal", textAlign: "center", fontKerning: "normal", fontVariationSettings: '"wght" 800', fontFeatureSettings: "normal", transformOrigin: "center center" },
  stickerSubtext: { fontFamily: "Bricolage Grotesque", fontWeight: 800, lineHeight: 1.05, letterSpacing: "0px", whiteSpace: "normal", overflowWrap: "normal", wordBreak: "normal", textAlign: "center", fontKerning: "normal", fontVariationSettings: '"wght" 800', fontFeatureSettings: "normal", transformOrigin: "center center" },
};

export function textStyle(token: StoryboardTextToken, fontSize: number): StoryboardTextStyle & { fontSize: number } {
  if (!Number.isFinite(fontSize) || fontSize <= 0) throw new Error(`Invalid fontSize for ${token}`);
  return { ...TOKENS[token], fontSize };
}

export function tokenManifest() {
  return { version: "explainer-cards@1.2", fonts: { display: { family: "Bricolage Grotesque", weight: 800, file: "BricolageGrotesque-800.woff2", sha256: "3E1B5F0A56EE995B7C1445BC54E6EC98C5DFFB585EF5C4BAF86731CF68E27C61" }, mono: { family: "JetBrains Mono", weight: 500, file: "JetBrainsMono-500.woff2", sha256: "CB182FEEED4D798FF6961D3C79F7026279448FCA0676438AAECB21F3FC39553" } }, typography: TOKENS, spacing: { belowPx: 60, rightOfPx: 36, captionAfterAnchorPx: 80, captionAfterAnchorMinPx: 64, parentPaddingPx: 24, cardInnerPaddingPx: 28 }, transformOrigin: "center center" };
}

/** Token warna style bible `explainer-cards@1.2` (cermin style-bible.example.json). Komponen Remotion hanya memakai nama token, bukan hex dari LLM. */
export const STYLE_COLORS: Record<string, string> = {
  bg: "#EFEDE8", bgDot: "#CFCBC3", ink: "#111111", accent: "#FF4A1C", accentSoft: "#FF6A4A", chat: "#2AABEE", chatOut: "#E1F7CB",
  paper: "#FFFFFF", bar: "#E4E1DA", captionBg: "#1C1C1F", captionInk: "#FFFFFF", sticker: "#FFD84A", muted: "#9A978F", ok: "#2BB673",
};

export function colorOf(ref: unknown, fallback = "#111111"): string {
  const v = String(ref ?? "");
  return /^#[0-9a-fA-F]{6}$/.test(v) ? v : STYLE_COLORS[v] ?? fallback;
}
