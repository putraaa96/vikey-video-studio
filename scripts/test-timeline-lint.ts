import assert from "node:assert/strict";
import { lintTimeline, lintScene } from "../video/qa/timeline-lint.js";
import { computeWordTimings } from "../video/timeline/word-timings.js";
import type { Timeline, TimelineScene } from "../video/timeline/index.js";

let passed = 0;
const ok = (l: string) => { passed++; console.log(`   [PASSED] ${l}`); };

function mkScene(i: number, durS: number, extra: Partial<TimelineScene>): TimelineScene {
  return {
    sceneIndex: i, sceneType: "broll", startSecond: 0, endSecond: durS,
    voiceOver: "", voiceOverPath: "", textOverlay: "", wordTimings: [], shots: [], ...extra,
  };
}

const code = (issues: ReturnType<typeof lintTimeline>, c: string) => issues.filter((x) => x.code === c);
const shape = (issues: ReturnType<typeof lintTimeline>) => {
  for (const x of issues) {
    assert.ok(["DEAD_AIR", "OVERLAY_BEFORE_CUE", "TEXT_OVERLAP", "CUE_MISSING", "SCENE_TOO_SHORT"].includes(x.code), "kode dikenal");
    assert.ok(["high", "medium", "low"].includes(x.severity), "severity dikenal");
    assert.equal(typeof x.tSecond, "number");
    assert.ok(x.message.length > 0);
  }
};

async function main() {
  console.log("=== Uji timeline-lint (Fase 0, murni tanpa LLM) ===");

  // 1. POLA LAMA: kata dibagi penuh rentang scene; suara berakhir 0.78s
  //    sebelum scene selesai (tail gap lama 0.5s + hening ekor WAV tak
  //    ter-trim 0.28s — angka nyata fixture a-lama-k1) -> DEAD_AIR ekor.
  const oldStyle = mkScene(0, 5.9, {
    voiceOver: "CTR iklan tembus lima persen tapi penjualan nol besar.",
    wordTimings: computeWordTimings("CTR iklan tembus lima persen tapi penjualan nol besar.", 5900),
    voiceStartMs: 0,
    voiceEndMs: 5120, // suara berakhir 5.12s, scene jalan sampai 5.9s (gap 0.5 + hening 0.28)
  });
  const i1 = lintTimeline({ scenes: [oldStyle] } as Timeline);
  shape(i1);
  assert.ok(code(i1, "DEAD_AIR").length >= 1, "pola lama: DEAD_AIR ekor terdeteksi");
  ok(`pola lama (gap ekor 0.5s): ${code(i1, "DEAD_AIR").length} DEAD_AIR — ${code(i1, "DEAD_AIR")[0]?.message}`);

  // 2. POLA BARU: kata pada rentang suara, gap ekor 0.15s -> tidak ada DEAD_AIR.
  const newStyle = mkScene(0, 4.35, {
    voiceOver: "CTR iklan tembus lima persen tapi penjualan nol besar.",
    wordTimings: computeWordTimings("CTR iklan tembus lima persen tapi penjualan nol besar.", 4200),
    voiceStartMs: 0,
    voiceEndMs: 4200,
  });
  const i2 = lintTimeline({ scenes: [newStyle] } as Timeline);
  shape(i2);
  assert.equal(code(i2, "DEAD_AIR").length, 0, "pola baru: tanpa DEAD_AIR");
  ok("pola baru (trim + gap 0.15s): 0 DEAD_AIR");

  // 3. Celah antar kata > 0.4s di tengah scene -> DEAD_AIR.
  const gapWords = [
    { word: "satu", startMs: 0, endMs: 400 },
    { word: "dua", startMs: 1500, endMs: 1900 },
  ];
  const i3 = lintScene(mkScene(1, 4.0, { wordTimings: gapWords, voiceStartMs: 0, voiceEndMs: 1900 }), 4000);
  shape(i3);
  assert.ok(code(i3, "DEAD_AIR").some((x) => x.tSecond >= 1.4), "DEAD_AIR tengah pada ~1.5s");
  ok(`celah 1.1s antar kata: DEAD_AIR pada t=${code(i3, "DEAD_AIR")[0].tSecond}s (${code(i3, "DEAD_AIR")[0].message})`);

  // 4. TEXT_OVERLAP: timing bertumpuk terdeteksi.
  const overlap = [
    { word: "a", startMs: 0, endMs: 500 },
    { word: "b", startMs: 300, endMs: 700 },
  ];
  const i4 = lintScene(mkScene(2, 2.0, { wordTimings: overlap, voiceStartMs: 0, voiceEndMs: 700 }), 2000);
  shape(i4);
  assert.equal(code(i4, "TEXT_OVERLAP").length, 1, "TEXT_OVERLAP terdeteksi");
  ok(`timing bertumpuk: 1 TEXT_OVERLAP (${code(i4, "TEXT_OVERLAP")[0].message})`);

  // 5. OVERLAY_BEFORE_CUE: item dengan jadwal SEBELUM cue-nya diucapkan.
  const cueWords = [
    { word: "Cek", startMs: 0, endMs: 300 },
    { word: "tiga", startMs: 300, endMs: 600 },
    { word: "hal", startMs: 600, endMs: 900 },
    { word: "ini", startMs: 900, endMs: 1200 },
    { word: "dulu.", startMs: 1200, endMs: 1500 },
  ];
  const beforeCue = mkScene(3, 4.0, {
    sceneType: "list",
    card: { items: [{ text: "Headline konsisten", cue: "tiga hal", startMs: 0 }] },
    wordTimings: cueWords,
    voiceStartMs: 0,
    voiceEndMs: 1500,
  });
  const i5 = lintScene(beforeCue, 4000);
  shape(i5);
  assert.equal(code(i5, "OVERLAY_BEFORE_CUE").length, 1, "overlay sebelum cue terdeteksi");
  ok(`overlay sebelum cue: terdeteksi pada t=${code(i5, "OVERLAY_BEFORE_CUE")[0].tSecond}s (${code(i5, "OVERLAY_BEFORE_CUE")[0].message})`);

  //    ... dan sesudah cue >= cueStart: bersih.
  const afterCue = { ...beforeCue, card: { items: [{ text: "Headline konsisten", cue: "tiga hal", startMs: 700 }] } };
  assert.equal(code(lintScene(afterCue, 4000), "OVERLAY_BEFORE_CUE").length, 0, "overlay pada/ sesudah cue: bersih");
  ok("overlay muncul pada/ setelah cue: 0 OVERLAY_BEFORE_CUE");

  // 6. CUE_MISSING: cue tidak ada di narasi.
  const missing = { ...beforeCue, card: { items: [{ text: "Diskon besar", cue: "potongan harga", startMs: 300 }] } };
  const i6 = lintScene(missing, 4000);
  shape(i6);
  assert.equal(code(i6, "CUE_MISSING").length, 1, "CUE_MISSING terdeteksi");
  ok(`cue tak ditemukan: 1 CUE_MISSING (${code(i6, "CUE_MISSING")[0].message})`);

  // 7. SCENE_TOO_SHORT: durasi di bawah minimum.
  const i7 = lintScene(mkScene(4, 0.8, { wordTimings: [{ word: "hai", startMs: 0, endMs: 300 }], voiceStartMs: 0, voiceEndMs: 300 }), 800);
  shape(i7);
  assert.equal(code(i7, "SCENE_TOO_SHORT").length, 1, "SCENE_TOO_SHORT terdeteksi");
  ok(`scene 0.8s: 1 SCENE_TOO_SHORT (${code(i7, "SCENE_TOO_SHORT")[0].message})`);

  // 8. Item string lama (tanpa cue) tidak menimbulkan isu cue.
  const legacy = mkScene(5, 4.0, {
    sceneType: "list",
    card: { items: ["Headline konsisten", "Loading cepat", "Garansi jelas"] },
    wordTimings: computeWordTimings("cek tiga hal ini dulu", 3500),
    voiceStartMs: 0,
    voiceEndMs: 3500,
  });
  const i8 = lintScene(legacy, 4000);
  assert.equal(i8.filter((x) => x.code === "CUE_MISSING" || x.code === "OVERLAY_BEFORE_CUE").length, 0, "item string: tanpa isu cue");
  ok("item list string lama (tanpa cue): tidak ada isu cue — perilaku lama tetap valid");

  console.log(`\n=== Semua ${passed} kelompok uji timeline-lint lolos ===`);
}

main().catch((err) => {
  console.error("Uji timeline-lint GAGAL:", err);
  process.exit(1);
});
