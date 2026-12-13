/**
 * Fase 8 — klasifikasi galat pipeline.
 *
 * Tujuan: membedakan galat yang BOLEH diulang (jaringan/5xx/timeout) dari yang
 * tidak (kuota habis, validasi, konfigurasi, snapshot basi), dan memberi
 * operator pesan + tindakan yang jelas. Murni (tanpa I/O) → mudah diuji.
 */
export type ErrorKind =
  | "PROVIDER_QUOTA" // kredit/kuota/anggaran habis — ulang tidak membantu sampai diisi
  | "PROVIDER_AUTH" // kunci salah/dicabut
  | "PROVIDER_TRANSIENT" // 5xx, timeout, jaringan putus — aman diulang
  | "RATE_LIMIT" // 429 — ulang dengan jeda
  | "BUDGET" // anggaran harian internal (WAITING_BUDGET)
  | "VALIDATION" // keluaran LLM/skema tidak valid
  | "SNAPSHOT_STALE" // snapshot basi / scene belum LOCKED
  | "RENDER" // Remotion/FFmpeg/browser
  | "STORAGE" // disk penuh / izin
  | "CONFIG" // env/model/binary tidak ada
  | "UNKNOWN";

export interface ClassifiedError {
  kind: ErrorKind;
  retryable: boolean;
  severity: "info" | "warn" | "error" | "critical";
  /** pesan ringkas untuk operator */
  summary: string;
  /** tindakan yang disarankan */
  action: string;
}

const has = (text: string, ...needles: string[]) => needles.some((n) => text.includes(n));

export function classifyError(err: unknown, stage?: string): ClassifiedError {
  const anyErr = err as { code?: unknown; status?: unknown; statusCode?: unknown; message?: unknown } | null;
  const message = String(anyErr?.message ?? err ?? "");
  const t = message.toLowerCase();
  const code = String(anyErr?.code ?? "");
  const status = Number(anyErr?.status ?? anyErr?.statusCode ?? NaN);
  const httpIn = (s: string) => {
    const m = /http\s*(\d{3})/i.exec(s);
    return m ? Number(m[1]) : NaN;
  };
  const http = Number.isFinite(status) ? status : httpIn(message);

  if (code === "WAITING_BUDGET" || t.includes("waiting_budget")) {
    return { kind: "BUDGET", retryable: true, severity: "warn", summary: "Anggaran harian habis; job menunggu reset.", action: "Naikkan DAILY_BUDGET_* atau tunggu reset harian." };
  }
  if (has(t, "no_provider_under_bid") || (http === 402 && has(t, "temporarily unavailable"))) {
    // Fase 7 (live): gateway Vikey memakai 402 untuk "sementara tidak ada
    // provider pada harga bid" — ini transien (bukan kredit habis), aman diulang.
    return { kind: "PROVIDER_TRANSIENT", retryable: true, severity: "warn", summary: "Gateway provider sementara tanpa upstream untuk model ini.", action: "Ulang otomatis dengan jeda; bila sering, ganti model di config/models.json." };
  }
  if (http === 402 || has(t, "quota_exceeded", "insufficient_quota", "insufficient_balance", "insufficient balance", "top up your balance", "insufficient credits", "credits remaining", "out of credits", "billing", "exceeds your quota")) {
    return { kind: "PROVIDER_QUOTA", retryable: false, severity: "critical", summary: "Kuota/kredit provider habis.", action: "Isi kredit provider atau ganti VOICE_PROVIDER/model; mengulang tidak membantu." };
  }
  if (has(t, "snapshot_stale", "snapshot_not_found", "no_snapshot", "scenes_not_locked")) {
    return { kind: "SNAPSHOT_STALE", retryable: false, severity: "warn", summary: "Snapshot LOCKED basi atau belum ada.", action: "Approve + lock scene lalu jalankan video-lock ulang." };
  }
  if (http === 429 || has(t, "rate limit", "too many requests")) {
    return { kind: "RATE_LIMIT", retryable: true, severity: "warn", summary: "Provider membatasi laju permintaan.", action: "Ulang dengan jeda; kurangi paralelisme bila sering." };
  }
  if (http === 401 || http === 403 || has(t, "invalid api key", "incorrect api key", "unauthorized", "api_key not configured", "not configured (live mode)")) {
    return { kind: "PROVIDER_AUTH", retryable: false, severity: "critical", summary: "Autentikasi provider gagal atau kunci tidak diatur.", action: "Periksa kunci API di .env.local dan gateway." };
  }
  if (code === "ENOSPC" || code === "EACCES" || has(t, "no space left", "permission denied")) {
    return { kind: "STORAGE", retryable: false, severity: "critical", summary: "Penyimpanan penuh atau tidak dapat ditulis.", action: "Bebaskan disk (cleanup) atau perbaiki izin volume." };
  }
  if ((http >= 500 && http < 600) || has(t, "econnreset", "etimedout", "enotfound", "eai_again", "socket hang up", "fetch failed", "network", "timeout", "timed out", "temporarily unavailable", "bad gateway", "service unavailable")) {
    // timeout dari render dicatat sebagai RENDER di bawah (stage render)
    if (stage === "render" && has(t, "timeout", "timed out")) {
      return { kind: "RENDER", retryable: true, severity: "error", summary: "Render melewati batas waktu.", action: "Naikkan REMOTION_TIMEOUT_S atau kurangi paralelisme/beban." };
    }
    return { kind: "PROVIDER_TRANSIENT", retryable: true, severity: "warn", summary: "Gangguan jaringan/provider sementara.", action: "Aman diulang otomatis." };
  }
  if (has(t, "schema validation failed", "was not valid json", "zoderror", "invalid_type", "too_big", "too_small", "invalid_enum_value", "unrecognized_key") || stage === "validate") {
    return { kind: "VALIDATION", retryable: true, severity: "warn", summary: "Keluaran model tidak sesuai skema.", action: "Ulang/eskalasi model; periksa prompt bila berulang." };
  }
  if (stage === "render" || has(t, "remotion", "ffmpeg", "chromium", "browser", "composition", "renderstill", "rendermedia", "bundle")) {
    return { kind: "RENDER", retryable: true, severity: "error", summary: "Render gagal.", action: "Periksa log render-worker; browser/bundle/FFmpeg." };
  }
  if (has(t, "enoent", "tidak ditemukan", "not found", "env ", "missing env", "model route")) {
    return { kind: "CONFIG", retryable: false, severity: "error", summary: "Konfigurasi/biner/berkas tidak ditemukan.", action: "Periksa env, image, dan jalur berkas." };
  }
  return { kind: "UNKNOWN", retryable: true, severity: "error", summary: message.slice(0, 160) || "Galat tidak dikenal.", action: "Periksa log lengkap." };
}
