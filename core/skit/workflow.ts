import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { prisma } from "../db.js";
import { env } from "../env.js";
import { childLogger } from "../logger/index.js";
import { transitionJob } from "../state-machine/video-job-fsm.js";
import { classifyError } from "../ops/errors.js";
import { alertFromError } from "../ops/alerts.js";
import { logJobEvent } from "../studio/job-logs.js";
import { runSkitWriterAgent, cleanPoster, type SkitScript } from "../../agents/skit/index.js";
import { runSkitDirectorAgent, type SkitDirectorResult } from "../../agents/skit/director.js";
import type { SkitBeat, SkitVoiceClip } from "../../remotion/src/skit/types.js";
import { SkitJobInputSchema, type SkitJobInput } from "./input.js";
import { synthSkitVoice } from "./voice.js";
import { renderSkit, type SkitRenderResult } from "./render.js";

const execFileAsync = promisify(execFile);
const log = childLogger("skit-workflow");

/** Isi kolom skit setelah tiap tahap (masukan + hasil antara untuk diperiksa). */
export interface SkitJobData extends SkitJobInput {
  script?: SkitScript;
  direction?: SkitDirectorResult["direction"];
  directorFallback?: string;
  beats?: SkitBeat[];
}

/** Dependensi yang bisa diganti di tes offline (LLM, TTS, render). */
export interface SkitWorkflowDeps {
  write: typeof runSkitWriterAgent;
  direct: typeof runSkitDirectorAgent;
  voice: (beats: SkitBeat[], dir: string, srcPrefix: string) => Promise<(SkitVoiceClip | null)[]>;
  render: typeof renderSkit;
  probe: (file: string) => Promise<{ seconds: number; hasAudio: boolean }>;
}

async function probeVideo(file: string): Promise<{ seconds: number; hasAudio: boolean }> {
  const { stdout } = await execFileAsync("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "json", file]);
  const info = JSON.parse(stdout) as { format?: { duration?: string }; streams?: Array<{ codec_type?: string }> };
  return { seconds: Number(info.format?.duration ?? 0), hasAudio: (info.streams ?? []).some((s) => s.codec_type === "audio") };
}

export const defaultSkitDeps: SkitWorkflowDeps = {
  write: runSkitWriterAgent,
  direct: runSkitDirectorAgent,
  voice: (beats, dir, srcPrefix) => synthSkitVoice(beats, { dir, srcPrefix }),
  render: renderSkit,
  probe: probeVideo,
};

/** Benang + punchline naskah skit terakhir dengan pola yang sama (maks 5), agar job baru tidak mengulanginya. */
async function recentScriptsForPattern(patternId: number, excludeJobId: string): Promise<Array<Pick<SkitScript, "thread" | "punchlineLink">>> {
  const jobs = await prisma.videoJob.findMany({
    where: { jobType: "SKIT", id: { not: excludeJobId } },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { skit: true },
  });
  return jobs
    .map((j) => j.skit as SkitJobData | null)
    .filter((s): s is SkitJobData & { script: SkitScript } => s?.patternId === patternId && !!s.script)
    .slice(0, 5)
    .map((s) => ({ thread: s.script.thread, punchlineLink: s.script.punchlineLink }));
}

/**
 * Alur job SKIT di atas FSM yang sama dengan pipeline lama (tanpa transisi
 * baru), tiap tahap menyimpan hasilnya di kolom `skit`:
 *   PLANNING         validasi masukan (pola, premis)
 *   GENERATING       agent penulis (naskah + lint aturan naskah)
 *   VALIDATING_JSON  agent sutradara (arahan + lint bidikan; gagal → arahan bawaan)
 *   ASSET_PROCESSING tidak ada aset eksternal (karakter & SFX vektor/sintetis)
 *   VOICE_PROCESSING Edge TTS dua suara + envelope mulut
 *   RENDERING        Remotion "Skit" + loudnorm
 *   QUALITY_REVIEW   cek deterministik (durasi sesuai, ada audio)
 *   READY_TO_RENDER → DONE
 */
export async function runSkitWorkflow(videoJobId: string, deps: SkitWorkflowDeps = defaultSkitDeps): Promise<void> {
  const job = await prisma.videoJob.findUniqueOrThrow({ where: { id: videoJobId } });
  const save = (data: SkitJobData) => prisma.videoJob.update({ where: { id: videoJobId }, data: { skit: data as object } });
  const note = (message: string) => logJobEvent({ videoJobId, source: "system", message }).catch(() => undefined);

  try {
    await transitionJob(videoJobId, "PLANNING");
    const input = SkitJobInputSchema.parse(job.skit ?? {});
    let data: SkitJobData = { patternId: input.patternId, ...(input.premise ? { premise: input.premise } : {}) };

    await transitionJob(videoJobId, "GENERATING");
    const usedScripts = await recentScriptsForPattern(input.patternId, videoJobId);
    const script = await deps.write({ videoJobId, patternId: input.patternId, premise: input.premise, usedScripts });
    data = { ...data, script };
    await save(data);
    await note(`naskah skit: pola ${script.pattern}, benang "${script.thread}", ${script.lines.length} baris`);

    await transitionJob(videoJobId, "VALIDATING_JSON");
    const directed = await deps.direct({ videoJobId, script });
    data = { ...data, direction: directed.direction, beats: directed.beats, ...(directed.fallbackReason ? { directorFallback: directed.fallbackReason.slice(0, 500) } : {}) };
    await save(data);
    if (directed.fallbackReason) await note("sutradara gagal; memakai arahan bawaan");

    await transitionJob(videoJobId, "ASSET_PROCESSING");

    await transitionJob(videoJobId, "VOICE_PROCESSING");
    const srcPrefix = `skit-jobs/${videoJobId}`;
    const voiceDir = path.join(env.storageRoot, "skit", videoJobId, "voice");
    const voice = await deps.voice(directed.beats, voiceDir, srcPrefix);

    await transitionJob(videoJobId, "RENDERING");
    const outputPath = path.join(env.storageRoot, "renders", videoJobId, "final.mp4");
    const rendered: SkitRenderResult = await deps.render({ jobId: videoJobId, beats: directed.beats, voice, pov: script.pov?.trim() || undefined, poster: cleanPoster(script.poster), voiceDir, srcPrefix, outputPath });

    await transitionJob(videoJobId, "QUALITY_REVIEW");
    const probed = await deps.probe(rendered.outputPath);
    if (!probed.hasAudio) throw new Error("hasil render skit tanpa audio");
    if (Math.abs(probed.seconds - rendered.durationSeconds) > 1) {
      throw new Error(`durasi render ${probed.seconds.toFixed(1)} dtk tidak sesuai rencana ${rendered.durationSeconds.toFixed(1)} dtk`);
    }

    await transitionJob(videoJobId, "READY_TO_RENDER");
    await prisma.videoJob.update({ where: { id: videoJobId }, data: { finalVideoPath: rendered.outputPath } });
    await transitionJob(videoJobId, "DONE");
    await note(`skit selesai: ${probed.seconds.toFixed(1)} dtk`);
    log.info({ videoJobId, seconds: probed.seconds }, "skit done");
  } catch (err) {
    log.error({ videoJobId, err: String(err) }, "skit workflow failed");
    if ((err as { code?: string })?.code === "WAITING_BUDGET") return; // sama dengan pipeline lama: tunggu reset harian
    const classified = classifyError(err);
    await logJobEvent({ videoJobId, source: "system", level: "error", message: `[${classified.kind}] ${classified.summary} — ${classified.action}` }).catch(() => undefined);
    await alertFromError(classified, { kind: "JOB_FAILED", title: `Skit ${videoJobId.slice(0, 8)} gagal`, videoJobId, detail: String(err) }).catch(() => undefined);
    await transitionJob(videoJobId, "FAILED", { errorMessage: String(err) }).catch(() =>
      prisma.videoJob.update({ where: { id: videoJobId }, data: { state: "FAILED", errorMessage: String(err) } }),
    );
  }
}
