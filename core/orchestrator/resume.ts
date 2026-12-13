import { prisma } from "../db.js";
import { logJobEvent } from "../studio/job-logs.js";

/**
 * Checkpoint & lanjutkan (Sesi 3).
 *
 * Hasil tiap tahap berbayar sudah tersimpan: keluaran LLM di-cache per task hash
 * (agent_outputs), WAV suara memakai sidecar hash, klip render memakai cache
 * kunci. Karena itu "lanjutkan" cukup menyalakan ulang pipeline dari awal —
 * tahap yang sudah selesai terbaca dari cache (tanpa panggilan LLM/TTS/render
 * baru) dan pekerjaan berlanjut tepat di tahap yang gagal. Modul ini
 * menyediakan (a) laporan apa yang akan dipakai ulang dan (b) pengaktifan ulang
 * yang aman (hanya dari FAILED, tanpa job ganda).
 */
export type Stage = "planner" | "research" | "script" | "production" | "storyboard" | "review";
export type CheckpointReport = {
  videoJobId: string;
  state: string;
  failedAt: string | null;
  errorMessage: string | null;
  stages: Array<{ stage: Stage; label: string; done: boolean; calls: number; reusedOnRetry: boolean }>;
  voice: { scenesWithVoice: number; scenes: number };
  storyboards: { scenesWithStoryboard: number; scenes: number };
  /** ringkasan jujur untuk pengguna */
  summary: string;
};

const STAGES: Array<{ stage: Stage; label: string; match: (agent: string, prompt: string) => boolean }> = [
  { stage: "planner", label: "Perencanaan", match: (a) => a === "planner" },
  { stage: "research", label: "Riset", match: (a) => a === "research" },
  { stage: "script", label: "Naskah", match: (a) => a === "script" },
  { stage: "production", label: "Rencana produksi", match: (a, p) => a === "production" && !p.startsWith("storyboard") },
  { stage: "storyboard", label: "Storyboard (konsep/pola/juri)", match: (a, p) => a === "production" && p.startsWith("storyboard") },
  { stage: "review", label: "Review kualitas", match: (a) => a === "review" },
];

export async function checkpointReport(videoJobId: string): Promise<CheckpointReport | null> {
  const job = await prisma.videoJob.findUnique({
    where: { id: videoJobId },
    select: { id: true, state: true, errorMessage: true, scenes: { select: { voiceAssetPath: true, storyboardJson: true } } },
  });
  if (!job) return null;
  const outputs = await prisma.agentOutput.findMany({
    where: { isValid: true, agentTask: { videoJobId } },
    select: { promptVersion: true, agentTask: { select: { agentName: true } } },
  });
  const stages = STAGES.map((s) => {
    const calls = outputs.filter((o) => s.match(o.agentTask.agentName, o.promptVersion)).length;
    return { stage: s.stage, label: s.label, done: calls > 0, calls, reusedOnRetry: calls > 0 };
  });
  const scenes = job.scenes.length;
  const voice = { scenesWithVoice: job.scenes.filter((x) => Boolean(x.voiceAssetPath)).length, scenes };
  const storyboards = { scenesWithStoryboard: job.scenes.filter((x) => Boolean(x.storyboardJson)).length, scenes };
  const doneStages = stages.filter((s) => s.done);
  const firstMissing = stages.find((s) => !s.done);
  const reused = doneStages.reduce((n, s) => n + s.calls, 0);
  return {
    videoJobId,
    state: job.state,
    failedAt: job.state === "FAILED" ? (firstMissing?.label ?? "render/penyelesaian") : null,
    errorMessage: job.errorMessage,
    stages,
    voice,
    storyboards,
    summary: reused
      ? `${reused} keluaran LLM tersimpan; saat dilanjutkan dipakai ulang dari cache tanpa biaya baru. ${firstMissing ? `Pekerjaan berlanjut di: ${firstMissing.label}.` : "Pekerjaan berlanjut di render/penyelesaian."}`
      : "Belum ada keluaran tersimpan; melanjutkan sama dengan memulai dari awal.",
  };
}

export type ResumeResult = { ok: true; queuedJobId: string; reused: number } | { ok: false; reason: string; code: "NOT_FOUND" | "NOT_FAILED" };

/** Nyalakan ulang job FAILED. `enqueue` disuntik (tes/produksi). */
export async function resumeFailedJob(videoJobId: string, enqueue: (jobId: string, data: { videoJobId: string }) => Promise<{ id?: string | null }>): Promise<ResumeResult> {
  const job = await prisma.videoJob.findUnique({ where: { id: videoJobId }, select: { state: true } });
  if (!job) return { ok: false, code: "NOT_FOUND", reason: "video job tidak ditemukan" };
  if (job.state !== "FAILED") return { ok: false, code: "NOT_FAILED", reason: `hanya job FAILED yang dapat dilanjutkan (status sekarang ${job.state})` };
  const report = await checkpointReport(videoJobId);
  // Klaim atomik: hanya satu permintaan yang berhasil mengubah FAILED → CREATED.
  const claimed = await prisma.videoJob.updateMany({ where: { id: videoJobId, state: "FAILED" }, data: { state: "CREATED", errorMessage: null } });
  if (claimed.count !== 1) return { ok: false, code: "NOT_FAILED", reason: "job sudah dilanjutkan oleh permintaan lain" };
  const reused = report?.stages.reduce((n, s) => n + s.calls, 0) ?? 0;
  await logJobEvent({ videoJobId, source: "api", level: "info", message: `Dilanjutkan dari checkpoint: ${reused} keluaran LLM tersimpan dipakai ulang${report?.failedAt ? `; gagal di ${report.failedAt}` : ""}` }).catch(() => undefined);
  const queued = await enqueue(`${videoJobId}:resume:${Date.now()}`, { videoJobId });
  return { ok: true, queuedJobId: String(queued.id ?? ""), reused };
}
