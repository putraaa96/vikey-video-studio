import assert from "node:assert/strict";
import { heuristicTrimmedAlign, alignSceneWords, whisperAlign } from "../video/timeline/aligner.js";
import type { AlignInput } from "../video/timeline/aligner.js";

let passed = 0;
const ok = (l: string) => { passed++; console.log(`   [PASSED] ${l}`); };

const base: AlignInput = {
  text: "CTR iklan tembus 5%, tapi penjualan nol besar?",
  voiceDurMs: 4200,
  sceneDurMs: 4700, // 4200 + tail gap 500 (nilai lama)
};

function checkBounds(t: ReturnType<typeof heuristicTrimmedAlign>["wordTimings"], startMs: number, endMs: number, label: string) {
  assert.ok(t.length > 0, "ada timing kata");
  assert.ok(t[0].startMs >= startMs, `${label}: kata pertama tidak sebelum ${startMs}ms`);
  assert.ok(t[t.length - 1].endMs <= endMs, `${label}: kata terakhir tidak melewati ${endMs}ms`);
}

async function main() {
  console.log("=== Uji WordAligner (Fase 0: audio = master clock) ===");

  // 1. heuristic-trimmed pada durasi WAV ter-trim: kata dibagi pada rentang
  //    SUARA (4200ms), bukan rentang scene (4700ms).
  const a = heuristicTrimmedAlign(base);
  checkBounds(a.wordTimings, a.voiceStartMs, a.voiceEndMs, "trimmed");
  assert.equal(a.voiceStartMs, 0, "suara mulai ~0 (WAV ter-trim)");
  assert.equal(a.voiceEndMs, 4200, "suara berakhir di durasi WAV, sebelum tail gap");
  assert.ok(Math.abs(a.wordTimings[a.wordTimings.length - 1].endMs - 4200) <= 2, "total kata == durasi suara, bukan durasi scene");
  assert.equal(a.aligner, "heuristic-trimmed");
  ok(`heuristic-trimmed: ${a.wordTimings.length} kata pada 0-${a.voiceEndMs}ms (scene 4700ms) — subtitle tidak lagi melewati hening ekor`);

  // 2. WAV tak terproba (voiceDurMs null): fallback ke durasi scene (perilaku
  //    lama dipertahankan), tanpa error.
  const b = heuristicTrimmedAlign({ ...base, voiceDurMs: null });
  assert.ok(Math.abs(b.wordTimings[b.wordTimings.length - 1].endMs - 4700) <= 2, "fallback: span = durasi scene");
  assert.equal(b.aligner, "heuristic-trimmed");
  ok("WAV tak terproba: kata dijadwalkan pada rentang scene seperti perilaku lama");

  // 3. Jeda tanda baca tetap ada: gap setelah koma > 0 dan lebih besar dari
  //    celah antar kata biasa.
  const c = heuristicTrimmedAlign({ text: "Satu, dua. Tiga!", voiceDurMs: 3000, sceneDurMs: 3000 });
  const gapAfterComma = c.wordTimings[1].startMs - c.wordTimings[0].endMs;
  assert.ok(gapAfterComma > 0, `jeda setelah koma ${gapAfterComma}ms`);
  ok(`jeda tanda baca pada rentang suara (setelah koma: ${gapAfterComma}ms)`);

  // 4. Degenerate: banyak kata di span pendek -> tetap monoton & >0.
  const d = heuristicTrimmedAlign({ text: "kata ".repeat(40) + "akhir", voiceDurMs: 900, sceneDurMs: 1200 });
  for (let i = 0; i < d.wordTimings.length; i++) {
    assert.ok(d.wordTimings[i].endMs > d.wordTimings[i].startMs, `kata ${i} berdurasi >0`);
    if (i > 0) assert.ok(d.wordTimings[i].startMs >= d.wordTimings[i - 1].endMs - 1, "monoton");
  }
  ok("40 kata pada 0.9s: semua kata >0ms dan monoton");

  // 5. WORD_ALIGNER=whisper tanpa binary -> fallback otomatis heuristic + log.
  process.env.WORD_ALIGNER = "whisper";
  const { env } = await import("../core/env.js");
  env.wordAligner = "whisper";
  const e = await alignSceneWords({ ...base, voicePath: "tidak-ada.pastimissing.wav" });
  assert.equal(e.aligner, "heuristic-trimmed", "fallback ke heuristic");
  assert.equal(e.fellBack, true, "tanda fellBack untuk QA");
  ok(`WORD_ALIGNER=whisper tanpa binary: otomatis fallback heuristic-trimmed (fellBack=${e.fellBack})`);

  // 6. whisperAlign tanpa voicePath -> null (tidak melempar).
  assert.equal(await whisperAlign(base), null, "whisperAlign tanpa path -> null");
  ok("whisperAlign tanpa WAV: null, tanpa melempar error");

  // 7. Env default kembali: alignSceneWords memakai heuristic lagi.
  env.wordAligner = "heuristic-trimmed";
  const g = await alignSceneWords(base);
  assert.equal(g.fellBack, false);
  checkBounds(g.wordTimings, g.voiceStartMs, g.voiceEndMs, "default");
  ok("default heuristic-trimmed: batas suara dihormati");

  console.log(`\n=== Semua ${passed} kelompok uji aligner lolos ===`);
}

main().catch((err) => {
  console.error("Uji aligner GAGAL:", err);
  process.exit(1);
});

/* ── deteksi audio terpotong (timestamp menumpuk di ujung) ── */
{
  const { tailCollapsed } = await import("../video/timeline/aligner.js");
  const normal = [{ startMs: 0, endMs: 400 }, { startMs: 400, endMs: 800 }, { startMs: 800, endMs: 1300 }, { startMs: 1300, endMs: 1700 }];
  const cut = [{ startMs: 0, endMs: 540 }, { startMs: 540, endMs: 920 }, { startMs: 3740, endMs: 3741 }, { startMs: 3740, endMs: 3741 }, { startMs: 3740, endMs: 3741 }];
  if (tailCollapsed(normal) || !tailCollapsed(cut)) { console.error("FAIL tailCollapsed"); process.exit(1); }
  console.log("ok   deteksi audio terpotong (timestamp menumpuk)");
  // Halusinasi ASR setelah ucapan selesai TIDAK boleh dianggap audio terpotong (kata naskah tetap bertimestamp wajar).
  const { mapAsrToScript } = await import("../video/timeline/whisper-align.js");
  const script = "Udah pasang iklan tapi cuma lewat tombol Boost Post doang?".split(" ");
  const asrOk = [["Udah",0,260],["pasang",260,640],["iklan,",640,980],["tapi",1160,1280],["cuma",1280,1680],["lewat",1680,2060],["tombol",2060,2500],["Boost",2500,2840],["Post",2840,3080],["doang?",3080,3540],["...tidak",3540,3640],["di",3640,3641],["dalam",3640,3641],["kecil.",3640,3641]].map(([word,startMs,endMs]) => ({ word: String(word), startMs: Number(startMs), endMs: Number(endMs) }));
  const mapped = mapAsrToScript(script, asrOk).words;
  if (tailCollapsed(mapped)) { console.error("FAIL halusinasi ASR dianggap terpotong"); process.exit(1); }
  console.log("ok   halusinasi ASR di luar naskah tidak dianggap audio terpotong");
  const asrCut = [["klik",3380,3660],["tombol",3660,3740],["hijau",3740,3741],["Buat,",3740,3741],["lalu",3740,3741],["pilih",3740,3741],["objektif",3740,3741],["Penjualan.",3740,3741]].map(([word,startMs,endMs]) => ({ word: String(word), startMs: Number(startMs), endMs: Number(endMs) }));
  const mappedCut = mapAsrToScript("klik tombol hijau Buat, lalu pilih objektif Penjualan.".split(" "), asrCut).words;
  if (!tailCollapsed(mappedCut)) { console.error("FAIL audio terpotong tidak terdeteksi"); process.exit(1); }
  console.log("ok   kata naskah yang menumpuk di ujung = audio terpotong");
}
