import { z } from "zod";

/**
 * Keluaran agent penulis skit. Peran per baris membuat aturan naskah bisa
 * dicek deterministik (lint.ts) dan memberi agent sutradara konteks bidikan.
 */
export const SKIT_ROLES = ["hook", "tanya", "keberatan", "solusi", "eskalasi", "punchline", "jeda", "tag"] as const;

export const SkitLineSchema = z.object({
  speaker: z.enum(["bos", "panda"]),
  role: z.enum(SKIT_ROLES),
  /** Kosong hanya untuk role "jeda" (beat diam). */
  text: z.string(),
});

/** Teknik punchline (docs/skit-studio-teknik-lelucon.md §4). */
export const PUNCH_TECHNIQUES = ["pengakuan", "standar-ganda", "ujung-logika", "balik-badan", "klaim-jasa", "callback", "jawaban-salah-sasaran"] as const;

export const SkitScriptSchema = z.object({
  pattern: z.number().int(),
  /** Logika aneh Bos dalam satu kalimat; setiap jawaban Bos mengikutinya (prompt v3+). */
  game: z.string().optional(),
  /** Teknik punchline yang dipilih (prompt v3+); nilai lain ditolak lint. */
  punchTechnique: z.string().optional(),
  /** Benang: benda/angka konkret yang muncul di awal dan menjadi dasar punchline (langsung/callback). */
  thread: z.string().min(2),
  /** Satu kalimat: bagaimana punchline merupakan eskalasi terakhir dari benang. */
  punchlineLink: z.string().min(5),
  /** Teks layar 0–3 dtk: siapa & di mana, tanpa membocorkan lelucon (prompt v5+). */
  pov: z.string().optional(),
  /** Papan di tembok kantor, maks 3 kata (prompt v5+); kosong/tidak valid = papan tidak ditampilkan. */
  poster: z.string().optional(),
  lines: z.array(SkitLineSchema).min(6).max(20),
});

export type SkitLine = z.infer<typeof SkitLineSchema>;
export type SkitScript = z.infer<typeof SkitScriptSchema>;
