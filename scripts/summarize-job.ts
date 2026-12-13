/** Ringkas storyboard job: pola, aset layar, callout, peringatan lint. npx tsx scripts/summarize-job.ts <jobId> [baseUrl] */
const id = process.argv[2];
const base = process.argv[3] ?? "http://127.0.0.1:8080";
if (!id) throw new Error("usage: summarize-job.ts <jobId>");
const j: any = await (await fetch(`${base}/videos/${id}/storyboard`)).json();
for (const s of j.scenes) {
  const els: any[] = s.storyboard?.elements ?? [];
  const scr = els.find((e) => e.type === "screen");
  console.log(`#${s.sceneIndex} [${s.approvalStatus}] ${String(s.voiceOver ?? "").slice(0, 110)}`);
  console.log(`   elemen: ${[...new Set(els.map((e) => e.type))].join(", ")}`);
  if (scr) console.log(`   LAYAR ${scr.assetId} focus=${JSON.stringify((scr.focus ?? []).map((f: any) => f.regionId))} callouts=${JSON.stringify((scr.callouts ?? []).map((c: any) => `${c.regionId}:"${c.text}"`))}`);
}
const d: any = await (await fetch(`${base}/videos/${id}/delivery`)).json();
console.log("durasi final:", d.render?.finalDurationSeconds, "drift:", d.render?.durationDriftSeconds);
for (const s of d.approval?.scenes ?? []) console.log(`  beat ${s.sceneIndex}: gate=${s.gateStatus} align=${s.alignmentSource} suara=${s.voiceProvider}${s.backupVoice ? " (CADANGAN)" : ""}`);
