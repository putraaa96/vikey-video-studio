import assert from "node:assert/strict";
import { mockGenerate } from "../providers/common/mock-generator.js";
import { resolveSceneAsset, MockSearchProvider, AssetCandidate } from "../video/asset-engine/index.js";

let passed = 0;
function ok(label: string) {
  passed++;
  console.log(`   [PASSED] ${label}`);
}

const TOPIC = "Manfaat Tidur Cukup untuk Produktivitas";
const FINANCE_WORDS = ["biaya", "hitung", "rugi", "uang", "cost", "money", "keuangan"];
// "angka" dipisah karena mudah false-positive di dalam kata "langkah"
const FINANCE_REGEX = new RegExp(`\\b(${FINANCE_WORDS.join("|")}|angka)\\b`, "i");

function assertNoFinanceWords(text: string, label: string) {
  const m = text.match(FINANCE_REGEX);
  assert.ok(!m, `${label} drift ke keuangan (kata "${m?.[0]}"): ${text}`);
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
    reason: "mock",
    queryUsed: "test",
    ...extra,
  };
}

async function main() {
  console.log("=== Uji Kualitas Konten: konsistensi topik + anti-pengulangan + resolusi ===");

  // ---- 1. Mock script: narasi dari keyPoints, nol template keuangan -------
  console.log("\n1. Naskah mock: semua beat mendukung topik tidur (tanpa template biaya)...");
  const scriptPrompt = [
    "You are the Script Agent for Vikey Video Studio.",
    "Return ONLY JSON matching this shape:",
    '{ "hook": string, "narration": string[], "cta": string }',
    "Input:",
    `  angle: Membongkar anggapan keliru tentang ${TOPIC}`,
    `  hooks: ["Banyak orang salah paham soal ${TOPIC}."]`,
    `  keyPoints: ["Definisi dan kesalahpahaman umum soal ${TOPIC}","Contoh nyata yang membantah anggapan keliru itu","Langkah praktis yang bisa langsung diterapkan"]`,
    "  durationTarget: auto",
  ].join("\n");
  const script = JSON.parse(mockGenerate({ model: "mock", prompt: scriptPrompt, jsonMode: true }).text);
  assert.equal(script.narration.length, 3);
  for (const line of script.narration) {
    assert.ok(line.toLowerCase().includes("tidur cukup"), `naskah harus menyebut topik: ${line}`);
    assertNoFinanceWords(line, "naskah");
  }
  ok(`3 beat narasi semuanya topik-bound, tanpa kata keuangan`);

  // ---- 2. Production mock: scene VO = naskah asli (hook/narasi/cta) -------
  console.log("\n2. Production mock: voice-over per scene = naskah, bukan template keuangan...");
  const prodPrompt = [
    "You are the Production JSON Agent.",
    "Return ONLY JSON with scenes.",
    `script: ${JSON.stringify(script)}`,
    "  durationTarget: auto",
    'Shape: { "duration": number, "scenes": [ { "startSecond": number, "endSecond": number, "visualDirection": string, "voiceOver": string, "textOverlay": string, "assetQuery": string } ] }',
  ].join("\n");
  const prod = JSON.parse(mockGenerate({ model: "mock", prompt: prodPrompt, jsonMode: true }).text);
  const expectedVos = [script.hook, ...script.narration, script.cta];
  assert.equal(prod.scenes.length, expectedVos.length);
  prod.scenes.forEach((s: { voiceOver: string }, i: number) => {
    assert.equal(s.voiceOver, expectedVos[i], `scene ${i} VO harus mengikuti naskah`);
    assertNoFinanceWords(s.voiceOver, `scene ${i}`);
  });
  ok(`5 scene VO = hook + 3 narasi + CTA, konsisten topik`);

  // ---- 3. Repair mock: failingScene tetap topik ---------------------------
  console.log("\n3. Repair mock: scene hasil repair memakai narasi scene lama (tetap topik)...");
  const repairPrompt = [
    "You are the Repair Agent.",
    "Return ONLY JSON with visualDirection and assetQuery.",
    `failingScene: ${JSON.stringify({ startSecond: 9, endSecond: 18, visualDirection: "Grafik penjelasan", voiceOver: script.narration[0], textOverlay: "X", assetQuery: "sleep" })}`,
    "  issue: tempo lambat",
    "  previousAttempts: []",
    "  neighborContext: []",
  ].join("\n");
  const repair = JSON.parse(mockGenerate({ model: "mock", prompt: repairPrompt, jsonMode: true }).text);
  assert.equal(repair.voiceOver, script.narration[0]);
  assert.ok(!repair.voiceOver.includes("biaya tersembunyi"));
  ok(`repair mempertahankan VO topik: "${repair.voiceOver.slice(0, 50)}..."`);

  // ---- 4. Guard drift SEBELUM pencarian aset ------------------------------
  console.log("\n4. Guard topik: VO melenceng ke keuangan dikembalikan ke topik tidur...");
  const driftMock = new MockSearchProvider();
  driftMock.setMockResponse("person sleeping peacefully in bed bedroom night resting", [
    vert("https://cdn.example.com/sleep-a.mp4"),
    vert("https://cdn.example.com/sleep-b.mp4"),
  ]);
  const drifted = await resolveSceneAsset(
    "Angkanya terlihat bagus, tetapi menyembunyikan biaya sebenarnya.",
    "Grafik penjelasan",
    "BIAYA",
    "fixture-job",
    driftMock,
    { topicHint: TOPIC, usedSourceUrls: new Set() },
  );
  assert.ok(drifted.tieredQueries.specific.includes("sleeping"), `harus query tidur, dapat: ${drifted.tieredQueries.specific}`);
  assert.ok(drifted.topicDrift, "harus mencatat drift");
  assert.ok(drifted.sourceUrl.includes("sleep-a.mp4"));
  ok(`query = "${drifted.tieredQueries.specific.slice(0, 40)}..." (drift tercatat: ${drifted.topicDrift!.slice(0, 40)}...)`);

  // ---- 5. CTA scene tetap creator meski topicHint tidur -------------------
  console.log("\n5. Scene CTA tetap domain creator...");
  const ctaMock = new MockSearchProvider();
  ctaMock.setMockResponse("content creator talking to camera studio vlog", [
    vert("https://cdn.example.com/creator-a.mp4"),
  ]);
  const cta = await resolveSceneAsset("Ikuti untuk pembahasan lain seperti ini.", "Kartu CTA", "IKUTI", "fixture-job", ctaMock, {
    topicHint: TOPIC,
    usedSourceUrls: new Set(),
  });
  assert.ok(cta.tieredQueries.specific.includes("creator"), cta.tieredQueries.specific);
  assert.equal(cta.matchLevel, "referensi_suasana");
  ok(`CTA memakai query creator + label referensi_suasana`);

  // ---- 6. Penalti pengulangan: scene berikutnya pilih klip lain -----------
  console.log("\n6. Anti-pengulangan: klip scene 0 tidak dipakai lagi scene 1...");
  const used = new Set<string>();
  const r1 = await resolveSceneAsset("Tidur cukup itu penting.", "orang tidur", "TIDUR", "fixture-job", driftMock, {
    topicHint: TOPIC,
    usedSourceUrls: used,
  });
  used.add(r1.sourceUrl);
  const r2 = await resolveSceneAsset("Tidur cukup memperbaiki fokus.", "orang tidur lagi", "TIDUR", "fixture-job", driftMock, {
    topicHint: TOPIC,
    usedSourceUrls: used,
  });
  assert.notEqual(r2.sourceUrl, r1.sourceUrl, `scene 1 harus klip berbeda; dapat ${r2.sourceUrl}`);
  assert.equal(r2.reused, false);
  used.add(r2.sourceUrl);
  const r3 = await resolveSceneAsset("Tidur cukup menyehatkan jantung.", "orang tidur lagi", "TIDUR", "fixture-job", driftMock, {
    topicHint: TOPIC,
    usedSourceUrls: used,
  });
  assert.equal(r3.reused, true, "habis alternatif: harus jujur menandai reused");
  assert.ok(r3.reason.includes("klip berulang"));
  ok(`r1=${r1.sourceUrl.split("/").pop()} → r2=${r2.sourceUrl.split("/").pop()} (beda) → r3 reused=${r3.reused}`);

  // ---- 7. Ambang resolusi: 240x426 kalah & ditandai -----------------------
  console.log("\n7. Resolusi rendah terdeteksi dan kalah oleh kandidat layak...");
  const resMock = new MockSearchProvider();
  resMock.setMockResponse("person sleeping peacefully in bed bedroom night resting", [
    vert("https://cdn.example.com/sleep-tiny.mp4", { width: 240, height: 426 }),
    vert("https://cdn.example.com/sleep-hd.mp4", { width: 1080, height: 1920 }),
  ]);
  const hi = await resolveSceneAsset("Tidur cukup itu penting.", "orang tidur", "TIDUR", "fixture-job", resMock, {
    topicHint: TOPIC,
    usedSourceUrls: new Set(),
  });
  assert.ok(hi.sourceUrl.includes("sleep-hd.mp4"), `harus pilih HD, dapat ${hi.sourceUrl}`);
  assert.equal(hi.lowResolution, false);

  const onlyTiny = new MockSearchProvider();
  onlyTiny.setMockResponse("person sleeping peacefully in bed bedroom night resting", [
    vert("https://cdn.example.com/sleep-tiny-only.mp4", { width: 240, height: 426 }),
  ]);
  const tiny = await resolveSceneAsset("Tidur cukup itu penting.", "orang tidur", "TIDUR", "fixture-job", onlyTiny, {
    topicHint: TOPIC,
    usedSourceUrls: new Set(),
  });
  assert.equal(tiny.lowResolution, true);
  assert.equal(tiny.matchLevel, "mirip_sebagian");
  assert.ok(tiny.reason.includes("resolusi rendah 240x426"));
  ok(`HD menang; klip 240x426 saja → terpakai tapi ditandai lowResolution + ${tiny.matchLevel}`);

  console.log(`\n=== Semua ${passed} kelompok uji kualitas konten lolos ===`);
}

main().catch((err) => {
  console.error("Uji kualitas konten GAGAL:", err);
  process.exit(1);
});
