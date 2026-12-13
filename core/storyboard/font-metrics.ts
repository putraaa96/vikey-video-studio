import path from "node:path";
import { readFile } from "node:fs/promises";
import * as fontkit from "fontkit";
import type { TextMetrics } from "./resolver.js";
import type { StyleBible } from "./schema.js";

type Font = { unitsPerEm: number; layout(text: string): { glyphs: Array<{ advanceWidth?: number }> } };
const root = process.cwd();
const cache = new Map<string, Font>();

async function loadFont(file: string): Promise<Font> {
  const absolute = path.resolve(root, "remotion/public/fonts", file);
  const bytes = await readFile(absolute);
  const loaded = fontkit.create(bytes) as unknown as Font;
  if (!loaded || !loaded.unitsPerEm || typeof loaded.layout !== "function") throw new Error(`font tidak dapat dimuat: ${absolute}`);
  return loaded;
}

export function createFontkitMetrics(bible: StyleBible): TextMetrics {
  const fonts = new Map<string, Font>();
  const ensure = (name: string): Font => {
    const cached = fonts.get(name);
    if (cached) return cached;
    const def = Object.values(bible.fonts).find((f) => f.family === name || `${f.family}:${f.weight}` === name);
    if (!def) throw new Error(`font tidak ada di style bible: ${name}`);
    if (!def.file) throw new Error(`font file tidak ditentukan: ${name}`);
    const existing = cache.get(def.file);
    if (!existing) throw new Error(`font belum dimuat secara sinkron: ${def.file}`);
    fonts.set(name, existing);
    return existing;
  };
  // The provider is initialized asynchronously before resolver use.
  return ((input) => {
    const font = ensure(input.font);
    const scale = input.fontSize / font.unitsPerEm;
    const words = input.text.split(/\s+/).filter(Boolean);
    const space = font.layout(" ").glyphs[0]?.advanceWidth ?? 0;
    const widths = words.map((word) => font.layout(word).glyphs.reduce((n, g) => n + (g.advanceWidth ?? 0), 0) * scale);
    // Conservative 2px width reserve avoids accepting a line at an exact
    // sub-pixel boundary. TODO(Fase 5): calibrate against production Chromium
    // DOM measurements and replace this provisional safety margin with p99.
    const safeMaxWidth = Math.max(1, input.maxWidth - 2);
    let lines = 1;
    let line = 0;
    for (const width of widths) {
      const next = line === 0 ? width : line + space * scale + width;
      if (next > safeMaxWidth && line > 0) { lines++; line = width; } else line = next;
    }
    return { width: Math.min(safeMaxWidth, Math.max(0, ...widths)), height: lines * input.fontSize * 1.1, lines };
  }) as TextMetrics;
}

export async function loadStoryboardFonts(bible: StyleBible): Promise<void> {
  for (const def of Object.values(bible.fonts)) {
    if (!def.file) throw new Error(`font file tidak ditentukan: ${def.family}`);
    cache.set(def.file, await loadFont(def.file));
  }
}
