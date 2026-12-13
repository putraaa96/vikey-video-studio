/** Checkpoint + lanjutkan job FAILED — tes terhadap DB lokal (tanpa LLM/queue nyata). */
import { prisma } from "../core/db.js";
import { checkpointReport, resumeFailedJob } from "../core/orchestrator/resume.js";

let failed = 0;
const ok = (c: boolean, n: string, x = "") => { console.log(`${c ? "ok  " : "FAIL"} ${n}${x ? " — " + x : ""}`); if (!c) failed++; };

const job = await prisma.videoJob.create({ data: { title: "[TEST] resume", topic: "uji resume", state: "FAILED", errorMessage: "ProviderError: HTTP 402" } });
try {
  const mk = async (agentName: string, promptVersion: string, n: number) => {
    const t = await prisma.agentTask.create({ data: { videoJobId: job.id, agentName, taskHash: `test-${job.id}-${agentName}-${promptVersion}-${n}`, status: "SUCCEEDED" } });
    await prisma.agentOutput.create({ data: { agentTaskId: t.id, taskHash: t.taskHash, attemptNumber: 1, workflowVersion: "v1.9", promptVersion, modelVersion: "test/x", schemaVersion: "4.1", outputJson: {}, isValid: true } });
  };
  await mk("planner", "v1", 1);
  await mk("research", "v1", 1);
  await mk("script", "v1", 1);
  await mk("production", "v3", 1);
  await mk("production", "storyboard-concept-v1", 1);
  await mk("production", "storyboard-concept-v1", 2);

  const rep = await checkpointReport(job.id);
  ok(rep?.state === "FAILED" && rep.stages.find((s) => s.stage === "script")?.done === true, "laporan: tahap naskah tersimpan");
  ok(rep?.stages.find((s) => s.stage === "storyboard")?.calls === 2 && rep.stages.find((s) => s.stage === "production")?.calls === 1, "laporan: panggilan storyboard dan produksi dipisah");
  ok(rep?.failedAt === "Review kualitas", "laporan: lanjut di tahap pertama yang belum ada", String(rep?.failedAt));
  ok(/tanpa biaya baru/.test(rep?.summary ?? ""), "ringkasan menjelaskan pemakaian ulang");

  const calls: Array<{ jobId: string; data: unknown }> = [];
  const enqueue = async (jobId: string, data: { videoJobId: string }) => { calls.push({ jobId, data }); return { id: jobId }; };
  const r1 = await resumeFailedJob(job.id, enqueue);
  ok(r1.ok && calls.length === 1 && r1.reused === 6, "lanjutkan: antre sekali, 6 keluaran dipakai ulang");
  const after = await prisma.videoJob.findUnique({ where: { id: job.id } });
  ok(after?.state === "CREATED" && after.errorMessage === null, "status kembali CREATED dan galat dibersihkan");
  const r2 = await resumeFailedJob(job.id, enqueue);
  ok(!r2.ok && r2.code === "NOT_FAILED" && calls.length === 1, "permintaan kedua ditolak (tidak ada job ganda)");
  const r3 = await resumeFailedJob("00000000-0000-0000-0000-000000000000", enqueue);
  ok(!r3.ok && r3.code === "NOT_FOUND", "job tak dikenal → NOT_FOUND");
  // balapan: dua permintaan serentak pada job FAILED baru
  await prisma.videoJob.update({ where: { id: job.id }, data: { state: "FAILED" } });
  const race = await Promise.all([resumeFailedJob(job.id, enqueue), resumeFailedJob(job.id, enqueue)]);
  ok(race.filter((x) => x.ok).length === 1, "balapan: hanya satu permintaan yang menang", `antre=${calls.length}`);
  const logs = await prisma.jobLog.count({ where: { videoJobId: job.id } }).catch(() => -1);
  ok(logs !== 0, "peristiwa lanjutkan dicatat di log job", String(logs));
} finally {
  await prisma.videoJob.delete({ where: { id: job.id } }).catch(() => undefined);
  await prisma.$disconnect();
}
console.log(failed ? `\n${failed} GAGAL` : "\nsemua lulus");
process.exit(failed ? 1 : 0);
