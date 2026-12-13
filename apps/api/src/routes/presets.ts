import { readdir } from "node:fs/promises";
import path from "node:path";
import { FastifyInstance } from "fastify";
import { prisma } from "../../../../core/db.js";
import { env } from "../../../../core/env.js";
import {
  BUILT_IN_PRESETS,
  PRESET_VERSION,
  ensureBuiltInPresets,
  parsePresetConfig,
} from "../../../../core/studio/presets.js";

/**
 * Tahap E lapisan Studio: endpoint preset gaya + daftar musik.
 * Semua read-only terhadap sistem inti; preset bawaan di-upsert idempoten.
 */

function badRequest(reply: any, msg: string) {
  reply.status(400);
  return { error: msg };
}

function slugifyKey(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "preset"
  );
}

export async function presetsRoutes(app: FastifyInstance) {
  // ---- Daftar preset (bawaan di-upsert idempoten) ---------------------------
  app.get("/presets", async () => {
    await ensureBuiltInPresets();
    const rows = await prisma.stylePreset.findMany({ orderBy: [{ isBuiltIn: "desc" }, { createdAt: "asc" }] });
    return {
      presets: rows.map((r) => ({
        key: r.key,
        name: r.name,
        description: r.description,
        config: r.configJson,
        isBuiltIn: r.isBuiltIn,
      })),
    };
  });

  // ---- Buat preset custom ----------------------------------------------------
  app.post("/presets", async (req, reply) => {
    const body = (req.body ?? {}) as { name?: unknown; description?: unknown; config?: unknown };
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (name.length < 2 || name.length > 60) return badRequest(reply, "nama preset wajib (2-60 karakter)");

    let config;
    try {
      config = parsePresetConfig(body.config);
    } catch (err) {
      return badRequest(reply, err instanceof Error ? err.message : String(err));
    }

    let key = slugifyKey(name);
    const clash = await prisma.stylePreset.findUnique({ where: { key } });
    if (clash) key = `${key}-${Date.now().toString(36).slice(-4)}`;

    const row = await prisma.stylePreset.create({
      data: {
        key,
        name,
        description: typeof body.description === "string" ? body.description.trim().slice(0, 300) || null : null,
        configJson: config as object,
        isBuiltIn: false,
      },
    });
    reply.status(201);
    return { key: row.key, name: row.name, config: row.configJson };
  });

  // ---- Hapus preset custom (bawaan tidak boleh) -------------------------------
  app.delete("/presets/:key", async (req, reply) => {
    const { key } = req.params as { key: string };
    const row = await prisma.stylePreset.findUnique({ where: { key } });
    if (!row) {
      reply.status(404);
      return { error: "preset tidak ditemukan" };
    }
    if (row.isBuiltIn) {
      reply.status(409);
      return { error: "preset bawaan tidak bisa dihapus" };
    }
    await prisma.stylePreset.delete({ where: { key } });
    return { deleted: key };
  });

  // ---- Daftar file musik di storage/music (untuk pilihan preset) --------------
  app.get("/music", async () => {
    const dir = path.join(env.storageRoot, "music");
    const entries = await readdir(dir).catch(() => [] as string[]);
    return {
      files: entries
        .filter((f) => /\.(mp3|wav)$/i.test(f))
        .map((f) => f)
        .sort(),
    };
  });
}

/* Ekspor untuk test: versi config preset saat ini. */
export const PRESET_SCHEMA_VERSION = PRESET_VERSION;
export const BUILT_IN_KEYS = BUILT_IN_PRESETS.map((p) => p.key);
