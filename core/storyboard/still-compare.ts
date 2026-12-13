import { createHash } from "node:crypto";
import sharp from "sharp";

/**
 * Perbandingan still perseptual (dipakai golden-still-hashes dan canary).
 * Tanda tangan = hash PNG (tepat) + miniatur abu-abu 54×96 (toleran).
 */
export const THUMB_W = 54;
export const THUMB_H = 96;
export const MEAN_TOL = 1.5;
export const CELL_TOL = 12;

export interface StillSignature {
  hash: string;
  thumb: string;
}

export async function signatureOf(png: Buffer): Promise<StillSignature> {
  const thumb = await sharp(png).resize(THUMB_W, THUMB_H, { fit: "fill" }).grayscale().raw().toBuffer();
  return { hash: createHash("sha256").update(png).digest("hex"), thumb: thumb.toString("base64") };
}

export interface StillDiff {
  exact: boolean;
  mean: number;
  worstCell: number;
  ok: boolean;
}

export function compareSignatures(a: StillSignature, b: StillSignature, meanTol = MEAN_TOL, cellTol = CELL_TOL): StillDiff {
  if (a.hash === b.hash) return { exact: true, mean: 0, worstCell: 0, ok: true };
  const x = Buffer.from(a.thumb, "base64");
  const y = Buffer.from(b.thumb, "base64");
  let sum = 0;
  const cells = new Map<string, { s: number; n: number }>();
  for (let i = 0; i < x.length; i++) {
    const d = Math.abs(x[i] - y[i]);
    sum += d;
    const key = `${Math.floor((i % THUMB_W) / 6)}:${Math.floor(Math.floor(i / THUMB_W) / 6)}`;
    const c = cells.get(key) ?? { s: 0, n: 0 };
    c.s += d;
    c.n++;
    cells.set(key, c);
  }
  const worstCell = Math.max(...[...cells.values()].map((c) => c.s / c.n));
  const mean = sum / x.length;
  return { exact: false, mean, worstCell, ok: mean <= meanTol && worstCell <= cellTol };
}
