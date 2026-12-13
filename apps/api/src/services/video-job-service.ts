import { prisma } from "../../../../core/db.js";
import { childLogger } from "../../../../core/logger/index.js";
import { PRESET_VERSION, resolveStylePreset } from "../../../../core/studio/presets.js";
import { logJobEvent } from "../../../../core/studio/job-logs.js";
import { THEME_IDS } from "../../../../core/storyboard/themes.js";
import { SkitJobInputSchema, skitStudioEnabled, type SkitJobInput } from "../../../../core/skit/input.js";

const log = childLogger("api:video-job-service");

export interface CreateVideoJobInput {
  title: string;
  audience?: string;
  topic?: string;
  duration?: "auto" | number | string;
  /* Tahap E: key preset gaya (opsional). Snapshot config disimpan di job
     agar hasil bisa direproduksi meski preset berubah. */
  stylePreset?: string;
  /* Fase 1 (PROMPT-v2): brief opsional yang sudah divalidasi BriefSchema di
     route. Tidak ada brief -> CTA bawaan aman dari topik di workflow. */
  brief?: unknown;
  /* Opsi maskot (form Buat). Default true; false = semua scene motion tanpa
     maskot (dipaksakan di production agent v4). */
  useMascot?: boolean;
  /* Gaya caption per video: "bar" (bawaan) | "pages" (halaman 2–5 kata). Menimpa preset; kosong = preset/env. */
  captionStyle?: "bar" | "pages";
  /* Tema warna (id di core/storyboard/themes.ts); tidak dikenal = bawaan. */
  theme?: string;
  /* Skit Studio: "SKIT" = skit komedi dua tokoh (core/skit/workflow.ts). */
  jobType?: "STANDARD" | "SKIT";
  skit?: { patternId: number; premise?: string };
}

/**
 * The single code path for creating a video job: insert the VideoJob row
 * (state CREATED) and enqueue the pipeline on the BullMQ agent queue.
 * Used by POST /videos and (since Tahap C) by the batch queue manager —
 * the batch manager must never create jobs any other way.
 *
 * `enqueue` is injectable so offline tests can spy on it instead of
 * touching the production Redis queue (which live workers consume).
 */
export type EnqueueVideoJob = (videoJobId: string) => Promise<unknown>;

export const defaultEnqueueVideoJob: EnqueueVideoJob = async (videoJobId) => {
  const { agentQueue } = await import("../../../../core/queue.js");
  return agentQueue.add("run-pipeline", { videoJobId }, { jobId: videoJobId });
};

export async function createVideoJob(
  input: CreateVideoJobInput,
  enqueue: EnqueueVideoJob = defaultEnqueueVideoJob,
) {
  const topic = input.topic ?? input.title;

  /* Skit: pola harus ada di bank pola; saklar SKIT_STUDIO=0 menolak job baru. */
  let skit: SkitJobInput | null = null;
  if (input.jobType === "SKIT") {
    if (!skitStudioEnabled()) throw Object.assign(new Error("Skit Studio dimatikan (SKIT_STUDIO=0)"), { statusCode: 400 });
    const parsed = SkitJobInputSchema.safeParse(input.skit ?? {});
    if (!parsed.success) throw Object.assign(new Error(`skit tidak valid: ${parsed.error.issues.map((i) => i.message).join("; ")}`), { statusCode: 400 });
    skit = parsed.data;
  }

  /* Preset diselesaikan SEBELUM baris dibuat: key tidak dikenal -> error 400,
     jangan pernah membuat job tanpa gaya yang diminta pengguna. */
  let presetKey: string | null = null;
  let presetJson: object | null = null;
  if (input.stylePreset) {
    const resolved = await resolveStylePreset(input.stylePreset);
    if (!resolved) {
      throw Object.assign(new Error(`preset gaya tidak dikenal: ${input.stylePreset}`), { statusCode: 400 });
    }
    presetKey = resolved.key;
    presetJson = resolved.config as object;
  }

  if (input.captionStyle === "bar" || input.captionStyle === "pages") {
    presetJson = { presetVersion: PRESET_VERSION, ...(presetJson ?? {}), captionStyle: input.captionStyle };
  }

  if (input.theme && THEME_IDS.includes(input.theme)) {
    presetJson = { presetVersion: PRESET_VERSION, ...(presetJson ?? {}), theme: input.theme };
  }

  const job = await prisma.videoJob.create({
    data: {
      title: input.title,
      audience: input.audience,
      topic,
      durationTarget: input.duration !== undefined ? String(input.duration) : "auto",
      state: "CREATED",
      useMascot: input.useMascot !== false,
      stylePresetKey: presetKey,
      ...(presetJson ? { stylePresetJson: presetJson } : {}),
      /* Brief sudah melewati BriefSchema di route (CreateVideoRequestSchema).
         `brief in input` membedakan "tidak dikirim" vs "dikirim". */
      ...(input.brief !== undefined ? { brief: input.brief as object } : {}),
      ...(skit ? { jobType: "SKIT", skit } : {}),
    },
  });

  await enqueue(job.id);

  await logJobEvent({
    videoJobId: job.id,
    source: "api",
    message: `job dibuat (preset: ${presetKey ?? "otomatis"}) dan masuk antrean`,
  });

  log.info({ videoJobId: job.id, stylePresetKey: presetKey }, "video job created and queued");
  return job;
}
