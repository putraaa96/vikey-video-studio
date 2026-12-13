import { FastifyInstance } from "fastify";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { DEVICES, RegionSchema, ScreenAssetSchema, addScreenAsset, loadScreenLibrary, removeScreenAsset, screenLibraryDir } from "../../../../core/assets/screens.js";
import { ensureMockScreens } from "../../../../core/assets/mock-screens.js";

/**
 * Perpustakaan aset layar (screenshot/mock UI).
 *   GET    /assets                 daftar aset (+ mock bawaan)
 *   POST   /assets                 unggah (JSON, berkas base64) + tag + region + area yang disamarkan
 *   PATCH  /assets/:id             ubah judul/tag/deskripsi/device/region
 *   GET    /assets/:id/file        berkas gambar
 *   DELETE /assets/:id             hapus
 */
const Rect = z.object({ x: z.number().min(0), y: z.number().min(0), w: z.number().positive(), h: z.number().positive() }).strict();
const Slug = z.string().regex(/^[a-z0-9][a-z0-9-]{2,60}$/);
const Tags = z.array(z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/)).min(1).max(12);

const UploadSchema = z.object({
  id: Slug,
  title: z.string().min(1).max(120),
  tags: Tags,
  description: z.string().max(400).optional(),
  device: z.enum(DEVICES).optional(),
  regions: z.array(RegionSchema).max(24).optional(),
  redact: z.array(Rect).max(12).optional(),
  source: z.object({ name: z.string().max(80), url: z.string().max(300).optional(), note: z.string().max(300).optional() }).strict().optional(),
  fileName: z.string().max(160),
  dataBase64: z.string().min(16),
}).strict();

const PatchSchema = z.object({
  title: z.string().min(1).max(120).optional(),
  tags: Tags.optional(),
  description: z.string().max(400).optional(),
  device: z.enum(DEVICES).optional(),
  regions: z.array(RegionSchema).max(24).optional(),
}).strict();

const EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".svg"]);
const TYPE: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml" };

export async function assetsRoutes(app: FastifyInstance): Promise<void> {
  app.get("/assets", async () => {
    try { await ensureMockScreens(); } catch { /* daftar tetap dikembalikan */ }
    const lib = await loadScreenLibrary();
    return { assets: lib.assets.map((a) => ({ ...a, fileUrl: `/assets/${a.id}/file` })) };
  });

  app.post("/assets", { bodyLimit: 24 * 1024 * 1024 }, async (req, reply) => {
    const parsed = UploadSchema.safeParse(req.body);
    if (!parsed.success) { reply.status(400); return { error: "payload tidak valid", issues: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`) }; }
    const p = parsed.data;
    const ext = path.extname(p.fileName).toLowerCase();
    if (!EXT.has(ext)) { reply.status(400); return { error: `tipe berkas ${ext || "(kosong)"} tidak didukung (png/jpg/webp/svg)` }; }
    try {
      const asset = await addScreenAsset({ id: p.id, title: p.title, tags: p.tags, description: p.description, device: p.device, regions: p.regions, redact: p.redact, source: p.source, data: Buffer.from(p.dataBase64, "base64"), ext: ext as ".png" });
      reply.status(201);
      return { asset: { ...asset, fileUrl: `/assets/${asset.id}/file` } };
    } catch (err) {
      reply.status(400);
      return { error: err instanceof Error ? err.message : String(err) };
    }
  });

  app.patch("/assets/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = PatchSchema.safeParse(req.body);
    if (!body.success) { reply.status(400); return { error: "payload tidak valid", issues: body.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`) }; }
    const dir = screenLibraryDir();
    const lib = await loadScreenLibrary(dir);
    const cur = lib.assets.find((a) => a.id === id);
    if (!cur) { reply.status(404); return { error: "aset tidak ditemukan" }; }
    const next = ScreenAssetSchema.parse({ ...cur, ...body.data });
    for (const r of next.regions) if (r.x + r.w > next.width + 1 || r.y + r.h > next.height + 1) { reply.status(400); return { error: `region "${r.id}" keluar dari gambar` }; }
    const { writeFile, rename } = await import("node:fs/promises");
    const tmp = path.join(dir, `library.json.${process.pid}.tmp`);
    await writeFile(tmp, JSON.stringify({ version: 1, assets: lib.assets.map((a) => (a.id === id ? next : a)) }, null, 2) + "\n");
    await rename(tmp, path.join(dir, "library.json"));
    return { asset: { ...next, fileUrl: `/assets/${next.id}/file` } };
  });

  app.get("/assets/:id/file", async (req, reply) => {
    const { id } = req.params as { id: string };
    const lib = await loadScreenLibrary();
    const a = lib.assets.find((x) => x.id === id);
    if (!a) { reply.status(404); return { error: "aset tidak ditemukan" }; }
    const file = path.join(screenLibraryDir(), a.file);
    const st = await stat(file).catch(() => null);
    if (!st?.isFile()) { reply.status(404); return { error: "berkas tidak ada" }; }
    reply.header("Content-Type", TYPE[path.extname(a.file).toLowerCase()] ?? "application/octet-stream");
    reply.header("Content-Length", st.size);
    reply.header("Cache-Control", "no-cache");
    // lapis kedua: bahkan SVG yang lolos pemeriksaan tidak boleh menjalankan skrip bila dibuka langsung
    reply.header("Content-Security-Policy", "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox");
    reply.header("X-Content-Type-Options", "nosniff");
    return reply.send(createReadStream(file));
  });

  app.delete("/assets/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const ok = await removeScreenAsset(id);
    if (!ok) { reply.status(404); return { error: "aset tidak ditemukan" }; }
    return { deleted: id };
  });
}
