#!/usr/bin/env node
/**
 * Deploy satu perintah, dengan verifikasi (tanpa kegagalan senyap):
 *
 *   npm run deploy            # bangun image aplikasi + ganti container + verifikasi
 *   npm run deploy -- --base  # bangun ulang image dasar (hanya bila versi alat berubah)
 *
 * Langkah:
 *  0. Docker siap?            (batas waktu; pesan jelas bila daemon macet)
 *  1. Image pendukung ada?    vikey-piper:1, vikey-whisper-model:1, vikey-base:1 (dibangun bila belum ada;
 *                             unduhan gagal TIDAK menggagalkan deploy, hanya mematikan cadangan terkait)
 *  2. Bangun image aplikasi   (hanya kode + npm; tanpa unduhan sistem)
 *  3. Ganti container         (api, agent-worker, render-worker) dengan batas waktu
 *  4. Verifikasi              build id container berjalan == build id image baru, /health, /health/db
 *
 * Keluar non-nol dengan penyebab dan saran bila ada langkah gagal.
 */
import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { execFileSync } from "node:child_process";

const args = new Set(process.argv.slice(2));
const API = process.env.API_URL ?? "http://127.0.0.1:8080";
const BASE_TAG = "vikey-base:1";
const PIPER_TAG = "vikey-piper:1";
const WHISPER_TAG = "vikey-whisper-model:1";
const SERVICES = ["api", "agent-worker", "render-worker"];

const log = (m) => console.log(`\n▶ ${m}`);
const die = (m, hint) => {
  console.error(`\n✖ DEPLOY GAGAL: ${m}`);
  if (hint) console.error(`  Saran: ${hint}`);
  process.exit(1);
};

function run(cmd, cmdArgs, { timeoutMs = 600_000, env = {}, inherit = true } = {}) {
  const r = spawnSync(cmd, cmdArgs, { encoding: "utf8", timeout: timeoutMs, env: { ...process.env, ...env }, stdio: inherit ? "inherit" : ["ignore", "pipe", "pipe"], shell: process.platform === "win32" });
  if (r.error?.code === "ETIMEDOUT") return { ok: false, timedOut: true, out: "" };
  return { ok: r.status === 0, timedOut: false, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim(), status: r.status };
}
const quiet = (cmd, a, t = 20_000) => run(cmd, a, { timeoutMs: t, inherit: false });

/* 0. Docker siap? */
log("0/4 memeriksa Docker");
{
  const r = quiet("docker", ["info", "--format", "{{.ServerVersion}}"], 20_000);
  if (r.timedOut || !r.ok) die("daemon Docker tidak menjawab dalam 20 detik.", "Restart Docker Desktop (Quit lalu buka lagi), tunggu statusnya 'running', ulangi deploy.");
  console.log(`  Docker ${r.out}`);
}

/* 1. image pendukung */
const hasImage = (tag) => quiet("docker", ["image", "inspect", tag, "--format", "{{.Id}}"]).ok;
log("1/4 image pendukung");
if (!hasImage(PIPER_TAG)) {
  console.log("  membangun vikey-piper:1 (butuh internet; boleh gagal → tanpa suara cadangan)");
  if (!run("docker", ["build", "-f", "docker/Dockerfile.piper", "-t", PIPER_TAG, "."], { timeoutMs: 900_000 }).ok) die("gagal membangun vikey-piper:1.");
}
if (!hasImage(WHISPER_TAG)) {
  console.log("  membangun vikey-whisper-model:1 (butuh internet; boleh gagal → alignment heuristik)");
  if (!run("docker", ["build", "-f", "docker/Dockerfile.whisper-model", "-t", WHISPER_TAG, "."], { timeoutMs: 1_200_000 }).ok) die("gagal membangun vikey-whisper-model:1.");
}
if (args.has("--base") || !hasImage(BASE_TAG)) {
  console.log(`  membangun ${BASE_TAG} (alat berat; sekali saja)`);
  if (!run("docker", ["build", "-f", "docker/Dockerfile.base", "-t", BASE_TAG, "."], { timeoutMs: 1_800_000 }).ok) die(`gagal membangun ${BASE_TAG}.`, "Periksa koneksi (apt/pypi) lalu ulangi; image aplikasi tidak bisa dibangun tanpa image dasar.");
} else console.log(`  ${BASE_TAG} sudah ada`);

/* 2. bangun image aplikasi */
let sha = "nogit";
try { sha = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim(); } catch { /* bukan repo git */ }
const dirty = (() => { try { return execFileSync("git", ["status", "--porcelain", "--untracked-files=no"], { encoding: "utf8" }).trim().length > 0; } catch { return false; } })();
const BUILD_ID = `${sha}${dirty ? "-dirty" : ""}-${new Date().toISOString().replace(/[-:T]/g, "").slice(0, 12)}`;
log(`2/4 membangun image aplikasi (build ${BUILD_ID})`);
{
  const r = run("docker", ["compose", "build", "api"], { timeoutMs: 1_200_000, env: { BUILD_ID } });
  if (!r.ok) die(r.timedOut ? "build image aplikasi melewati batas waktu." : "build image aplikasi gagal (lihat keluaran di atas).", "Kegagalan di langkah `npm install`/`npm run build` = galat kode/dependensi; container lama TIDAK diganti.");
}

/* 3. ganti container */
log("3/4 mengganti container");
{
  const r = run("docker", ["compose", "up", "-d", "--force-recreate", "--no-build", ...SERVICES], { timeoutMs: 240_000, env: { BUILD_ID } });
  if (r.timedOut) die("pembuatan ulang container melewati 240 detik (container lama macet saat berhenti).", "Jalankan `docker compose ps`; bila 'Stopping' menggantung, restart Docker Desktop lalu ulangi deploy.");
  if (!r.ok) die("`docker compose up` gagal (lihat keluaran di atas).");
}

/* 4. verifikasi */
log("4/4 verifikasi");
async function getJson(path) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 4000);
  try { const res = await fetch(`${API}${path}`, { signal: ctrl.signal }); return { status: res.status, body: await res.json().catch(() => null) }; }
  catch { return { status: 0, body: null }; } finally { clearTimeout(t); }
}
let healthy = null;
for (let i = 0; i < 45; i++) {
  const h = await getJson("/health");
  if (h.status === 200 && h.body?.buildId === BUILD_ID) { healthy = h.body; break; }
  await sleep(2000);
}
if (!healthy) {
  const h = await getJson("/health");
  die(`API tidak menjawab dengan build ${BUILD_ID} dalam 90 detik (terakhir: ${h.status ? `build ${h.body?.buildId}` : "tidak ada jawaban"}).`, "Lihat `docker compose logs api --tail 80`. Container lama mungkin masih berjalan dengan kode lama.");
}
console.log(`  api: build ${healthy.buildId} ✓`);
for (const svc of ["agent-worker", "render-worker"]) {
  const r = quiet("docker", ["compose", "exec", "-T", svc, "printenv", "BUILD_ID"], 30_000);
  if (!r.ok || r.out !== BUILD_ID) die(`${svc} menjalankan build "${r.out || "?"}", seharusnya ${BUILD_ID}.`, `Coba: docker compose up -d --force-recreate ${svc}`);
  console.log(`  ${svc}: build ${r.out} ✓`);
}
const db = await getJson("/health/db");
if (db.status !== 200) die("database tidak terhubung (/health/db).");
console.log("  database ✓");
const m = await getJson("/studio/metrics");
if (m.status !== 200) die("/studio/metrics tidak menjawab.");
console.log(`  metrik ✓ (resolver ${m.body?.versions?.resolver ?? "?"})`);
console.log(`\n✔ DEPLOY BERHASIL — build ${BUILD_ID}\n`);
