import { prisma } from "../db.js";
import {
  AUTO_PRESET_LABEL,
  computeQualityStats,
  type QualityStatsResult,
} from "./quality-stats.js";

/**
 * Tahap G lapisan Studio (DB): rating video + ringkasan kualitas.
 * Aturan penting:
 *  - Versi yang dicatat diambil dari AgentOutput agent "script" TERVALID
 *    TERBARU milik job (bukan VideoJob.workflowVersion yang hanya default
 *    statis "v1") supaya angka versi yang tercatat adalah yang BENAR-BENAR
 *    dipakai untuk naskah;
 *  - Snapshot versi + preset DIAMBIL SEKALI saat rating pertama disimpan;
 *    upsert berikutnya hanya mengubah rating/note (snapshot tidak ditimpa);
 *  - Rating boleh diberikan hanya pada job DONE.
 */

export class RatingError extends Error {
  constructor(public statusCode: number, message: string) {
    super(message);
    this.name = "RatingError";
  }
}

export interface ResolvedVersions {
  workflowVersion: string;
  promptVersion: string;
  schemaVersion: string;
}

const UNKNOWN_VERSIONS: ResolvedVersions = {
  workflowVersion: "tidak diketahui",
  promptVersion: "tidak diketahui",
  schemaVersion: "tidak diketahui",
};

/** Label grup versi untuk ringkasan (kompak, satu baris per kombinasi). */
export function versionLabel(v: ResolvedVersions): string {
  return `${v.workflowVersion} · ${v.promptVersion} · ${v.schemaVersion}`;
}

/**
 * Versi aktual milik job: dari AgentOutput agent "script" isValid=true
 * TERBARU (urut createdAt desc). Job tanpa naskah valid -> label "tidak
 * diketahui" (tetap bisa diberi rating; tidak menggagalkan apa pun).
 */
export async function resolveJobVersions(videoJobId: string): Promise<ResolvedVersions> {
  const outs = await prisma.agentOutput.findMany({
    where: { agentTask: { videoJobId, agentName: "script" }, isValid: true },
    orderBy: { createdAt: "desc" },
    take: 1,
    select: { workflowVersion: true, promptVersion: true, schemaVersion: true },
  });
  return outs[0] ?? { ...UNKNOWN_VERSIONS };
}

export interface RatingInfo {
  rating: { rating: number; note: string | null; createdAt: Date; updatedAt: Date } | null;
  /** Versi yang AKAN dicatat bila rating disimpan sekarang. */
  versions: ResolvedVersions;
  /** Preset job saat ini (untuk info); snapshot rating tetap yang tersimpan. */
  presetKey: string | null;
  /** Hanya job DONE yang boleh dinilai. */
  canRate: boolean;
}

export async function getRatingInfo(videoJobId: string): Promise<RatingInfo> {
  const job = await prisma.videoJob.findUnique({
    where: { id: videoJobId },
    select: { id: true, state: true, stylePresetKey: true },
  });
  if (!job) throw new RatingError(404, "video job tidak ditemukan");

  const [existing, versions] = await Promise.all([
    prisma.videoRating.findUnique({ where: { videoJobId } }),
    resolveJobVersions(videoJobId),
  ]);

  return {
    rating: existing
      ? { rating: existing.rating, note: existing.note, createdAt: existing.createdAt, updatedAt: existing.updatedAt }
      : null,
    versions,
    presetKey: job.stylePresetKey,
    canRate: job.state === "DONE",
  };
}

export interface UpsertRatingResult {
  created: boolean;
  rating: number;
  note: string | null;
  workflowVersion: string;
  promptVersion: string;
  schemaVersion: string;
  presetKey: string | null;
}

/**
 * Simpan (atau ubah) rating untuk job DONE. Snapshot versi/preset hanya
 * diisi saat CREATE — perubahan rating berikutnya tidak menimpanya.
 */
export async function rateJob(videoJobId: string, rating: number, note: string | null): Promise<UpsertRatingResult> {
  const job = await prisma.videoJob.findUnique({
    where: { id: videoJobId },
    select: { id: true, state: true, stylePresetKey: true },
  });
  if (!job) throw new RatingError(404, "video job tidak ditemukan");
  if (job.state !== "DONE") {
    throw new RatingError(409, "rating hanya untuk video yang sudah selesai (DONE)");
  }

  const versions = await resolveJobVersions(videoJobId);
  const existing = await prisma.videoRating.findUnique({ where: { videoJobId } });

  const row = existing
    ? await prisma.videoRating.update({
        where: { videoJobId },
        data: { rating, note }, // snapshot versi/preset sengaja TIDAK disentuh
      })
    : await prisma.videoRating.create({
        data: {
          videoJobId,
          rating,
          note,
          workflowVersion: versions.workflowVersion,
          promptVersion: versions.promptVersion,
          schemaVersion: versions.schemaVersion,
          presetKey: job.stylePresetKey,
        },
      });

  return {
    created: !existing,
    rating: row.rating,
    note: row.note,
    workflowVersion: row.workflowVersion ?? versions.workflowVersion,
    promptVersion: row.promptVersion ?? versions.promptVersion,
    schemaVersion: row.schemaVersion ?? versions.schemaVersion,
    presetKey: row.presetKey,
  };
}

export interface QualitySummary {
  total: number;
  avgOverall: number | null;
  /** Statistik per kombinasi versi (workflow · prompt · schema). */
  byVersion: QualityStatsResult;
  /** Statistik per preset (null -> "otomatis"). */
  byPreset: QualityStatsResult;
  confidence: QualitySummaryConfidence;
}

export type QualitySummaryConfidence = "clear" | "unclear" | "insufficient";

/** Ringkasan seluruh rating (termasuk rating videonya sudah dihapus). */
export async function qualitySummary(): Promise<QualitySummary> {
  const rows = await prisma.videoRating.findMany({
    select: {
      rating: true,
      workflowVersion: true,
      promptVersion: true,
      schemaVersion: true,
      presetKey: true,
    },
  });

  const mapped = rows.map((r) => ({
    rating: r.rating,
    version: versionLabel({
      workflowVersion: r.workflowVersion ?? "tidak diketahui",
      promptVersion: r.promptVersion ?? "tidak diketahui",
      schemaVersion: r.schemaVersion ?? "tidak diketahui",
    }),
    presetKey: r.presetKey,
  }));

  const byVersion = computeQualityStats(mapped, (r) => r.version);
  const byPreset = computeQualityStats(mapped, (r) => r.presetKey ?? AUTO_PRESET_LABEL);

  return {
    total: byVersion.total,
    avgOverall: byVersion.avgOverall,
    byVersion,
    byPreset,
    // confidence diambil dari sisi yang lebih informatif (versi biasanya
    // lebih sedikit grupnya daripada preset).
    confidence: byVersion.confidence === "insufficient" ? byPreset.confidence : byVersion.confidence,
  };
}
