/**
 * Regresi visual still golden (pose akhir/settled) untuk 9 beat fixture.
 *   npx tsx scripts/golden-still-hashes.ts            -> cetak ringkasan
 *   npx tsx scripts/golden-still-hashes.ts --write    -> simpan baseline
 *   npx tsx scripts/golden-still-hashes.ts --check    -> bandingkan; exit 1 bila beda
 *
 * Baseline = SHA-256 PNG (tepat, bergantung Chromium/font) + miniatur abu-abu
 * 54×96 (toleran lintas mesin). Lulus bila hash sama ATAU rata-rata selisih
 * miniatur ≤ MEAN_TOL (0–255) dan tidak ada sel 6×6 yang selisihnya > CELL_TOL.
 */
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";

const MEAN_TOL = 1.5;
const CELL_TOL = 12;
const W = 54, H = 96;

const root = process.cwd();
const req = createRequire(path.join(root, "remotion", "package.json"));
const bundler = req("@remotion/bundler");
const renderer = req("@remotion/renderer");
const file = path.join(root, "core/storyboard/golden-still-hashes.json");

type Entry = { hash: string; thumb: string };

async function capture(): Promise<Record<string, Entry>> {
  const serveUrl: string = await bundler.bundle({ entryPoint: path.join(root, "remotion", "src", "index.tsx") });
  const dir = await mkdtemp(path.join(tmpdir(), "golden-"));
  const out: Record<string, Entry> = {};
  try {
    for (let i = 1; i <= 9; i++) {
      const n = String(i).padStart(2, "0");
      const storyboard = JSON.parse(await readFile(path.join(root, `core/storyboard/golden-patterns/beat-${n}.json`), "utf8"));
      const inputProps = { storyboard, theme: "light" };
      const composition = await renderer.selectComposition({ serveUrl, id: "StoryboardStill", inputProps });
      const output = path.join(dir, `b${n}.png`);
      await renderer.renderStill({ composition, serveUrl, output, frame: 15, inputProps, imageFormat: "png" });
      const png = await readFile(output);
      const thumb = await sharp(png).resize(W, H, { fit: "fill" }).grayscale().raw().toBuffer();
      out[`beat-${n}`] = { hash: createHash("sha256").update(png).digest("hex"), thumb: thumb.toString("base64") };
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  return out;
}

function compare(a: Entry, b: Entry): { exact: boolean; mean: number; worstCell: number } {
  if (a.hash === b.hash) return { exact: true, mean: 0, worstCell: 0 };
  const x = Buffer.from(a.thumb, "base64"), y = Buffer.from(b.thumb, "base64");
  let sum = 0;
  const cells = new Map<string, { s: number; n: number }>();
  for (let i = 0; i < x.length; i++) {
    const d = Math.abs(x[i] - y[i]);
    sum += d;
    const key = `${Math.floor((i % W) / 6)}:${Math.floor(Math.floor(i / W) / 6)}`;
    const c = cells.get(key) ?? { s: 0, n: 0 };
    c.s += d; c.n++; cells.set(key, c);
  }
  const worstCell = Math.max(...[...cells.values()].map((c) => c.s / c.n));
  return { exact: false, mean: sum / x.length, worstCell };
}

const current = await capture();
if (process.argv.includes("--write")) {
  await writeFile(file, JSON.stringify(current, null, 2) + "\n");
  console.log("ditulis:", file);
} else if (process.argv.includes("--check")) {
  const expected = JSON.parse(await readFile(file, "utf8")) as Record<string, Entry | string>;
  let bad = 0;
  for (const [k, raw] of Object.entries(expected)) {
    if (typeof raw === "string") { console.log(`${k} format lama (hash saja) — jalankan --write`); bad++; continue; }
    const c = compare(raw, current[k]);
    const ok = c.exact || (c.mean <= MEAN_TOL && c.worstCell <= CELL_TOL);
    console.log(`${k} ${c.exact ? "sama persis" : ok ? `mirip (rata-rata ${c.mean.toFixed(2)}, sel terburuk ${c.worstCell.toFixed(1)})` : `BEDA (rata-rata ${c.mean.toFixed(2)}, sel terburuk ${c.worstCell.toFixed(1)})`}`);
    if (!ok) bad++;
  }
  if (bad) process.exit(1);
  console.log("golden stills: PASS");
} else {
  for (const [k, v] of Object.entries(current)) console.log(k, v.hash.slice(0, 16));
}
