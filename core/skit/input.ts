import { z } from "zod";
import { SKIT_PATTERNS } from "../../agents/skit/patterns.js";

/** Masukan job SKIT (kolom video_jobs.skit). Modul ringan: dipakai API dan worker. */
export const SkitJobInputSchema = z.object({
  patternId: z.number().int().refine((id) => SKIT_PATTERNS.some((p) => p.id === id), "pola tidak ada di bank pola"),
  premise: z.string().trim().max(400).optional(),
});
export type SkitJobInput = z.infer<typeof SkitJobInputSchema>;

/** Saklar fitur Skit Studio (SKIT_STUDIO=0 menolak job SKIT baru di API). */
export const skitStudioEnabled = () => process.env.SKIT_STUDIO !== "0";
