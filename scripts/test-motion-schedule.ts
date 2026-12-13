import assert from "node:assert/strict";
import { computeWordTimings } from "../video/timeline/word-timings.js";
import { cueStart } from "../video/timeline/cues.js";
import { revealTimes, voiceSpan } from "../remotion/src/templates/schedule.js";
import type { WordTiming } from "../remotion/src/timeline-types.js";

// ---------------------------------------------------------------------------
// Gerbang Fase 3 — verifikasi "item TIDAK terlihat sebelum cue, terlihat
// sesudahnya" pada level jadwal props (diizinkan gerbang: "cek frame atau
// props hasil jadwal"). revealTimes dipakai checklist/phone_mock/ui_cards/
// cta_card; algoritma cue = cueStart yang SAMA dengan jalur ASS (Fase 1).
// ---------------------------------------------------------------------------

let passed = 0;
const ok = (l: string) => { passed++; console.log(`   [PASSED] ${l}`); };

const NARASI = "Mulai dari riset pasar dulu, lalu susun hook yang kuat, dan simpan videonya sekarang.";
const TIMINGS: WordTiming[] = computeWordTimings(NARASI, 9000);
const TOTAL_MS = 9450; // durasi scene (suara + tail gap)

function main() {
  console.log("=== Checklist: item tersembunyi sebelum cue, muncul TEPAT saat cue ===");

  // 1. Jadwal checklist ber-cue.
  const cues = ["riset pasar", "susun hook", "simpan videonya"];
  const sched = revealTimes(cues, TIMINGS, TOTAL_MS);
  assert.equal(sched.length, 3);
  for (const [i, cue] of cues.entries()) {
    const cueMs = cueStart(TIMINGS, cue)!;
    assert.ok(cueMs !== null, `cue "${cue}" ada di narasi`);
    assert.equal(sched[i].startMs, cueMs, `item ${i} mulai PERSIS saat cue diucapkan`);
    assert.equal(sched[i].cueMissing, false);
    // Bukti "sebelum cue": frame tepat sebelum cue -> item belum tampil
    // (startMs > waktu frame); sesudah cue -> tampil (startMs <= waktu).
    const frameBeforeMs = cueMs - 80;
    assert.ok(frameBeforeMs < sched[i].startMs, `item ${i} TIDAK terlihat 80ms sebelum cue`);
    assert.ok(sched[i].startMs <= cueMs + 1, `item ${i} terlihat tepat sesudah cue`);
  }
  assert.ok(
    sched[0].startMs < sched[1].startMs && sched[1].startMs < sched[2].startMs,
    "jadwal monoton naik (item muncul berurutan)",
  );
  ok(`3 item checklist dijadwalkan dari cue (0.90s / ${(sched[1].startMs / 1000).toFixed(2)}s / ${(sched[2].startMs / 1000).toFixed(2)}s), monoton, tersembunyi sebelum cue`);

  console.log("\n=== Cue tidak ketemu: fallback proporsional + penanda cueMissing ===");

  // 2. Cue ngasal -> fallback pada rentang suara + cueMissing=true.
  const missing = revealTimes(["riset pasar", "frasa ini tidak ada di narasi"], TIMINGS, TOTAL_MS);
  assert.equal(missing[0].cueMissing, false);
  assert.equal(missing[1].cueMissing, true, "cue ngasal ditandai cueMissing");
  const span = voiceSpan(TIMINGS, TOTAL_MS);
  assert.ok(missing[1].startMs >= span.startMs && missing[1].startMs <= span.endMs, "fallback dalam rentang SUARA (bukan rentang scene)");
  assert.ok(missing[0].startMs < missing[1].startMs, "tetap monoton setelah fallback");
  ok(`cueMissing=true; fallback ${(missing[1].startMs / 1000).toFixed(2)}s di dalam rentang suara ${span.startMs / 1000}..${span.endMs / 1000}s`);

  console.log("\n=== phone_mock: kursor pada cue; baris proporsional rentang suara ===");

  // 3. Kursor bergerak pada cue actionCue.
  const cursor = revealTimes(["susun hook"], TIMINGS, TOTAL_MS)[0];
  assert.equal(cursor.startMs, cueStart(TIMINGS, "susun hook"), "kursor mulai saat cue diucapkan");
  assert.equal(cursor.cueMissing, false);

  // 4. Baris tanpa cue: terbagi proporsional DI DALAM rentang suara.
  const rows = revealTimes([undefined, undefined, undefined], TIMINGS, TOTAL_MS);
  for (const r of rows) {
    assert.ok(r.startMs >= span.startMs && r.startMs <= span.endMs, "baris di dalam rentang suara");
    assert.equal(r.cueMissing, false);
  }
  assert.ok(rows[0].startMs < rows[1].startMs && rows[1].startMs < rows[2].startMs, "baris berurutan");
  ok(`kursor cue di ${(cursor.startMs / 1000).toFixed(2)}s; 3 baris proporsional ${(rows[0].startMs / 1000).toFixed(2)}/${(rows[1].startMs / 1000).toFixed(2)}/${(rows[2].startMs / 1000).toFixed(2)}s`);

  console.log("\n=== Tanpa timings: seluruh durasi scene jadi rentang (degenerate) ===");

  // 5. Tanpa wordTimings -> fallback penuh (jalur uji tanpa audio).
  const bare = revealTimes(["apa saja"], undefined, 4000);
  assert.ok(bare[0].startMs > 0 && bare[0].startMs < 4000, "fallback di dalam durasi");
  ok(`tanpa timings: fallback ${(bare[0].startMs / 1000).toFixed(2)}s dari 4.0s`);

  console.log(`\n=== Semua ${passed} kelompok uji motion-schedule lolos ===`);
}

main();
