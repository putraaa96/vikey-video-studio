/**
 * E2E Fase 7 melawan API yang berjalan (stack Docker):
 *   npx tsx scripts/e2e-delivery.ts <videoJobId> [baseUrl]
 * Alur: approve+lock semua scene -> video-lock -> render dari snapshot ->
 * delivery -> unlock -> revisi VO satu beat -> snapshot basi (render ditolak) ->
 * approve+lock ulang -> video-lock -> render (scene lain cache HIT).
 */
import assert from "node:assert/strict";

const id = process.argv[2];
const base = process.argv[3] ?? "http://localhost:8080";
if (!id) throw new Error("usage: e2e-delivery.ts <videoJobId> [baseUrl]");

const call = async (method: string, path: string, body?: unknown) => {
  const res = await fetch(base + path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* bukan json */ }
  return { status: res.status, json, text };
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (label: string, fn: () => Promise<boolean>, timeoutMs = 300_000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) { if (await fn()) return Date.now() - t0; await sleep(3000); }
  throw new Error(`timeout menunggu: ${label}`);
};
const step = (s: string) => console.log(`\n> ${s}`);
const ok = (s: string) => console.log(`  ok  ${s}`);

async function lockAll(accept = true) {
  const job = (await call("GET", `/videos/${id}`)).json;
  const indexes: number[] = job.scenes.map((s: any) => s.sceneIndex).sort((a: number, b: number) => a - b);
  for (const i of indexes) {
    const sc = job.scenes.find((s: any) => s.sceneIndex === i);
    if (sc.approvalStatus === "LOCKED") continue;
    const a = await call("POST", `/videos/${id}/scenes/${i}/approve`);
    assert.equal(a.status, 200, `approve scene ${i}: ${a.text}`);
    const l = await call("POST", `/videos/${id}/scenes/${i}/lock`);
    assert.equal(l.status, 200, `lock scene ${i}: ${l.text}`);
  }
  const vl = await call("POST", `/videos/${id}/storyboard/video-lock`, { acceptHeuristicTiming: accept });
  assert.equal(vl.status, 200, `video-lock: ${vl.text}`);
  return vl.json.snapshot as { id: string; snapshotHash: string };
}

step("0. Keadaan awal");
const d0 = (await call("GET", `/videos/${id}/delivery`)).json;
assert.ok(d0?.videoJobId === id, "delivery harus tersedia");
console.log(`  state=${d0.state} scenes=${d0.approval.scenes.length} allLocked=${d0.approval.allLocked}`);

step("1. Render tanpa snapshot/lock harus ditolak");
if (!d0.approval.allLocked) {
  const r = await call("POST", `/videos/${id}/render`);
  assert.equal(r.status, 409, "render tanpa lock harus 409");
  ok(`409 ${r.json.code}`);
}

step("2. Approve + lock semua scene, video-lock");
const snap1 = await lockAll();
ok(`snapshot ${snap1.snapshotHash.slice(0, 12)}`);
{
  // moodboard JPG bagian dari paket delivery (dirender di render-worker)
  const mb = await call("POST", `/videos/${id}/storyboard/moodboard`);
  assert.equal(mb.status, 200, `moodboard: ${mb.text}`);
  ok(`moodboard ${mb.json.bytes} byte`);
}

step("3. Render dari snapshot");
const r1 = await call("POST", `/videos/${id}/render`, { snapshotId: snap1.id });
assert.equal(r1.status, 202, r1.text);
const took1 = await waitFor("render #1", async () => (await call("GET", `/videos/${id}/delivery`)).json.renderedFromCurrentSnapshot === true);
const d1 = (await call("GET", `/videos/${id}/delivery`)).json;
ok(`render selesai ${(took1 / 1000).toFixed(0)} dtk, durasi ${d1.render.finalDurationSeconds}s, drift ${d1.render.durationDriftSeconds}s`);
for (const [name, a] of Object.entries<any>(d1.artifacts)) assert.ok(a.exists, `${name} harus ada`);
for (const u of [d1.artifacts.video.url, d1.artifacts.thumbnail.url, d1.artifacts.moodboard.url, d1.artifacts.manifest.url]) {
  const res = await fetch(base + u);
  assert.equal(res.status, 200, `${u} harus 200`);
  await res.arrayBuffer();
}
ok("video, thumbnail, moodboard, manifest dapat diunduh");
assert.equal(d1.needsRender, false);

step("3b. Preview (bukan deliverable) tidak menyentuh final");
{
  const finalBefore = d1.artifacts.video.modifiedAt;
  const stampBefore = d1.renderedFromSnapshot?.snapshotHash;
  const pv = await call("POST", `/videos/${id}/preview`);
  assert.equal(pv.status, 202, pv.text);
  await waitFor("preview", async () => {
    const a = (await call("GET", `/videos/${id}/delivery`)).json.artifacts.preview;
    return a.exists && a.current === true;
  });
  const dp = (await call("GET", `/videos/${id}/delivery`)).json;
  assert.equal(dp.artifacts.video.modifiedAt, finalBefore, "final.mp4 tidak boleh berubah oleh preview");
  assert.equal(dp.renderedFromSnapshot?.snapshotHash, stampBefore, "delivery-stamp tidak boleh berubah");
  assert.match(dp.artifacts.preview.note, /PREVIEW/);
  const res = await fetch(base + dp.artifacts.preview.url);
  assert.equal(res.status, 200);
  await res.arrayBuffer();
  ok("preview.mp4 tersedia (current), final.mp4 dan stamp tidak berubah");
}

step("4. Revisi VO butuh unlock");
const sceneIdx = 1;
const lockedTry = await call("POST", `/videos/${id}/scenes/${sceneIdx}/voice`, { voiceOver: "Teks percobaan yang ditolak karena scene masih terkunci." });
assert.equal(lockedTry.status, 409);
ok("409 scene LOCKED");
await call("POST", `/videos/${id}/scenes/${sceneIdx}/unlock`);

step("5. Snapshot basi setelah unlock -> render ditolak");
const stale = await call("POST", `/videos/${id}/render`, { snapshotId: snap1.id });
assert.equal(stale.status, 409);
ok(`409 ${stale.json.code}`);

step(`6. Revisi VO beat ${sceneIdx}`);
const oldVo: string = (await call("GET", `/videos/${id}`)).json.scenes.find((s: any) => s.sceneIndex === sceneIdx).voiceOver;
const newVo = `${oldVo.replace(/[.!?]+$/, "")} dan hasilnya langsung siap dipakai.`;
const rev = await call("POST", `/videos/${id}/scenes/${sceneIdx}/voice`, { voiceOver: newVo });
assert.equal(rev.status, 202, rev.text);
const reqId = rev.json.requestId;
await waitFor("revisi VO", async () => {
  const list = (await call("GET", `/videos/${id}/revisions`)).json.revisions as any[];
  const me = list.find((x) => x.requestId === reqId);
  return Boolean(me && me.result !== "QUEUED");
}, 360_000);
const revDone = ((await call("GET", `/videos/${id}/revisions`)).json.revisions as any[]).find((x) => x.requestId === reqId);
assert.notEqual(revDone.result, "FAILED", `revisi gagal: ${revDone.reason}`);
const jobAfter = (await call("GET", `/videos/${id}`)).json;
const sceneAfter = jobAfter.scenes.find((s: any) => s.sceneIndex === sceneIdx);
assert.equal(sceneAfter.voiceOver, newVo.split(" ").filter(Boolean).join(" "));
assert.ok(["DRAFT", "NEEDS_REVISION"].includes(sceneAfter.approvalStatus), `approval harus gugur: ${sceneAfter.approvalStatus}`);
const dRev = (await call("GET", `/videos/${id}/delivery`)).json;
const verAfter = dRev.approval.scenes.find((s: any) => s.sceneIndex === sceneIdx).storyboardVersion;
ok(`VO baru tersimpan, gate=${revDone.result}, storyboard v${verAfter}, approval=${sceneAfter.approvalStatus}`);
assert.equal(dRev.approval.lockSnapshot.fresh, false, "snapshot lama harus basi");
assert.equal(dRev.renderedFromCurrentSnapshot, false);
ok("snapshot lama basi; video lama tidak lagi 'sesuai snapshot'");

step("7. Approve + lock ulang, render ulang");
const snap2 = await lockAll();
assert.notEqual(snap2.snapshotHash, snap1.snapshotHash);
const r2 = await call("POST", `/videos/${id}/render`, { snapshotId: snap2.id });
assert.equal(r2.status, 202, r2.text);
const took2 = await waitFor("render #2", async () => {
  const d = (await call("GET", `/videos/${id}/delivery`)).json;
  return d.renderedFromCurrentSnapshot === true && d.renderedFromSnapshot?.snapshotId === snap2.id;
});
const d2 = (await call("GET", `/videos/${id}/delivery`)).json;
ok(`render #2 ${(took2 / 1000).toFixed(0)} dtk (render #1 ${(took1 / 1000).toFixed(0)} dtk), drift ${d2.render.durationDriftSeconds}s`);
const keys1 = new Map<number, string>(d1.render.scenes.map((s: any) => [s.sceneIndex, s.cacheKey]));
const changed = d2.render.scenes.filter((s: any) => keys1.get(s.sceneIndex) !== s.cacheKey).map((s: any) => s.sceneIndex);
console.log(`  scene yang cache key-nya berubah: [${changed.join(", ")}]`);
assert.ok(changed.includes(sceneIdx), "scene yang direvisi harus berubah");

step("8. Snapshot lama tidak boleh dipakai merender");
const staleOld = await call("POST", `/videos/${id}/render`, { snapshotId: snap1.id });
assert.equal(staleOld.status, 409);
assert.equal(staleOld.json.code, "SNAPSHOT_STALE");
ok("409 SNAPSHOT_STALE untuk snapshot sebelum revisi");
console.log("\nE2E delivery & revisi: PASS");
