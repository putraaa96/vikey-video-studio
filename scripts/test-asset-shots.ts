import assert from "node:assert/strict";
import { resolveShotAsset, relaxQueryToTwoKeywords, MockSearchProvider, AssetCandidate } from "../video/asset-engine/index.js";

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
    durationMs: 9000,
    matchLevel: "cocok",
    score: 0.9,
    reason: "fixture",
    queryUsed: "q",
    ...extra,
  };
}

async function main() {
  console.log("=== Uji Asset per-shot (tier, penalti reuse/kreator, neutral) ===");

  // 1. relaxQueryToTwoKeywords: buang stopword, ambil 2 kata terbobot.
  const relaxed = relaxQueryToTwoKeywords("person frustrated looking at laptop");
  assert.equal(relaxed, "frustrated laptop");
  ok(`relaxasi 2 kata: "person frustrated looking at laptop" -> "${relaxed}"`);

  // 2. Tier full: portrait >=1080 dipilih, tier "full".
  const mp1 = new MockSearchProvider();
  mp1.setMockResponse("hand counting cash", [
    vert("https://x/hd-portrait.mp4"),
    vert("https://x/lowres.mp4", { width: 480, height: 854 }),
  ]);
  const r1 = await resolveShotAsset("hand counting cash", undefined, { customMockProvider: mp1 });
  assert.equal(r1.sourceUrl, "https://x/hd-portrait.mp4");
  assert.equal(r1.searchTier, "full");
  assert.equal(r1.matchLevel, "cocok");
  ok("tier full: portrait >=1080 menang atas low-res, matchLevel cocok");

  // 3. Penalti reuse keras: URL terpakai kalah dari kandidat segar.
  const mp2 = new MockSearchProvider();
  mp2.setMockResponse("hand counting cash", [
    vert("https://x/used-before.mp4", { score: 0.99 }),
    vert("https://x/fresh.mp4"),
  ]);
  const r2 = await resolveShotAsset("hand counting cash", undefined, {
    customMockProvider: mp2,
    usedSourceUrls: new Set(["https://x/used-before.mp4"]),
  });
  assert.equal(r2.sourceUrl, "https://x/fresh.mp4");
  assert.equal(r2.reused, false);
  ok("penalti reuse: kandidat segar menang atas URL yang sudah dipakai");

  // 4. Penalti kreator sama berturut-turut.
  const mp3 = new MockSearchProvider();
  mp3.setMockResponse("hand counting cash", [
    vert("https://x/same-creator.mp4", { creator: "stocker" }),
    vert("https://x/other-creator.mp4", { creator: "filmaker" }),
  ]);
  const r3 = await resolveShotAsset("hand counting cash", undefined, {
    customMockProvider: mp3,
    lastCreator: "stocker",
  });
  assert.equal(r3.sourceUrl, "https://x/other-creator.mp4");
  ok("penalti kreator: kreator beda dipilih setelah shot kreator sama");

  // 5. Tier relaxed2 dipakai saat full kosong.
  const mp4 = new MockSearchProvider();
  mp4.setMockResponse("frustrated laptop", [vert("https://x/relaxed-hit.mp4")]);
  const r4 = await resolveShotAsset("person frustrated looking at laptop", undefined, { customMockProvider: mp4 });
  assert.equal(r4.searchTier, "relaxed2");
  assert.equal(r4.sourceUrl, "https://x/relaxed-hit.mp4");
  ok("fallback bertingkat: full kosong -> relaxed2 menemukan kandidat SEBELUM neutral");

  // 6. Semua tier gagal -> neutral fallback jujur.
  const mp5 = new MockSearchProvider(); // selalu picsum tidak-cocok
  const r5 = await resolveShotAsset("person frustrated looking at laptop", undefined, { customMockProvider: mp5 });
  assert.equal(r5.searchTier, "neutral");
  assert.equal(r5.isNeutralFallback, true);
  ok("semua tier gagal -> neutral fallback dengan searchTier 'neutral'");

  console.log(`\n=== Semua ${passed} kelompok uji asset per-shot lolos ===`);
}

main().catch((err) => {
  console.error("Uji asset per-shot GAGAL:", err);
  process.exit(1);
});
