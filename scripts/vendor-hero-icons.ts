/**
 * Vendor ikon hero (phosphor-icons/core, MIT) -> assets/icons/phosphor/ + core/storyboard/hero-icons.ts.
 *   npx tsx scripts/vendor-hero-icons.ts <path ke folder package @phosphor-icons/core>
 * Hanya SVG yang lolos allowlist (path/circle/rect/polygon, tanpa script/style/href/filter)
 * yang diterima; hasilnya modul TS deterministik (tanpa fetch saat render).
 * Daftar ikon = hero #1 tiap metafora di docs/motion-references.md §4.3.
 */
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export const HERO_ICON_NAMES: string[] = [
  "trend-up", "rocket-launch", "scales", "wallet", "money", "piggy-bank", "magnet", "crosshair", "lightbulb", "shopping-cart",
  "storefront", "package", "alarm", "chat-circle-text", "megaphone", "siren", "flask", "steps", "map-trifold", "key", "funnel",
  "mountains", "cloud-lightning", "rainbow-cloud", "thumbs-up", "handshake", "gear", "robot", "device-mobile", "envelope-simple",
  "bell-ringing", "calendar-check", "hourglass-medium", "fire", "eye", "binoculars", "coins", "clipboard-text", "trophy",
  "compass", "seal-percent", "drop-half", "anchor", "sparkle", "star",
  // pelengkap adegan (orang, penolakan, dsb.)
  "user", "users", "x-circle", "prohibit", "warning", "check-circle", "heart", "heart-break", "smiley", "smiley-sad", "chat-circle-dots",
  "hand-waving", "hand-palm", "phone", "clock", "lock", "folder", "thumbs-down", "question", "arrow-right", "pencil-simple", "magnifying-glass",
];
export const HERO_ICON_WEIGHT_DEFAULT = "light";

const ALLOWED_TAGS = new Set(["path", "circle", "rect", "polygon", "polyline", "line", "ellipse"]);

/** Ambil isi <svg> dan tolak apa pun di luar allowlist. */
export function sanitizeIconBody(svg: string): { viewBox: string; body: string } {
  const open = svg.match(/<svg\b([^>]*)>/);
  if (!open) throw new Error("bukan SVG");
  const viewBox = open[1].match(/viewBox="([^"]+)"/)?.[1];
  if (viewBox !== "0 0 256 256") throw new Error(`viewBox tak terduga: ${viewBox}`);
  const body = svg.slice(open[0].length).replace(/<\/svg>\s*$/, "").trim();
  const tags = [...body.matchAll(/<\/?([a-zA-Z][\w-]*)/g)].map((m) => m[1].toLowerCase());
  const bad = tags.filter((t) => !ALLOWED_TAGS.has(t));
  if (bad.length) throw new Error(`tag tak diizinkan: ${[...new Set(bad)].join(",")}`);
  if (/\b(on\w+|href|xlink:href|style)\s*=|javascript:|<!/i.test(body)) throw new Error("atribut tak diizinkan");
  return { viewBox, body };
}

async function main() {
  const src = process.argv[2];
  const weight = process.argv[3] ?? HERO_ICON_WEIGHT_DEFAULT;
  if (!["thin", "light", "regular", "bold"].includes(weight)) throw new Error(`weight tak dikenal: ${weight}`);
  if (!src) throw new Error("usage: vendor-hero-icons.ts <path package @phosphor-icons/core> [thin|light|regular|bold]");
  const outDir = path.resolve("assets/icons/phosphor");
  await mkdir(outDir, { recursive: true });
  await copyFile(path.join(src, "LICENSE"), path.join(outDir, "LICENSE"));
  const entries: string[] = [];
  for (const name of HERO_ICON_NAMES) {
    const file = weight === "regular" ? `${name}.svg` : `${name}-${weight}.svg`;
    const raw = await readFile(path.join(src, "assets", weight, file), "utf8");
    const { body } = sanitizeIconBody(raw);
    await writeFile(path.join(outDir, file), raw);
    entries.push(`  ${JSON.stringify(`ph:${name}`)}: ${JSON.stringify(body)},`);
  }
  const ts = `// DIGENERASI oleh scripts/vendor-hero-icons.ts — jangan edit manual.
// Sumber: phosphor-icons/core (MIT, © 2023 Phosphor Icons); lisensi di assets/icons/phosphor/LICENSE.
// Weight: ${weight}. Semua ikon viewBox 0 0 256 256, fill=currentColor; isi sudah lolos allowlist tag/atribut.

export const HERO_ICON_VIEWBOX = "0 0 256 256";

export const HERO_ICONS: Record<string, string> = {
${entries.join("\n")}
};

export type HeroIconId = keyof typeof HERO_ICONS;
export const isHeroIconId = (id: string): id is HeroIconId => Object.prototype.hasOwnProperty.call(HERO_ICONS, id);
`;
  await writeFile(path.resolve("core/storyboard/hero-icons.ts"), ts);
  console.log(`vendored ${entries.length} ikon`);
}

if (process.argv[1] && /vendor-hero-icons/.test(process.argv[1])) await main();
