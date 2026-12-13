import assert from "node:assert/strict";
import { classifyError } from "../core/ops/errors.js";

const cases: Array<{ name: string; err: unknown; stage?: string; kind: string; retryable: boolean }> = [
  { name: "ElevenLabs kuota habis", err: new Error('ElevenLabs HTTP 401: {"detail":{"code":"quota_exceeded","message":"You have 0 credits remaining"}}'), kind: "PROVIDER_QUOTA", retryable: false },
  { name: "anggaran harian", err: Object.assign(new Error("WAITING_BUDGET"), { code: "WAITING_BUDGET" }), kind: "BUDGET", retryable: true },
  { name: "429", err: Object.assign(new Error("Too Many Requests"), { status: 429 }), kind: "RATE_LIMIT", retryable: true },
  { name: "kunci tidak diatur", err: new Error("[openai] OPENAI_API_KEY not configured (live mode)"), kind: "PROVIDER_AUTH", retryable: false },
  { name: "401 biasa", err: new Error("HTTP 401 Unauthorized"), kind: "PROVIDER_AUTH", retryable: false },
  { name: "502 gateway", err: new Error("gateway HTTP 502 Bad Gateway"), kind: "PROVIDER_TRANSIENT", retryable: true },
  { name: "gateway Vikey no_provider_under_bid (402 transien)", err: new Error('ProviderError: [openai] HTTP 402: {"error":{"message":"This model is temporarily unavailable. Please try again later","code":"no_provider_under_bid"}}'), kind: "PROVIDER_TRANSIENT", retryable: true },
  { name: "jaringan putus", err: new Error("fetch failed: ECONNRESET"), kind: "PROVIDER_TRANSIENT", retryable: true },
  { name: "skema LLM", err: new Error("Schema validation failed: [{code: 'too_big'}]"), kind: "VALIDATION", retryable: true },
  { name: "snapshot basi", err: new Error("SNAPSHOT_STALE: storyboard berubah"), kind: "SNAPSHOT_STALE", retryable: false },
  { name: "render timeout", err: new Error("Remotion timed out after 300000ms"), stage: "render", kind: "RENDER", retryable: true },
  { name: "disk penuh", err: Object.assign(new Error("write failed"), { code: "ENOSPC" }), kind: "STORAGE", retryable: false },
  { name: "berkas hilang", err: new Error("remotion CLI tidak ditemukan (npm install di remotion/)"), kind: "RENDER", retryable: true },
  { name: "tak dikenal", err: new Error("boom"), kind: "UNKNOWN", retryable: true },
];
for (const c of cases) {
  const r = classifyError(c.err, c.stage);
  assert.equal(r.kind, c.kind, `${c.name}: kind ${r.kind} != ${c.kind}`);
  assert.equal(r.retryable, c.retryable, `${c.name}: retryable`);
  assert.ok(r.summary.length > 0 && r.action.length > 0, `${c.name}: ringkasan/tindakan wajib`);
}
// galat non-Error (string/objek) tidak boleh melempar
assert.equal(classifyError("quota_exceeded").kind, "PROVIDER_QUOTA");
assert.equal(classifyError(null).kind, "UNKNOWN");
console.log(`ops errors: PASS (${cases.length + 2} kasus)`);
