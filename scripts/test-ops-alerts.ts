import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

// webhook lokal: memastikan payload, penyaringan rahasia, dan bahwa kegagalan webhook tidak melempar
const received: Array<{ text: string; alert: Record<string, unknown> }> = [];
const server = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => { received.push(JSON.parse(body)); res.end("ok"); });
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const port = (server.address() as AddressInfo).port;
process.env.ALERT_WEBHOOK_URL = `http://127.0.0.1:${port}/hook`;
process.env.OPS_REDIS_PREFIX = "vikey:test:ops"; // jangan mencemari daftar alert stack
process.env.ALERT_COOLDOWN_S = "0"; // dedup dimatikan; dedup diuji lewat Redis di lingkungan stack

const { raiseAlert } = await import("../core/ops/alerts.js");
const a = await raiseAlert({
  kind: "JOB_FAILED", severity: "critical", title: "Job abc gagal", videoJobId: "job-1",
  detail: "HTTP 401 Authorization: Bearer sk-live-abcdefghijklmnop failed; api_key=SECRETVALUE123",
});
assert.ok(a, "alert harus dibuat");
assert.equal(received.length, 1, "webhook harus menerima 1 payload");
assert.match(received[0].text, /^\[CRITICAL\] Job abc gagal/);
const detail = String(received[0].alert.detail);
assert.ok(!detail.includes("sk-live-abcdefghijklmnop"), "kunci tidak boleh bocor");
assert.ok(!detail.includes("SECRETVALUE123"), "api_key tidak boleh bocor");

// webhook mati → tidak melempar
process.env.ALERT_WEBHOOK_URL = "http://127.0.0.1:1/hook";
const b = await raiseAlert({ kind: "RENDER_FAILED", severity: "error", title: "Render gagal", detail: "x" });
assert.ok(b, "alert tetap dicatat walau webhook mati");
server.close();
console.log("ops alerts: PASS (payload, penyaringan rahasia, webhook mati tidak melempar)");
process.exit(0);
