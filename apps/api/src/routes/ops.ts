import { FastifyInstance } from "fastify";
import type { Queue } from "bullmq";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "../../../../core/db.js";
import { listAlerts, raiseAlert } from "../../../../core/ops/alerts.js";
import { readMetrics } from "../../../../core/ops/metrics.js";
import { lastCanary } from "../../../../core/ops/canary.js";
import { RESOLVER_VERSION } from "../../../../core/storyboard/commit.js";
import { tokenManifest } from "../../../../core/storyboard/tokens.js";
import { STORYBOARD_COMPOSITION_VERSION } from "../../../../core/ops/provenance.js";

/**
 * Fase 8 — operasional.
 *   GET  /studio/metrics      antrian, status job, biaya 24 jam, cache hit ratio, durasi render, canary
 *   GET  /metrics             format teks Prometheus
 *   GET  /studio/alerts       peringatan terbaru
 *   GET  /studio/canary       hasil canary terakhir
 *   POST /studio/canary       antre canary (?rebaseline=1 merekam ulang baseline)
 *   GET  /studio/migrations   status versi resolver/style bible pada storyboard tersimpan
 *   GET  /studio/licenses     manifest lisensi komponen
 */
async function queueCounts() {
  const q = await import("../../../../core/queue.js");
  const entries: Array<[string, Queue<any>]> = [
    ["agent", q.agentQueue],
    ["render", q.renderQueue],
    ["moodboard", q.moodboardQueue],
    ["revise", q.reviseQueue],
    ["ideas", q.ideasQueue],
  ];
  const out: Record<string, Record<string, number>> = {};
  for (const [name, queue] of entries) {
    try { out[name] = await queue.getJobCounts("waiting", "active", "delayed", "failed", "completed"); } catch { out[name] = {}; }
  }
  return out;
}

async function collect() {
  const since = new Date(Date.now() - 24 * 3600 * 1000);
  const [queues, jobsByState, cost, metrics, canary, alerts, costByStageRaw, costByPromptRaw] = await Promise.all([
    queueCounts(),
    prisma.videoJob.groupBy({ by: ["state"], _count: { _all: true } }),
    prisma.costEvent.groupBy({ by: ["type"], where: { createdAt: { gte: since } }, _sum: { costUsd: true }, _count: { _all: true } }),
    readMetrics(),
    lastCanary(),
    listAlerts(20),
    // Fase 0: agregasi metadata atribusi (tahap & promptVersion) untuk 24 jam.
    prisma.$queryRaw<Array<{ stage: string; usd: number }>>`
      SELECT COALESCE(metadata->>'stage', metadata->>'agent', 'unknown') AS stage, COALESCE(SUM(cost_usd), 0)::numeric(10,6) AS usd
      FROM cost_events WHERE created_at >= ${since} AND type = 'LLM_GENERATION'
      GROUP BY 1 ORDER BY usd DESC`,
    prisma.$queryRaw<Array<{ prompt_version: string; usd: number }>>`
      SELECT COALESCE(metadata->>'promptVersion', 'unknown') AS prompt_version, COALESCE(SUM(cost_usd), 0)::numeric(10,6) AS usd
      FROM cost_events WHERE created_at >= ${since} AND type = 'LLM_GENERATION'
      GROUP BY 1 ORDER BY usd DESC`,
  ]);
  return {
    time: new Date().toISOString(),
    versions: { resolver: RESOLVER_VERSION, styleBible: tokenManifest().version, composition: STORYBOARD_COMPOSITION_VERSION },
    queues,
    jobsByState: Object.fromEntries(jobsByState.map((r) => [r.state, r._count._all])),
    cost24h: {
      totalUsd: Number(cost.reduce((s, r) => s + (r._sum.costUsd ?? 0), 0).toFixed(4)),
      byType: Object.fromEntries(cost.map((r) => [r.type, { usd: Number((r._sum.costUsd ?? 0).toFixed(4)), events: r._count._all }])),
      // Fase 0: biaya 24 jam per tahap dan per promptVersion (dari metadata).
      byStage: Object.fromEntries(costByStageRaw.map((r) => [r.stage, Number(r.usd)])),
      byPromptVersion: Object.fromEntries(costByPromptRaw.map((r) => [r.prompt_version, Number(r.usd)])),
    },
    render: { cacheHitRatio: metrics.cacheHitRatio, seconds: metrics.renderSeconds },
    counters: metrics.counters,
    canary,
    alertsRecent: alerts.length,
    lastAlert: alerts[0] ?? null,
  };
}

export async function opsRoutes(app: FastifyInstance) {
  app.get("/studio/metrics", async () => collect());

  app.get("/metrics", async (_req, reply) => {
    const m = await collect();
    const lines: string[] = [];
    const g = (name: string, help: string, value: number | null, labels = "") => {
      if (value === null || Number.isNaN(value)) return;
      lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} gauge`, `${name}${labels} ${value}`);
    };
    for (const [qname, counts] of Object.entries(m.queues)) {
      for (const [state, n] of Object.entries(counts)) {
        lines.push(`vikey_queue_jobs{queue="${qname}",state="${state}"} ${n}`);
      }
    }
    for (const [state, n] of Object.entries(m.jobsByState)) lines.push(`vikey_jobs{state="${state}"} ${n}`);
    g("vikey_cost_usd_24h", "Biaya 24 jam terakhir (USD)", m.cost24h.totalUsd);
    g("vikey_render_cache_hit_ratio", "Rasio cache hit scene render", m.render.cacheHitRatio);
    g("vikey_render_seconds_avg", "Rata-rata detik render (50 terakhir)", m.render.seconds.avg);
    g("vikey_render_seconds_p95", "P95 detik render (50 terakhir)", m.render.seconds.p95);
    for (const [k, v] of Object.entries(m.counters)) lines.push(`vikey_${k}_total ${v}`);
    g("vikey_canary_ok", "Canary render terakhir lulus (1/0)", m.canary ? (m.canary.ok ? 1 : 0) : null);
    reply.header("Content-Type", "text/plain; version=0.0.4");
    return lines.join("\n") + "\n";
  });

  app.get("/studio/alerts", async (req) => {
    const limit = Math.min(100, Math.max(1, Number((req.query as { limit?: string }).limit ?? 50)));
    return { alerts: await listAlerts(limit) };
  });

  // Uji jalur peringatan (daftar + webhook) tanpa menunggu kegagalan nyata.
  app.post("/studio/alerts/test", async (_req, reply) => {
    const alert = await raiseAlert({ kind: "JOB_FAILED", severity: "info", title: "Tes peringatan Vikey", detail: "Ini peringatan uji dari POST /studio/alerts/test; abaikan." });
    reply.status(alert ? 201 : 200);
    return { delivered: Boolean(alert), webhookConfigured: Boolean(process.env.ALERT_WEBHOOK_URL), alert };
  });

  // Katalog preset gerak (untuk dropdown edit cepat di UI): id, jenis, ringkasan, elemen yang berlaku.
  app.get("/studio/motion-presets", async () => {
    const { loadMotionCatalog } = await import("../../../../core/motion/preset-schema.js");
    const cat = loadMotionCatalog();
    return { catalogVersion: cat.catalogVersion, presets: cat.presets.map((p) => ({ id: p.id, kind: p.kind, summary: p.summary, targets: p.targets })) };
  });

  // Status saldo/kuota provider LLM: bukti terakhir (berhasil / ditolak karena saldo), bukan angka saldo.
  app.get("/studio/provider-status", async () => {
    const { getProviderStatus } = await import("../../../../core/ops/provider-status.js");
    return getProviderStatus();
  });

  app.get("/studio/canary", async () => ({ canary: await lastCanary() }));

  app.post("/studio/canary", async (req, reply) => {
    const rebaseline = ["1", "true"].includes(String((req.query as { rebaseline?: string }).rebaseline ?? ""));
    const { renderQueue } = await import("../../../../core/queue.js");
    const job = await renderQueue.add("canary", { videoJobId: "canary", canary: true, rebaseline }, { jobId: `canary-${Date.now()}`, attempts: 1 });
    reply.status(202);
    return { canaryJobId: job.id, rebaseline, resultUrl: "/studio/canary" };
  });

  app.get("/studio/migrations", async () => {
    // Versi terbaru tiap scene vs versi resolver/style bible yang berlaku sekarang.
    const rows = await prisma.$queryRaw<Array<{ resolver_version: string | null; n: bigint }>>`
      SELECT v.resolver_version, COUNT(*)::bigint AS n
      FROM storyboard_versions v
      JOIN (SELECT scene_id, MAX(version) AS mv FROM storyboard_versions GROUP BY scene_id) l
        ON l.scene_id = v.scene_id AND l.mv = v.version
      GROUP BY v.resolver_version`;
    const byResolver = Object.fromEntries(rows.map((r) => [r.resolver_version ?? "(kosong)", Number(r.n)]));
    const stale = Object.entries(byResolver).filter(([v]) => v !== RESOLVER_VERSION).reduce((s, [, n]) => s + n, 0);
    return {
      current: { resolver: RESOLVER_VERSION, styleBible: tokenManifest().version, composition: STORYBOARD_COMPOSITION_VERSION },
      latestVersionsByResolver: byResolver,
      staleScenes: stale,
      action: stale ? "Jalankan `npx tsx scripts/migrate-storyboards.ts` (dry-run) lalu `--apply`." : "Tidak ada migrasi diperlukan.",
    };
  });

  app.get("/studio/licenses", async (_req, reply) => {
    try {
      return JSON.parse(await readFile(path.resolve(process.cwd(), "config", "licenses.json"), "utf8"));
    } catch {
      reply.status(404);
      return { error: "config/licenses.json tidak ditemukan" };
    }
  });
}
