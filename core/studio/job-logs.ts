import { prisma } from "../db.js";
import { childLogger } from "../logger/index.js";

/**
 * Tahap F lapisan Studio: log per job tanpa kunci.
 * Pesan DISARING dari pola kredensial sebelum disimpan — baris ini bisa
 * dibaca dari UI, jadi tidak boleh memuat API key/token apa pun.
 */

const log = childLogger("studio-job-logs");

export type JobLogSource = "api" | "batch" | "ideas" | "system";
export type JobLogLevel = "info" | "warn" | "error";

/** Pola kredensial: Bearer xxx / key=value / key: value / header API key. */
const KEY_PATTERNS: RegExp[] = [
  /\bbearer\s+\S+/gi, // "Bearer <token>" (lewat titik dua maupun langsung)
  /((?:x-)?api[-_]?key|apikey|authorization|token|secret|password|passwd|pwd|credential)s?(?:\s*[:=]\s*|\s+)\S+/gi,
  /(["']?)(sk|pk|rk)-[A-Za-z0-9_-]{8,}\1/gi, // kunci bergaya sk-/pk-/rk-
];

/** Token panjang non-angkaBiasa (>=40 char hex/base64/url-safe) dianggap rahasia. */
const LONG_TOKEN_PATTERN = /[A-Za-z0-9_\-]{40,}/g;

export function scrubSecrets(message: string): string {
  let out = String(message ?? "");
  for (const re of KEY_PATTERNS) out = out.replace(re, (_m, g1) => `${typeof g1 === "string" ? g1 : ""}[REDACTED]`);
  out = out.replace(LONG_TOKEN_PATTERN, "[REDACTED]");
  // potong panjang berlebih (menjaga baris log tetap ringkas)
  return out.slice(0, 2000);
}

export async function logJobEvent(input: {
  videoJobId?: string | null;
  source: JobLogSource;
  level?: JobLogLevel;
  message: string;
}): Promise<void> {
  try {
    await prisma.jobLog.create({
      data: {
        videoJobId: input.videoJobId ?? null,
        source: input.source,
        level: input.level ?? "info",
        message: scrubSecrets(input.message),
      },
    });
  } catch (err) {
    // log tidak boleh menggagalkan alur utama
    log.warn({ err: String(err) }, "gagal menulis job log");
  }
}

export async function listJobLogs(videoJobId: string, limit = 100) {
  return prisma.jobLog.findMany({
    where: { videoJobId },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(limit, 1), 300),
  });
}
