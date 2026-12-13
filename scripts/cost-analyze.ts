/**
 * Fase 0 — analisa biaya satu video job.
 *
 *   npx tsx scripts/cost-analyze.ts <videoJobId>
 *
 * Mencetak biaya per tahap (script/storyboard/judge/review/...), per
 * promptVersion, per beat, dan memisahkan biaya yang TERBUANG (attempt gagal
 * schema/guard) dari biaya yang menghasilkan keluaran valid. Ini yang membuat
 * "Rp665 -> Rp525" bisa dibuktikan, bukan ditebak.
 */
import { prisma } from "../core/db.js";
import { summarizeCost, type CostEventLite, type AgentOutputLite } from "../core/cost/attribution.js";

const jobId = process.argv[2];
if (!jobId) {
  console.error("usage: npx tsx scripts/cost-analyze.ts <videoJobId>");
  process.exit(1);
}

const usd = (n: number) => `$${n.toFixed(4)}`;

async function main() {
  const job = await prisma.videoJob.findUnique({ where: { id: jobId }, select: { id: true, title: true, state: true } });
  if (!job) throw new Error(`videoJob ${jobId} tidak ditemukan`);

  const [events, outputs] = await Promise.all([
    prisma.costEvent.findMany({ where: { videoJobId: jobId }, orderBy: { createdAt: "asc" } }),
    prisma.agentOutput.findMany({
      where: { agentTask: { videoJobId: jobId } },
      select: { taskHash: true, attemptNumber: true, isValid: true },
    }),
  ]);

  const eventsLite: CostEventLite[] = events.map((e) => ({
    type: e.type,
    provider: e.provider,
    model: e.model,
    unitsUsed: e.unitsUsed,
    costUsd: e.costUsd,
    createdAt: e.createdAt,
    metadata: (e.metadata ?? null) as CostEventLite["metadata"],
  }));
  const outputsLite: AgentOutputLite[] = outputs.map((o) => ({ taskHash: o.taskHash, attemptNumber: o.attemptNumber, isValid: o.isValid }));

  const s = summarizeCost(eventsLite, outputsLite);

  console.log(`\n=== Biaya job ${job.id.slice(0, 8)} — ${job.title} [${job.state}] ===`);
  console.log(`total       : ${usd(s.totalUsd)}  (${s.events} event LLM/operasi)`);
  console.log(`wajib       : ${usd(s.byClass.required)}`);
  console.log(`QA          : ${usd(s.byClass.qa)}`);
  console.log(`retry buang : ${usd(s.byClass.retry)}  (${s.retry.count} event)`);
  console.log(`revisi      : ${usd(s.byClass.revision)}`);

  console.log("\n-- per tahap --");
  for (const [k, v] of Object.entries(s.byStage).sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(14)} ${usd(v)}`);

  console.log("\n-- per promptVersion --");
  for (const [k, v] of Object.entries(s.byPromptVersion).sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(28)} ${usd(v)}`);

  if (Object.keys(s.byBeat).length) {
    console.log("\n-- per beat (storyboard) --");
    for (const [k, v] of Object.entries(s.byBeat).sort((a, b) => Number(a[0]) - Number(b[0]))) console.log(`  beat ${k.padEnd(3)} ${usd(v)}`);
  }

  const wastePct = s.totalUsd > 0 ? (s.byClass.retry / s.totalUsd) * 100 : 0;
  console.log(`\npemborosan retry: ${wastePct.toFixed(1)}% dari total`);

  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error("cost-analyze GAGAL:", err);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
