import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { MUSIC_MOODS } from "./config.js";

/**
 * Perpustakaan musik kecil yang dikurasi (assets/audio/music/library.json).
 * LLM tidak boleh mengarang lagu: pilihan hanya id trek / mood tetap / hash job.
 */
export const LicenseSchema = z
  .object({
    source: z.string().min(2).max(80),
    url: z.string().url().max(300),
    type: z.string().min(2).max(60), // mis. "CC0", "Pixabay Content License", "CC-BY 4.0"
    attributionRequired: z.boolean(),
    attributionText: z.string().max(300).optional(),
    /** bukti lisensi (tangkapan layar/halaman) relatif terhadap folder library; opsional tapi dianjurkan */
    proofFile: z.string().max(200).optional(),
    checkedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .strict()
  .refine((l) => !l.attributionRequired || Boolean(l.attributionText), "attributionText wajib bila attributionRequired");

export const TrackSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{2,60}$/),
    title: z.string().min(1).max(120),
    file: z.string().min(1).max(200),
    bpm: z.number().min(40).max(220).optional(),
    mood: z.array(z.enum(MUSIC_MOODS)).min(1),
    durationS: z.number().positive(),
    /** loudness terintegrasi (LUFS) hasil ebur128; dipakai menormalkan ke -16 LUFS */
    loudnessLufs: z.number().min(-60).max(0),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    license: LicenseSchema,
  })
  .strict();

export const LibrarySchema = z.object({ version: z.literal(1), tracks: z.array(TrackSchema) }).strict();
export type MusicTrack = z.infer<typeof TrackSchema>;
export type MusicLibrary = z.infer<typeof LibrarySchema>;

export const MUSIC_REFERENCE_LUFS = -16;

export function musicLibraryDir(): string {
  return path.resolve(process.cwd(), process.env.MUSIC_LIBRARY_DIR ?? "assets/audio/music");
}

export async function loadMusicLibrary(dir = musicLibraryDir()): Promise<MusicLibrary> {
  try {
    return LibrarySchema.parse(JSON.parse(await readFile(path.join(dir, "library.json"), "utf8")));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, tracks: [] };
    throw err;
  }
}

export async function sha256File(file: string): Promise<string> {
  const h = createHash("sha256");
  await new Promise<void>((res, rej) => createReadStream(file).on("data", (d) => h.update(d)).on("end", () => res()).on("error", rej));
  return h.digest("hex");
}

export type TrackCheck = { ok: boolean; reason?: string; file: string };
/** File ada dan sha256 cocok dengan library (mencegah trek tertukar/korup). */
export async function verifyTrack(track: MusicTrack, dir = musicLibraryDir()): Promise<TrackCheck> {
  const file = path.join(dir, track.file);
  const st = await stat(file).catch(() => null);
  if (!st?.isFile()) return { ok: false, reason: "file tidak ada", file };
  const sha = await sha256File(file);
  if (sha !== track.sha256) return { ok: false, reason: "sha256 tidak cocok dengan library.json", file };
  return { ok: true, file };
}

export type PickInput = { trackId: "auto" | string; mood?: string; videoDurationS: number; jobId: string };

/** Pemilihan deterministik. Utamakan trek ≥ durasi video (hindari loop yang terdengar). */
export function pickTrack(lib: MusicLibrary, input: PickInput): MusicTrack | null {
  if (!lib.tracks.length) return null;
  if (input.trackId !== "auto") return lib.tracks.find((t) => t.id === input.trackId) ?? null;
  let pool = input.mood ? lib.tracks.filter((t) => (t.mood as string[]).includes(input.mood!)) : lib.tracks;
  if (!pool.length) pool = lib.tracks;
  const long = pool.filter((t) => t.durationS >= input.videoDurationS);
  if (long.length) pool = long;
  const sorted = [...pool].sort((a, b) => a.id.localeCompare(b.id));
  const h = createHash("sha256").update(input.jobId).digest();
  return sorted[h.readUInt32BE(0) % sorted.length];
}

export function attributionLines(track: MusicTrack | null): string[] {
  if (!track || !track.license.attributionRequired) return [];
  return [`${track.license.attributionText} (${track.title}; ${track.license.source}; ${track.license.type})`];
}
