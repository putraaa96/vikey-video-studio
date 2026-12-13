import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { svgSafetyIssues } from "./svg-safety.js";

/**
 * Perpustakaan aset layar (screenshot/mock UI) — sumber visual produk nyata.
 * LLM hanya memilih id + regionId dari daftar ini; program memvalidasi.
 * File + library.json berada di folder yang dapat ditulis (default storage/screens).
 */
export const DEVICES = ["phone", "laptop", "browser", "none"] as const;

export const RegionSchema = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
    /** nama manusiawi; juga dipakai mencocokkan kata di VO ("Buat", "anggaran") */
    label: z.string().min(1).max(40),
    x: z.number().min(0),
    y: z.number().min(0),
    w: z.number().positive(),
    h: z.number().positive(),
  })
  .strict();

export const ScreenAssetSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{2,60}$/),
    title: z.string().min(1).max(120),
    /** nama berkas relatif terhadap folder library */
    file: z.string().min(1).max(160),
    kind: z.enum(["screenshot", "mock"]),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    tags: z.array(z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/)).min(1).max(12),
    description: z.string().max(400).default(""),
    device: z.enum(DEVICES).default("browser"),
    regions: z.array(RegionSchema).max(24).default([]),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    source: z.object({ name: z.string().max(80), url: z.string().max(300).optional(), note: z.string().max(300).optional() }).strict().default({ name: "unggahan pengguna" }),
    /** area yang disamarkan (blur) saat unggah; tercatat agar jelas aset sudah disanitasi */
    redactions: z.number().int().min(0).default(0),
    addedAt: z.string(),
  })
  .strict();

export const ScreenLibrarySchema = z.object({ version: z.literal(1), assets: z.array(ScreenAssetSchema) }).strict();
export type ScreenAsset = z.infer<typeof ScreenAssetSchema>;
export type ScreenRegion = z.infer<typeof RegionSchema>;
export type ScreenLibrary = z.infer<typeof ScreenLibrarySchema>;

export function screenLibraryDir(): string {
  return path.resolve(process.cwd(), process.env.SCREEN_LIBRARY_DIR ?? "storage/screens");
}

export async function loadScreenLibrary(dir = screenLibraryDir()): Promise<ScreenLibrary> {
  try {
    return ScreenLibrarySchema.parse(JSON.parse(await readFile(path.join(dir, "library.json"), "utf8")));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, assets: [] };
    throw err;
  }
}

async function saveLibrary(lib: ScreenLibrary, dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `library.json.${process.pid}.tmp`);
  await writeFile(tmp, JSON.stringify(ScreenLibrarySchema.parse(lib), null, 2) + "\n");
  await rename(tmp, path.join(dir, "library.json"));
}

const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml" };

export type NewAssetInput = {
  id: string;
  title: string;
  tags: string[];
  description?: string;
  device?: ScreenAsset["device"];
  regions?: ScreenRegion[];
  /** area (piksel aset) yang di-blur sebelum disimpan: ID akun, nama, avatar, dsb. */
  redact?: Array<{ x: number; y: number; w: number; h: number }>;
  source?: ScreenAsset["source"];
  kind?: ScreenAsset["kind"];
  /** berkas asli: PNG/JPEG/WebP/SVG */
  data: Buffer;
  ext: ".png" | ".jpg" | ".jpeg" | ".webp" | ".svg";
};

async function dimensions(buf: Buffer, ext: string): Promise<{ width: number; height: number }> {
  if (ext === ".svg") {
    const s = buf.toString("utf8");
    const vb = s.match(/viewBox="[\d.\-]+\s+[\d.\-]+\s+([\d.]+)\s+([\d.]+)"/);
    if (vb) return { width: Math.round(Number(vb[1])), height: Math.round(Number(vb[2])) };
    const w = s.match(/<svg[^>]*\swidth="([\d.]+)/), h = s.match(/<svg[^>]*\sheight="([\d.]+)/);
    if (w && h) return { width: Math.round(Number(w[1])), height: Math.round(Number(h[1])) };
    throw new Error("SVG tanpa viewBox/width+height");
  }
  const sharp = (await import("sharp")).default;
  const m = await sharp(buf).metadata();
  if (!m.width || !m.height) throw new Error("ukuran gambar tidak terbaca");
  return { width: m.width, height: m.height };
}

/** Tambah/ganti satu aset: validasi, redaksi, simpan berkas + library.json. */
export async function addScreenAsset(input: NewAssetInput, dir = screenLibraryDir()): Promise<ScreenAsset> {
  if (input.data.length > 15 * 1024 * 1024) throw new Error("berkas > 15 MB");
  if (input.ext === ".svg") {
    const issues = svgSafetyIssues(input.data.toString("utf8"));
    if (issues.length) throw new Error(`SVG ditolak: ${issues.join("; ")}`);
  }
  let data = input.data;
  const { width, height } = await dimensions(data, input.ext);
  for (const r of input.regions ?? []) {
    if (r.x + r.w > width + 1 || r.y + r.h > height + 1) throw new Error(`region "${r.id}" keluar dari gambar ${width}x${height}`);
  }
  let redactions = 0;
  if (input.redact?.length) {
    if (input.ext === ".svg") throw new Error("redaksi hanya untuk gambar raster");
    const sharp = (await import("sharp")).default;
    const overlays: Array<{ input: Buffer; left: number; top: number }> = [];
    for (const r of input.redact) {
      const left = Math.max(0, Math.round(r.x)), top = Math.max(0, Math.round(r.y));
      const w = Math.min(width - left, Math.round(r.w)), h = Math.min(height - top, Math.round(r.h));
      if (w < 2 || h < 2) continue;
      overlays.push({ input: await sharp(data).extract({ left, top, width: w, height: h }).blur(Math.max(6, Math.round(Math.min(w, h) / 4))).toBuffer(), left, top });
    }
    redactions = overlays.length;
    data = await sharp(data).composite(overlays).toBuffer();
  }
  const sha256 = createHash("sha256").update(data).digest("hex");
  const file = `${input.id}${input.ext === ".jpeg" ? ".jpg" : input.ext}`;
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, file), data);
  const asset = ScreenAssetSchema.parse({
    id: input.id, title: input.title, file, kind: input.kind ?? "screenshot", width, height,
    tags: input.tags, description: input.description ?? "", device: input.device ?? "browser",
    regions: input.regions ?? [], sha256, source: input.source ?? { name: "unggahan pengguna" }, redactions,
    addedAt: new Date().toISOString(),
  });
  const lib = await loadScreenLibrary(dir);
  await saveLibrary({ version: 1, assets: [...lib.assets.filter((a) => a.id !== asset.id), asset].sort((a, b) => a.id.localeCompare(b.id)) }, dir);
  return asset;
}

export async function removeScreenAsset(id: string, dir = screenLibraryDir()): Promise<boolean> {
  const lib = await loadScreenLibrary(dir);
  const a = lib.assets.find((x) => x.id === id);
  if (!a) return false;
  await rm(path.join(dir, a.file), { force: true });
  await saveLibrary({ version: 1, assets: lib.assets.filter((x) => x.id !== id) }, dir);
  return true;
}

export type LoadedScreenAsset = { id: string; src: string; width: number; height: number; sha256: string };

/** data URI untuk Remotion (berkas lokal tidak bisa dimuat dari origin http). Memverifikasi sha256. */
export async function loadAssetDataUri(a: ScreenAsset, dir = screenLibraryDir()): Promise<LoadedScreenAsset> {
  const file = path.join(dir, a.file);
  const st = await stat(file).catch(() => null);
  if (!st?.isFile()) throw new Error(`berkas aset "${a.id}" tidak ada`);
  const buf = await readFile(file);
  const sha = createHash("sha256").update(buf).digest("hex");
  if (sha !== a.sha256) throw new Error(`sha256 aset "${a.id}" tidak cocok dengan library.json`);
  const mime = MIME[path.extname(a.file).toLowerCase()] ?? "application/octet-stream";
  return { id: a.id, src: `data:${mime};base64,${buf.toString("base64")}`, width: a.width, height: a.height, sha256: sha };
}

/** Semua assetId yang dipakai storyboard (elemen `screen`). */
export function assetIdsIn(storyboard: unknown): string[] {
  const els = (storyboard as { elements?: Array<{ type?: string; assetId?: string }> } | undefined)?.elements ?? [];
  return [...new Set(els.filter((e) => e.type === "screen" && e.assetId).map((e) => String(e.assetId)))];
}

/** Muat aset yang dipakai sekumpulan storyboard → peta id → data URI (kosong bila tidak ada). */
export async function loadAssetsForStoryboards(storyboards: unknown[], dir = screenLibraryDir()): Promise<Record<string, LoadedScreenAsset>> {
  const ids = [...new Set(storyboards.flatMap(assetIdsIn))];
  if (!ids.length) return {};
  const lib = await loadScreenLibrary(dir);
  const out: Record<string, LoadedScreenAsset> = {};
  for (const id of ids) {
    const a = lib.assets.find((x) => x.id === id);
    if (!a) throw new Error(`aset "${id}" dipakai storyboard tetapi tidak ada di library`);
    out[id] = await loadAssetDataUri(a, dir);
  }
  return out;
}
