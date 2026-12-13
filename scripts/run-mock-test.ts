/**
 * Mock test end-to-end melawan API yang berjalan (stack Docker):
 *   npx tsx scripts/run-mock-test.ts "<judul>" [outDir] [captionStyle=bar|pages] [durasi=45]
 * Alur: buat job -> tunggu pipeline -> approve+lock semua beat -> video-lock -> moodboard -> render final ->
 * unduh video/moodboard/caption/manifest ke outDir. Menulis job id ke <outDir>/job.json agar bisa dilanjutkan.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const title = process.argv[2] ?? "Cara mengatur anggaran dan audiens iklan Meta Ads untuk UMKM";
const out = path.resolve(process.argv[3] ?? "storage/mock-test/v3");
const captionStyle = process.argv[4] === "pages" ? "pages" : "bar";
const duration = Number(process.argv[5] ?? 45);
const base = process.env.API_URL ?? "http://127.0.0.1:8080";
await mkdir(out, { recursive: true });

const call = async (method: string, p: string, body?: unknown) => {
  const res = await fetch(base + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* bukan json */ }
  return { status: res.status, json, text };
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (m: string) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${m}`);

const created = await call("POST", "/videos", { title, audience: "pemilik UMKM pemula", duration, captionStyle, useMascot: false });
if (created.status !== 201 && created.status !== 200 && created.status !== 202) { console.error("buat job gagal", created.status, created.text); process.exit(1); }
const id: string = created.json.id;
await writeFile(path.join(out, "job.json"), JSON.stringify({ id, title, captionStyle, duration }, null, 2));
log(`job ${id} dibuat (caption=${captionStyle}, durasi=${duration}s)`);
if (created.json.warnings?.length) log(`PERINGATAN: ${created.json.warnings.join(" | ")}`);

// 1. tunggu pipeline
let last = "";
const t0 = Date.now();
for (;;) {
  const j = (await call("GET", `/videos/${id}`)).json;
  const st = String(j?.state);
  if (st !== last) { log(`state: ${st}`); last = st; }
  if (["READY_TO_RENDER", "DONE", "HUMAN_REVIEW_REQUIRED"].includes(st)) break;
  if (st === "FAILED") { console.error("job FAILED:", j?.errorMessage); process.exit(2); }
  if (Date.now() - t0 > 25 * 60_000) { console.error("timeout menunggu pipeline"); process.exit(3); }
  await sleep(5000);
}

// 2. approve + lock
const job = (await call("GET", `/videos/${id}`)).json;
const idx: number[] = job.scenes.map((s: any) => s.sceneIndex).sort((a: number, b: number) => a - b);
log(`${idx.length} beat; approve + lock`);
for (const i of idx) {
  const sc = job.scenes.find((s: any) => s.sceneIndex === i);
  if (sc.approvalStatus === "LOCKED") continue;
  const a = await call("POST", `/videos/${id}/scenes/${i}/approve`);
  if (a.status !== 200) { console.error(`approve beat ${i} ditolak: ${a.text.slice(0, 400)}`); process.exit(4); }
  const l = await call("POST", `/videos/${id}/scenes/${i}/lock`);
  if (l.status !== 200) { console.error(`lock beat ${i} ditolak: ${l.text.slice(0, 400)}`); process.exit(4); }
}
const vl = await call("POST", `/videos/${id}/storyboard/video-lock`, { acceptHeuristicTiming: true });
if (vl.status !== 200) { console.error("video-lock ditolak:", vl.text.slice(0, 600)); process.exit(5); }
log(`snapshot ${String(vl.json.snapshot.snapshotHash).slice(0, 12)}`);

// 3. moodboard + render
const mb = await call("POST", `/videos/${id}/storyboard/moodboard`);
log(`moodboard: ${mb.status} ${mb.json?.bytes ?? ""} byte`);
const r = await call("POST", `/videos/${id}/render`, { snapshotId: vl.json.snapshot.id });
if (r.status !== 202) { console.error("render ditolak:", r.text.slice(0, 600)); process.exit(6); }
const t1 = Date.now();
for (;;) {
  const d = (await call("GET", `/videos/${id}/delivery`)).json;
  if (d?.renderedFromCurrentSnapshot === true) break;
  if (Date.now() - t1 > 30 * 60_000) { console.error("timeout render"); process.exit(7); }
  await sleep(5000);
}
const d = (await call("GET", `/videos/${id}/delivery`)).json;
log(`render selesai ${((Date.now() - t1) / 1000).toFixed(0)} dtk; durasi ${d.render.finalDurationSeconds}s`);

// 4. unduh
const files: Array<[string, string | undefined]> = [["video.mp4", d.artifacts.video?.url], ["moodboard.jpg", d.artifacts.moodboard?.url], ["captions.srt", d.artifacts.captionsSrt?.url], ["manifest.json", d.artifacts.manifest?.url], ["thumbnail.jpg", d.artifacts.thumbnail?.url]];
for (const [name, u] of files) {
  if (!u) { log(`(tidak ada ${name})`); continue; }
  const res = await fetch(base + u);
  await writeFile(path.join(out, name), Buffer.from(await res.arrayBuffer()));
  log(`unduh ${name}`);
}
await writeFile(path.join(out, "delivery.json"), JSON.stringify(d, null, 2));
log(`selesai -> ${out}`);
