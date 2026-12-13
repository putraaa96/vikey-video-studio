import assert from "node:assert/strict";
import {
  resolveSceneAsset,
  extractVisualNeeds,
  MockSearchProvider,
  PexelsProvider,
  PixabayProvider,
  AssetCandidate,
} from "../video/asset-engine/index.js";
import { env } from "../core/env.js";

let passed = 0;
function ok(label: string) {
  passed++;
  console.log(`   [PASSED] ${label}`);
}

function vertVideo(url: string, extra: Partial<AssetCandidate> = {}): AssetCandidate {
  return {
    provider: "mock",
    sourceUrl: url,
    type: "video",
    width: 1080,
    height: 1920,
    durationMs: 8000,
    matchLevel: "cocok",
    score: 0.9,
    reason: "mock candidate",
    queryUsed: "test",
    ...extra,
  };
}

async function main() {
  console.log("=== Uji P1 Langkah 3: Kandidat Visual Bertingkat + Evaluasi Jujur ===");

  // ---- Requirement 7: status key hanya "terisi"/"kosong" -------------------
  const pexelsKeyStatus = env.pexelsApiKey ? "terisi" : "kosong";
  const pixabayKeyStatus = env.pixabayApiKey ? "terisi" : "kosong";
  console.log(`Status PEXELS_API_KEY: ${pexelsKeyStatus}`);
  console.log(`Status PIXABAY_API_KEY: ${pixabayKeyStatus}`);

  // ---- Requirement 1: kebutuhan visual + query bertingkat ------------------
  console.log("\n1. Ekstraksi kebutuhan visual & query bertingkat (scene tidur)...");
  const sleepNeed = extractVisualNeeds(
    "Tidur yang cukup memperbaiki fokus dan produktivitas.",
    "Kamera lambat menyoroti orang tidur nyenyak.",
    "TIDUR CUKUP",
  );
  assert.equal(sleepNeed.topicKey, "sleep");
  assert.ok(sleepNeed.specificQuery && sleepNeed.generalQuery && sleepNeed.conceptQuery);
  assert.ok(sleepNeed.specificQuery.includes("sleeping"), "query specific harus tentang tidur");
  assert.ok(sleepNeed.forbiddenKeywords.includes("skincare"), "skincare harus masuk daftar terlarang");
  ok("Query bertingkat specific/general/concept dibuat dari narasi tidur ( Inggris untuk provider )");

  // ---- Requirement 2+6: banyak kandidat, skincare ditolak, tidur terpilih --
  console.log("\n2. Scene 'tidur cukup': skincare & diagram ditolak, visual tidur dipilih...");
  const sleepMock = new MockSearchProvider();
  sleepMock.setMockResponse("person sleeping peacefully in bed bedroom night resting", [
    vertVideo("https://cdn.example.com/skincare-masker-wajah.mp4", { queryUsed: "sleep", score: 0.99 }),
    vertVideo("https://cdn.example.com/deep-sleep-bed-night.mp4", { queryUsed: "sleep", score: 0.9 }),
    vertVideo("https://cdn.example.com/architecture-blueprint-flythrough.mp4", { queryUsed: "sleep", score: 0.98 }),
  ]);

  const sleepResult = await resolveSceneAsset(
    "Tidur yang cukup memperbaiki fokus dan produktivitas.",
    "Kamera lambat menyoroti orang tidur nyenyak.",
    "TIDUR CUKUP",
    "fixture-job",
    sleepMock,
  );
  assert.equal(sleepResult.isNeutralFallback, false);
  assert.ok(sleepResult.sourceUrl.includes("deep-sleep-bed-night.mp4"), `harus pilih tidur, dapat: ${sleepResult.sourceUrl}`);
  assert.equal(sleepResult.matchLevel, "cocok");
  assert.ok(sleepResult.reason.length > 0);
  ok(`Skincare & arsitektur ditolak (keyword terlarang); terpilih: ${sleepResult.sourceUrl} (${sleepResult.matchLevel})`);

  // ---- Requirement 2: metadata jujur - landscape -> mirip_sebagian ---------
  console.log("\n3. Metadata: video landscape hanya 'mirip_sebagian', vertikal 'cocok'...");
  const metaMock = new MockSearchProvider();
  metaMock.setMockResponse("person sleeping peacefully in bed bedroom night resting", [
    {
      provider: "mock",
      sourceUrl: "https://cdn.example.com/sleep-landscape.mp4",
      type: "video",
      width: 1920,
      height: 1080,
      durationMs: 10000,
      matchLevel: "cocok",
      score: 0.9,
      reason: "mock",
      queryUsed: "sleep",
    },
  ]);
  const metaResult = await resolveSceneAsset("Tidur cukup itu penting.", "orang tidur", "TIDUR", "fixture-job", metaMock);
  assert.equal(metaResult.matchLevel, "mirip_sebagian");
  assert.ok(metaResult.reason.includes("Landscape"), reasonLabel(metaResult.reason));
  ok(`Landscape dinilai ${metaResult.matchLevel}: "${metaResult.reason}"`);

  // ---- Requirement 3: konteks talent pengguna -> referensi_suasana ---------
  console.log("\n4. Konteks talent/CTA: footage stok hanya 'referensi_suasana' (b-roll)...");
  const ctaMock = new MockSearchProvider();
  ctaMock.setMockResponse("content creator talking to camera studio vlog", [
    vertVideo("https://cdn.example.com/creator-talking-camera.mp4"),
  ]);
  const ctaResult = await resolveSceneAsset(
    "Ikuti untuk pembahasan lain seperti ini.",
    "Kartu ajakan langsung ke kamera.",
    "IKUTI UNTUK LAINNYA",
    "fixture-job",
    ctaMock,
  );
  assert.equal(ctaResult.matchLevel, "referensi_suasana");
  assert.ok(ctaResult.reason.toLowerCase().includes("b-roll"), ctaResult.reason);
  ok(`Footage stok pada konteks talent dinilai ${ctaResult.matchLevel}: "${ctaResult.reason}"`);

  // ---- Requirement 4: key kosong dilaporkan apa adanya ---------------------
  console.log("\n5. Key kosong: provider melaporkan KEY_NOT_CONFIGURED...");
  const savedPexels = env.pexelsApiKey;
  const savedPixabay = env.pixabayApiKey;
  try {
    (env as any).pexelsApiKey = "";
    (env as any).pixabayApiKey = "";
    const pex = new PexelsProvider();
    const pix = new PixabayProvider();
    const pexRes = await pex.search("sleep");
    const pixRes = await pix.search("sleep");
    assert.equal(pexRes.status, "KEY_NOT_CONFIGURED");
    assert.equal(pixRes.status, "KEY_NOT_CONFIGURED");
    assert.equal(pexRes.candidates.length, 0);
    ok(`Pexels=${pexRes.status}, Pixabay=${pixRes.status} (tidak disamarkan sebagai 'tidak ada footage')`);
  } finally {
    (env as any).pexelsApiKey = savedPexels;
    (env as any).pixabayApiKey = savedPixabay;
  }

  // ---- Requirement 4: HTTP 429 dilaporkan sebagai RATE_LIMITED -------------
  console.log("\n6. HTTP 429: provider melaporkan RATE_LIMITED (bukan hasil kosong)...");
  const origFetch = global.fetch;
  try {
    (global as any).fetch = async () => ({ ok: false, status: 429, json: async () => ({}) });
    const savedPex2 = env.pexelsApiKey;
    (env as any).pexelsApiKey = "test-key-for-429";
    try {
      const res = await new PexelsProvider().search("sleep");
      assert.equal(res.status, "RATE_LIMITED");
      assert.ok((res.errorMessage ?? "").includes("429"));
      ok(`Status 429 tercatat: ${res.status} (${res.errorMessage})`);
    } finally {
      (env as any).pexelsApiKey = savedPex2;
    }
  } finally {
    (global as any).fetch = origFetch;
  }

  // ---- Requirement 4: provider error -> fallback netral + alasan jujur -----
  console.log("\n7. Provider error (throw): fallback netral dengan alasan 'provider_errors'...");
  const errMock = new MockSearchProvider();
  errMock.search = async () => {
    throw new Error("simulated provider crash");
  };
  const errResult = await resolveSceneAsset("Tidur cukup itu penting.", "orang tidur", "TIDUR", "fixture-job", errMock);
  assert.equal(errResult.isNeutralFallback, true);
  assert.ok(errResult.fallbackReason!.startsWith("provider_errors"), errResult.fallbackReason);
  assert.ok(errResult.reason.includes("not labeled"));
  ok(`Fallback netral dipertahankan, alasan: "${errResult.fallbackReason}"`);

  // ---- Requirement 4: hasil kosong -> alasan 'empty_results' ---------------
  console.log("\n8. Hasil kosong dari provider: alasan 'empty_results_from_providers'...");
  const emptyMock = new MockSearchProvider();
  // tidak ada response terdaftar -> override jadi kosong murni
  emptyMock.search = async () => ({ provider: "mock", status: "EMPTY_RESULT", candidates: [] });
  const savedPex3 = env.pexelsApiKey;
  const savedPix3 = env.pixabayApiKey;
  const origFetch8 = global.fetch;
  try {
    // key diisi sementara agar kasus yang diuji murni "hasil kosong",
    // bukan "key belum diisi" (kasus key kosong diuji di nomor 5)
    (env as any).pexelsApiKey = "fixture-key";
    (env as any).pixabayApiKey = "fixture-key";
    // stub fetch agar provider live menjawab 200 kosong (tanpa jaringan nyata)
    (global as any).fetch = (async () => ({
      ok: true,
      status: 200,
      json: async () => ({ videos: [], hits: [] }),
    })) as typeof fetch;
    const emptyResult = await resolveSceneAsset("Tidur cukup itu penting.", "orang tidur", "TIDUR", "fixture-job", emptyMock);
    assert.equal(emptyResult.isNeutralFallback, true);
    assert.equal(emptyResult.fallbackReason, "empty_results_from_providers");
    ok(`Fallback netral, alasan: "${emptyResult.fallbackReason}"`);

    // ---- key kosong + mock tanpa kandidat layak -> alasan 'key_not_configured'
    console.log("\n8b. Key kosong (audit jujur): alasan 'key_not_configured'...");
    (env as any).pexelsApiKey = "";
    (env as any).pixabayApiKey = "";
    const kncResult = await resolveSceneAsset("Tidur cukup itu penting.", "orang tidur", "TIDUR", "fixture-job", emptyMock);
    assert.equal(kncResult.isNeutralFallback, true);
    assert.ok((kncResult.fallbackReason ?? "").startsWith("key_not_configured"), kncResult.fallbackReason);
    assert.ok(kncResult.fallbackReason!.includes("pexels") && kncResult.fallbackReason!.includes("pixabay"));
    ok(`Fallback netral, alasan: "${kncResult.fallbackReason}"`);
  } finally {
    (global as any).fetch = origFetch8;
    (env as any).pexelsApiKey = savedPex3;
    (env as any).pixabayApiKey = savedPix3;
  }

  // ---- Requirement 5: struktur audit lengkap -------------------------------
  console.log("\n9. Struktur audit per scene lengkap...");
  for (const r of [sleepResult, metaResult, ctaResult]) {
    assert.ok(r.queryUsed, "queryUsed harus ada");
    assert.ok(r.tieredQueries.specific && r.tieredQueries.general && r.tieredQueries.concept);
    assert.ok(r.provider, "provider harus ada");
    assert.ok(r.reason, "alasan harus ada");
    assert.ok(["cocok", "mirip_sebagian", "referensi_suasana", "tidak_cocok"].includes(r.matchLevel));
  }
  ok("queryUsed, tieredQueries, provider, matchLevel, dan reason tersedia untuk diaudit per scene");

  console.log(`\n=== Semua ${passed} kelompok uji P1 Langkah 3 lolos ===`);

  // ---- Konfigurasi live: key terisi -> jalur live dipakai walau mock mode --
  console.log("\n10. Key terisi -> jalur live Pexels aktif (fetch di-stub)...");
  const origFetch10 = global.fetch;
  const savedPex10 = env.pexelsApiKey;
  const savedPix10 = env.pixabayApiKey;
  try {
    (env as any).pexelsApiKey = "fixture-pexels-key";
    (env as any).pixabayApiKey = "";
    (global as any).fetch = (async (_url: string) => ({
      ok: true,
      status: 200,
      json: async () => ({
        videos: [
          {
            video_files: [{ link: "https://videos.pexels.com-files/sleep-vertical.mp4" }],
            width: 1080,
            height: 1920,
            duration: 8,
          },
        ],
      }),
    })) as typeof fetch;

    const liveResult = await resolveSceneAsset(
      "Tidur yang cukup memperbaiki fokus.",
      "orang tidur nyenyak",
      "TIDUR",
      "fixture-job",
      // tanpa customMockProvider: pakai jalur global, harusnya live karena key ada
    );
    assert.equal(liveResult.isNeutralFallback, false);
    assert.equal(liveResult.provider, "pexels");
    assert.ok(liveResult.sourceUrl.includes("pexels.com"), liveResult.sourceUrl);
    assert.equal(liveResult.matchLevel, "cocok");
    assert.equal(liveResult.providerStatuses["pexels"], "OK");
    assert.equal(liveResult.providerStatuses["mock"], undefined);
    ok(`Live path aktif: provider=pexels, status OK, kandidat ${liveResult.sourceUrl}`);
  } finally {
    (global as any).fetch = origFetch10;
    (env as any).pexelsApiKey = savedPex10;
    (env as any).pixabayApiKey = savedPix10;
  }
}

function mainTestsDone() {}

function reasonLabel(reason: string) {
  return `alasan tidak sesuai: ${reason}`;
}

main().catch((err) => {
  console.error("Uji P1 Langkah 3 GAGAL:", err);
  process.exit(1);
});
