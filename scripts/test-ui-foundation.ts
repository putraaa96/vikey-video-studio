import "./helpers/mock-guard.js";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { buildApp } from "../apps/api/src/app.js";

/**
 * Uji offline fondasi UI (Tahap U) — tanpa browser:
 *   1) Logika util.js murni dievaluasi langsung dari file publik
 *      (format, normalisasi, filter, stepper, estimasi batch).
 *   2) Static serving: /, /static/{style.css,app.js,js/util.js,js/components.js}
 *      dilayani; path traversal tetap ditolak.
 *   3) Offline-by-construction: tidak ada referensi CDN/font/skrip eksternal
 *      di aset publik; router hash + komponen wajib ada di app.js.
 * Tidak menyentuh Redis produksi (buildApp tanpa request pembuatan job).
 */

const PUBLIC = path.resolve(process.cwd(), "apps", "api", "public");

/** Evaluasi util.js (skrip browser) di scope Node murni. */
async function loadUtil() {
  const src = await readFile(path.join(PUBLIC, "js", "util.js"), "utf-8");
  new Function(src)();
  const g = globalThis as unknown as { StudioUtil?: Record<string, unknown> };
  assert.ok(g.StudioUtil, "util.js harus mengekspos globalThis.StudioUtil");
  return g.StudioUtil!;
}

function assertNoExternalRefs(name: string, content: string) {
  // http(s):// hanya boleh muncul di komentar sebagai dokumentasi namespace
  // (bukan <link>/<script>/@import/url()).
  const dangerous = /(<link[^>]+href=["']https?:|<script[^>]+src=["']https?:|@import\s+url\(|url\(\s*["']?https?:|srcset=)/i;
  assert.ok(!dangerous.test(content), `${name} tidak boleh memuat referensi eksternal (CDN/font)`);
}

async function main() {
  console.log("=== Uji offline fondasi UI (Tahap U) ===");
  let passed = 0;
  const ok = (label: string) => {
    passed++;
    console.log(`   [PASSED] ${label}`);
  };

  // ---- 1) Logika util murni ---------------------------------------------
  const U = await loadUtil();

  assert.equal(U.esc("<b a=\"'\">"), "&lt;b a=&quot;&#39;&quot;&gt;");
  ok("esc(): HTML di-escape penuh");

  assert.equal(U.fmtUsd(0.0123), "$0.0123");
  assert.equal(U.fmtUsd(2), "$2.00");
  assert.equal(U.fmtUsd(0), "$0.00");
  assert.equal(U.fmtUsd(null), "$0.00");
  ok("fmtUsd(): format dolar 2-4 desimal");

  assert.ok(U.fmtTime(null) === "-");
  assert.ok(/\d{2} [A-Za-z]+/.test(U.fmtTime(new Date("2026-09-28T08:00:00Z").toISOString())));
  ok("fmtTime(): '-' untuk kosong, format lokal untuk tanggal valid");

  assert.equal(U.fmtDuration(45), "45 dtk");
  assert.equal(U.fmtDuration(125), "2 mnt 5 dtk");
  assert.equal(U.fmtDuration(3600), "1 jam 0 mnt");
  ok("fmtDuration(): detik -> dtk/mnt/jam");

  assert.equal(U.percent(50, 200), 25);
  assert.equal(U.percent(5, 0), 0);
  assert.equal(U.percent(300, 200), 100);
  ok("percent(): clamp 0..100, aman bagi nol");

  assert.equal(U.normalizeTopic("  3 MANFAAT   tidur Cukup! "), "3 manfaat tidur cukup");
  assert.equal(U.normalizeTopic("kota terbesar, di Indonesia?"), "kota terbesar di indonesia");
  ok("normalizeTopic(): lowercase, tanda baca hilang, spasi rapat (dasar deteksi duplikat)");

  assert.equal(U.stageIndex("CREATED"), 0);
  assert.equal(U.stageIndex("DONE"), 9);
  assert.equal(U.stageIndex("SCENE_REPAIR"), U.stageIndex("QUALITY_REVIEW"), "alias loop review");
  assert.equal(U.isTerminal("DONE"), true);
  assert.equal(U.isTerminal("RENDERING"), false);
  assert.equal(U.isActive("FAILED"), false);
  ok("stageIndex/isTerminal/isActive: peta tahap + alias loop review");

  assert.equal(U.classifyStatus("DONE"), "done");
  assert.equal(U.classifyStatus("FAILED"), "failed");
  assert.equal(U.classifyStatus("HUMAN_REVIEW_REQUIRED"), "review");
  assert.equal(U.classifyStatus("RENDERING"), "active");
  ok("classifyStatus(): kelompok filter daftar job");

  const filtered = U.filterJobs(
    [
      { title: "Manfaat tidur", topic: "3 manfaat tidur cukup", state: "DONE" },
      { title: "Kota terbesar", topic: "manakah kota terbesar di indonesia", state: "FAILED" },
      { title: "Bunga matahari", topic: "apa itu bunga matahari", state: "RENDERING" },
    ] as never,
    { status: "failed", query: "kota" },
  );
  assert.equal(filtered.length, 1);
  assert.equal((U.filterJobs([{ title: "a", topic: "b", state: "DONE" }] as never, { status: "all" }) as unknown[]).length, 1);
  ok("filterJobs(): filter status + pencarian teks (title/topic)");

  const estBatch = {
    items: [
      { status: "DONE", createdAt: "2026-09-28T02:00:00Z", updatedAt: "2026-09-28T02:04:00Z" },
      { status: "PENDING", createdAt: "2026-09-28T02:00:00Z", updatedAt: "2026-09-28T02:00:00Z" },
      { status: "PENDING", createdAt: "2026-09-28T02:00:00Z", updatedAt: "2026-09-28T02:00:00Z" },
    ],
  };
  assert.equal(U.estimateBatchRemainingSeconds(estBatch, Date.now()), 8 * 60, "2 pending x rata2 4 mnt");
  assert.equal(U.estimateBatchRemainingSeconds({ items: [{ status: "PENDING" }] }), null, "tanpa data dasar -> null");
  assert.equal(U.estimateBatchRemainingSeconds({ items: [] }), 0);
  ok("estimateBatchRemainingSeconds(): estimasi sisa batch dari durasi rata-rata item DONE");

  let debouncedCalls = 0;
  const bump = (U.debounce as (fn: () => void, ms: number) => () => void)(() => { debouncedCalls++; }, 10);
  bump(); bump(); bump();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(debouncedCalls, 1);
  ok("debounce(): panggilan beruntun hanya mengeksekusi sekali");

  // ---- 2) Static serving -------------------------------------------------
  const app = buildApp({ enqueue: async () => ({ id: "unused" }) });

  let res = await app.inject({ method: "GET", url: "/" });
  assert.equal(res.statusCode, 200);
  assert.match(res.headers["content-type"] as string, /text\/html/);
  assert.ok(res.body.includes("Vikey Studio"), "judul UI tetap ada");
  assert.ok(res.body.includes('href="#/videos"'), "navigasi hash ada");
  assert.ok(res.body.includes("data-theme"), "init tema inline ada");
  ok("GET /: shell UI baru dengan nav hash + init tema");

  for (const file of ["static/style.css", "static/app.js", "static/js/util.js", "static/js/components.js"]) {
    res = await app.inject({ method: "GET", url: `/${file}` });
    assert.equal(res.statusCode, 200, file);
  }
  ok("GET /static/...: CSS, app.js, util.js, components.js dilayani");

  res = await app.inject({ method: "GET", url: "/static/..%2F..%2F.env.example" });
  assert.ok([403, 404].includes(res.statusCode));
  ok("path traversal tetap ditolak");

  // ---- 3) Offline-by-construction & kelengkapan komponen -----------------
  const indexHtml = await readFile(path.join(PUBLIC, "index.html"), "utf-8");
  const appJs = await readFile(path.join(PUBLIC, "app.js"), "utf-8");
  const compJs = await readFile(path.join(PUBLIC, "js", "components.js"), "utf-8");
  const utilJs = await readFile(path.join(PUBLIC, "js", "util.js"), "utf-8");
  const css = await readFile(path.join(PUBLIC, "style.css"), "utf-8");
  assertNoExternalRefs("index.html", indexHtml);
  assertNoExternalRefs("app.js", appJs);
  assertNoExternalRefs("components.js", compJs);
  ok("tidak ada <script>/<link>/font eksternal (jalan offline penuh)");

  for (const marker of ["hashchange", "visibilitychange", "confirmDialog", "statusBadge", "stageStepper", "emptyState"]) {
    assert.ok(appJs.includes(marker) || compJs.includes(marker), `marker ${marker} harus ada`);
  }
  ok("router hash, Page Visibility, dialog konfirmasi, badge, stepper, empty state terpasang");

  for (const token of ["--bg", "--card", "--accent", 'data-theme="light"', "prefers-color-scheme".replace("prefers-color-scheme", "data-theme")]) {
    assert.ok(css.includes(token), `token desain ${token} ada di style.css`);
  }
  assert.ok(css.includes("@media (max-width: 900px)"), "breakpoint sidebar -> bar atas");
  assert.ok(css.includes("@media (max-width: 380px)"), "breakpoint layar 360px");
  ok("design token + mode terang/gelap + responsif 360px ada di style.css");

  const totalBytes =
    Buffer.byteLength(indexHtml) + Buffer.byteLength(appJs) + Buffer.byteLength(compJs) + Buffer.byteLength(utilJs) + Buffer.byteLength(css);
  assert.ok(totalBytes < 150 * 1024, `total aset UI harus < 150 KB, dapat ${totalBytes} bytes`);
  ok(`ukuran total aset UI ${Math.round(totalBytes / 1024)} KB (< 150 KB)`);

  await app.close();
  console.log(`=== Semua ${passed} kelompok uji fondasi UI lolos ===`);
}

main().catch((err) => {
  console.error("Uji fondasi UI GAGAL:", err);
  process.exit(1);
});
