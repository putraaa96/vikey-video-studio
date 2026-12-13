import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { prisma } from "../core/db.js";
import { runRepairAgent } from "../agents/repair/index.js";
import { globalMockProvider, AssetCandidate } from "../video/asset-engine/index.js";
import type { ReviewOutput } from "../core/validator/schemas.js";

const TOPIC = "Manfaat Tidur Cukup untuk Produktivitas";

let passed = 0;
function ok(label: string) {
  passed++;
  console.log(`   [PASSED] ${label}`);
}

function vert(url: string, extra: Partial<AssetCandidate> = {}): AssetCandidate {
  return {
    provider: "mock",
    sourceUrl: url,
    type: "video",
    width: 1080,
    height: 1920,
    durationMs: 8000,
    matchLevel: "cocok",
    score: 0.9,
    reason: "fixture",
    queryUsed: "person sleeping peacefully in bed bedroom night resting",
    ...extra,
  };
}

function reviewFor(sceneId: number): ReviewOutput {
  return {
    hook_strength: 8,
    pacing: 4,
    visual_sync: 5,
    factual_accuracy: 9,
    overall_score: 5.5,
    decision: "NEEDS_REPAIR",
    scene_reviews: [{ scene_id: sceneId, pacing: 4, issue: "fixture: tempo lambat", action: "repair" }],
  } as unknown as ReviewOutput;
}

async function seedFixtureJob(marker: string, sceneUrls: string[], sleepVos: string[]) {
  const jobId = randomUUID();
  await prisma.videoJob.create({
    data: { id: jobId, title: `fixture ${marker}`, topic: TOPIC, state: "CREATED" },
  });
  const assetIds: string[] = [];
  for (let i = 0; i < sceneUrls.length; i++) {
    const asset = await prisma.asset.create({
      data: {
        provider: "mock",
        sourceUrl: sceneUrls[i],
        type: "video",
        query: JSON.stringify({ fixture: marker }),
        width: 1080,
        height: 1920,
      },
    });
    assetIds.push(asset.id);
    await prisma.scene.create({
      data: {
        videoJobId: jobId,
        sceneIndex: i,
        startSecond: i * 5,
        endSecond: (i + 1) * 5,
        visualDirection: "Orang tidur nyenyak",
        voiceOver: sleepVos[i],
        textOverlay: "TIDUR",
        assetQuery: "person sleeping peacefully in bed bedroom night resting",
        assetId: asset.id,
        status: "READY",
      },
    });
  }
  return { jobId, assetIds };
}

async function cleanup(jobId: string, assetIds: string[]) {
  await prisma.videoJob.deleteMany({ where: { id: jobId } }); // cascade scenes/tasks
  await prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
}

async function main() {
  console.log("=== Fixture Uji Jalur Scene Repair (deterministik, tanpa job produksi) ===");

  const sleepVo = "Manfaat tidur cukup meningkatkan fokus kerja.";
  const financeVoLama = "Angkanya terlihat bagus, tetapi menyembunyikan biaya sebenarnya."; // drift lama
  const sleepQuery = "person sleeping peacefully in bed bedroom night resting";

  // ---- Skenario A: kandidat segar tersedia -> repair HARUS klip berbeda ---
  console.log("\nA. Scene lain sudah pakai klip A,B,C; repair scene 2 harus pilih klip D...");
  {
    const urls = ["https://cdn.example.com/klip-A.mp4", "https://cdn.example.com/klip-B.mp4", "https://cdn.example.com/klip-C.mp4"];
    const fresh = "https://cdn.example.com/klip-D.mp4";
    globalMockProvider.setMockResponse(sleepQuery, [
      vert(urls[0]),
      vert(urls[1]),
      vert(urls[2]),
      vert(fresh, { score: 0.89 }),
    ]);
    const { jobId, assetIds } = await seedFixtureJob("repair-A", urls, [sleepVo, sleepVo, financeVoLama]);

    try {
      const summary = await runRepairAgent({ videoJobId: jobId, review: reviewFor(2) });
      assert.deepEqual(summary.repairedSceneIds, [2]);
      assert.equal(summary.requiresHumanReview, false);

      const scene2 = await prisma.scene.findFirstOrThrow({
        where: { videoJobId: jobId, sceneIndex: 2 },
        include: { asset: true, repairAttempts: true },
      });
      assert.equal(scene2.asset?.sourceUrl, fresh, `repair harus pilih klip D; dapat ${scene2.asset?.sourceUrl}`);
      assert.equal(scene2.voiceOver, financeVoLama, "repair mock men-echo VO scene lama");
      assert.equal(scene2.status, "REPAIRED");
      assert.equal(scene2.repairAttempts.length, 1);
      assert.equal(scene2.repairAttempts[0].success, true);

      const audit = JSON.parse(scene2.asset!.query);
      assert.equal(audit.reused, false);
      assert.ok(String(audit.reason || "").length > 0);

      // Naskah hasil repair tetap pada topik: mock repair echo VO scene lama;
      // guard topik di resolveSceneAsset menjaga query tetap tidur.
      assert.ok(audit.queryUsed.includes("sleeping"), `query harus sleep, dapat: ${audit.queryUsed}`);
      ok(`klip D terpilih (bukan A/B/C), attempt tercatat, query tetap "${audit.queryUsed.slice(0, 34)}..."`);
    } finally {
      await cleanup(jobId, [...assetIds]);
    }
  }

  // ---- Skenario B: hanya klip lama tersedia -> pakai ulang + alasan jujur --
  console.log("\nB. Kandidat hanya klip yang sudah dipakai -> reuse ditandai jujur...");
  {
    const urls = ["https://cdn.example.com/klip-X.mp4", "https://cdn.example.com/klip-Y.mp4", "https://cdn.example.com/klip-X.mp4"];
    globalMockProvider.setMockResponse(sleepQuery, [vert(urls[0])]); // satu-satunya kandidat = sudah dipakai scene 0
    const { jobId, assetIds } = await seedFixtureJob("repair-B", urls, [sleepVo, sleepVo, financeVoLama]);

    try {
      const summary = await runRepairAgent({ videoJobId: jobId, review: reviewFor(2) });
      assert.deepEqual(summary.repairedSceneIds, [2]);

      const scene2 = await prisma.scene.findFirstOrThrow({
        where: { videoJobId: jobId, sceneIndex: 2 },
        include: { asset: true },
      });
      const audit = JSON.parse(scene2.asset!.query);
      assert.equal(audit.reused, true, "harus menandai reused karena klip sudah dipakai scene lain");
      assert.ok(String(audit.reason).includes("klip berulang"), `alasan reuse harus ada: ${audit.reason}`);
      assert.equal(scene2.asset!.sourceUrl, urls[0]);
      ok(`reuse jujur: reused=true, alasan "${String(audit.reason).slice(0, 48)}..."`);
    } finally {
      await cleanup(jobId, [...assetIds]);
    }
  }

  // ---- Skenario C: naskah scene lama melenceng -> guard topik di repair ----
  console.log("\nC. Scene lama ber-VO keuangan -> query repair tetap dipatok topik tidur...");
  {
    const urls = ["https://cdn.example.com/klip-P.mp4", "https://cdn.example.com/klip-Q.mp4", "https://cdn.example.com/klip-R.mp4"];
    globalMockProvider.setMockResponse(sleepQuery, [vert(urls[0]), vert(urls[1]), vert(urls[2])]);
    const { jobId, assetIds } = await seedFixtureJob("repair-C", urls, [sleepVo, sleepVo, financeVoLama]);

    try {
      await runRepairAgent({ videoJobId: jobId, review: reviewFor(2) });
      const scene2 = await prisma.scene.findFirstOrThrow({
        where: { videoJobId: jobId, sceneIndex: 2 },
        include: { asset: true },
      });
      const audit = JSON.parse(scene2.asset!.query);
      assert.ok(audit.queryUsed.includes("sleeping"), audit.queryUsed);
      ok(`query repair = "${audit.queryUsed.slice(0, 40)}..." (bukan keuangan)`);
    } finally {
      await cleanup(jobId, [...assetIds]);
    }
  }

  console.log(`\n=== Semua ${passed} kelompok uji jalur repair lolos ===`);
}

main()
  .catch((err) => {
    console.error("Fixture repair GAGAL:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
