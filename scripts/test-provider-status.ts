/** Saldo/kuota provider: klasifikasi galat 402, status Redis, validasi callout — tes offline (Redis lokal). */
import { classifyError } from "../core/ops/errors.js";
import { getProviderStatus, markProviderOk, markProviderQuota, parseAvailable } from "../core/ops/provider-status.js";
import { calloutRelatesToRegion, choiceIntegrityIssue, PatternChoiceSchema } from "../core/storyboard/patterns.js";
import { withRedis } from "../core/ops/redis.js";

// prefix terpisah (dibaca saat dipakai) → tes TIDAK menyentuh kunci produksi
process.env.OPS_REDIS_PREFIX = `vikey:test:${process.pid}`;

let failed = 0;
const ok = (c: boolean, n: string, x = "") => { console.log(`${c ? "ok  " : "FAIL"} ${n}${x ? " — " + x : ""}`); if (!c) failed++; };

const msg = 'ProviderError: [openai] HTTP 402: {"error":{"message":"Insufficient balance. Required: Rp12.600000, Available: Rp3.019306","type":"insufficient_balance_error","code":"insufficient_balance"}}';
const c = classifyError(new Error(msg));
ok(c.kind === "PROVIDER_QUOTA" && c.severity === "critical" && !c.retryable, "402 saldo habis → PROVIDER_QUOTA kritis, tidak diulang");
ok(classifyError(new Error("HTTP 402 payment required")).kind === "PROVIDER_QUOTA", "HTTP 402 apa pun → kuota");
ok(parseAvailable(msg) === "Rp3.019306", "saldo tersedia diparse", String(parseAvailable(msg)));
ok(parseAvailable("Available: Rp-63.940694") === "Rp-63.940694", "saldo negatif diparse");

await withRedis(async (r) => { await r.del(`${process.env.OPS_REDIS_PREFIX}:provider:ok`, `${process.env.OPS_REDIS_PREFIX}:provider:quota`); });
ok((await getProviderStatus()).state === "unknown", "awal: unknown");
await markProviderOk(Date.now() - 60_000);
ok((await getProviderStatus()).state === "ok", "panggilan sukses → ok");
await markProviderQuota(msg, Date.now());
const s = await getProviderStatus();
ok(s.state === "quota" && s.availableText === "Rp3.019306", "penolakan terbaru → quota + saldo terlihat");
await markProviderOk(Date.now() + 5_000);
ok((await getProviderStatus()).state === "ok", "sukses setelah itu → pulih ke ok");
await withRedis(async (r) => { await r.del(`${process.env.OPS_REDIS_PREFIX}:provider:ok`, `${process.env.OPS_REDIS_PREFIX}:provider:quota`); });

/* callout ↔ bagian */
const region = { id: "anggaran", label: "Anggaran" };
ok(calloutRelatesToRegion("Anggaran harian", region), "callout menamai bagian: lolos");
ok(!calloutRelatesToRegion("Objektif Penjualan", { id: "buat", label: "Buat kampanye" }), "callout menunjuk bagian lain: ditolak");
ok(calloutRelatesToRegion("Tombol buat", { id: "buat", label: "Buat kampanye" }), "kata 'buat' cocok dengan label");
const assets = { "meta-ads": { device: "browser", regions: [{ id: "buat", label: "Buat kampanye" }, { id: "anggaran", label: "Anggaran" }] } };
const mk = (text: string, region: string) => PatternChoiceSchema.parse({ pattern: "screen-demo", slots: { heading: { text: "Atur anggaran", accent: [] }, assetId: "meta-ads", focus: [{ region }], callouts: [{ region, text }] } });
ok(choiceIntegrityIssue(mk("Objektif Penjualan", "buat"), "vo", assets) !== null, "integritas pola menolak callout salah makna");
ok(choiceIntegrityIssue(mk("Anggaran harian", "anggaran"), "vo", assets) === null, "integritas pola menerima callout yang tepat");
console.log(failed ? `\n${failed} GAGAL` : "\nsemua lulus");
process.exit(failed ? 1 : 0);
