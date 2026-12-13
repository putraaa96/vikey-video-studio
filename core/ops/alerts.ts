import { createHash } from "node:crypto";
import { childLogger } from "../logger/index.js";
import { scrubSecrets } from "../studio/job-logs.js";
import { withRedis } from "./redis.js";
import type { ClassifiedError } from "./errors.js";

const log = childLogger("alerts");

export type AlertKind =
  | "JOB_FAILED"
  | "RENDER_FAILED"
  | "REVISION_FAILED"
  | "CANARY_FAILED"
  | "PROVIDER_QUOTA"
  | "PROVIDER_AUTH"
  | "BUDGET"
  | "STORAGE";

export interface Alert {
  id: string;
  at: string;
  kind: AlertKind;
  severity: "info" | "warn" | "error" | "critical";
  title: string;
  detail: string;
  videoJobId?: string;
  errorKind?: string;
  action?: string;
}

const PREFIX = process.env.OPS_REDIS_PREFIX ?? "vikey:ops";
const LIST_KEY = `${PREFIX}:alerts`;
const MAX_ALERTS = 100;
const COOLDOWN_S = Math.max(0, parseInt(process.env.ALERT_COOLDOWN_S ?? "300", 10));

/**
 * Catat peringatan operasional: daftar Redis (dibaca GET /studio/alerts),
 * log, dan webhook opsional (ALERT_WEBHOOK_URL, JSON POST). Dedup dengan
 * cooldown per (kind, videoJobId|judul). Tidak pernah melempar.
 */
export async function raiseAlert(input: Omit<Alert, "id" | "at">): Promise<Alert | null> {
  const alert: Alert = {
    ...input,
    title: scrubSecrets(input.title).slice(0, 200),
    detail: scrubSecrets(input.detail).slice(0, 800),
    id: createHash("sha1").update(`${Date.now()}-${Math.random()}`).digest("hex").slice(0, 12),
    at: new Date().toISOString(),
  };
  const dedupKey = `${PREFIX}:alert-cooldown:${input.kind}:${input.videoJobId ?? createHash("sha1").update(input.title).digest("hex").slice(0, 12)}`;

  const fresh = await withRedis(async (r) => {
    if (COOLDOWN_S > 0) {
      const ok = await r.set(dedupKey, "1", "EX", COOLDOWN_S, "NX");
      if (ok !== "OK") return false;
    }
    await r.lpush(LIST_KEY, JSON.stringify(alert));
    await r.ltrim(LIST_KEY, 0, MAX_ALERTS - 1);
    return true;
  });
  // Redis tak tersedia → tetap log + webhook (jangan diam)
  if (fresh === false) return null;

  const logFn = input.severity === "critical" || input.severity === "error" ? log.error : log.warn;
  logFn.call(log, { kind: input.kind, videoJobId: input.videoJobId, errorKind: input.errorKind }, `ALERT: ${alert.title}`);

  const url = process.env.ALERT_WEBHOOK_URL;
  if (url) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: `[${alert.severity.toUpperCase()}] ${alert.title}`, alert }), signal: ctrl.signal });
      clearTimeout(timer);
    } catch (err) {
      log.warn({ err: String(err).slice(0, 120) }, "webhook alert gagal (diabaikan)");
    }
  }
  return alert;
}

export async function listAlerts(limit = 50): Promise<Alert[]> {
  const rows = await withRedis((r) => r.lrange(LIST_KEY, 0, Math.max(0, limit - 1)));
  return (rows ?? []).map((s) => { try { return JSON.parse(s) as Alert; } catch { return null; } }).filter((x): x is Alert => x !== null);
}

/** Alert dari hasil klasifikasi galat. */
export function alertFromError(c: ClassifiedError, ctx: { kind: AlertKind; title: string; videoJobId?: string; detail: string }): Promise<Alert | null> {
  const kind: AlertKind = c.kind === "PROVIDER_QUOTA" ? "PROVIDER_QUOTA" : c.kind === "PROVIDER_AUTH" ? "PROVIDER_AUTH" : c.kind === "STORAGE" ? "STORAGE" : c.kind === "BUDGET" ? "BUDGET" : ctx.kind;
  return raiseAlert({ kind, severity: c.severity, title: `${ctx.title}: ${c.summary}`, detail: ctx.detail, videoJobId: ctx.videoJobId, errorKind: c.kind, action: c.action });
}
