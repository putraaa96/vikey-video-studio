import assert from "node:assert/strict";
import path from "node:path";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { probeAudioDurationMs } from "../video/voice-engine/index.js";
import { resolveSceneDuration, computeSequentialBounds } from "../video/timeline/index.js";

const execFileAsync = promisify(execFile);
const TMP = path.resolve(process.cwd(), "storage/tmp/p1-step4-test");

let passed = 0;
function ok(label: string) {
  passed++;
  console.log(`   [PASSED] ${label}`);
}

async function makeSineWav(file: string, seconds: number) {
  await execFileAsync(
    "ffmpeg",
    ["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`, "-ar", "44100", "-ac", "1", file],
    { timeout: 30_000 },
  );
}

async function main() {
  await mkdir(TMP, { recursive: true });
  console.log("=== Uji P1 Langkah 4: Durasi Adegan Mengikuti Durasi WAV ===");

  // ---- 1. probeAudioDurationMs pada WAV nyata berdurasi beda ---------------
  console.log("\n1. Probe durasi WAV nyata (3.0s dan 5.2s)...");
  const wav3 = path.join(TMP, "narasi-3s.wav");
  const wav52 = path.join(TMP, "narasi-52.wav");
  await makeSineWav(wav3, 3.0);
  await makeSineWav(wav52, 5.2);

  const d3 = await probeAudioDurationMs(wav3);
  const d52 = await probeAudioDurationMs(wav52);
  console.log(`   WAV 3s  -> ${d3} ms`);
  console.log(`   WAV 5.2s -> ${d52} ms`);
  assert.ok(d3 !== null && Math.abs(d3 - 3000) <= 200, `durasi 3s meleset: ${d3}`);
  assert.ok(d52 !== null && Math.abs(d52 - 5200) <= 200, `durasi 5.2s meleset: ${d52}`);
  ok("ffprobe membaca durasi WAV berbeda secara akurat");

  // ---- 2. WAV hilang dan rusak -> null eksplisit ---------------------------
  console.log("\n2. WAV hilang dan WAV rusak dilaporkan null (bukan durasi default)...");
  const missing = await probeAudioDurationMs(path.join(TMP, "tidak-ada.wav"));
  assert.equal(missing, null);
  const corrupt = path.join(TMP, "rusak.wav");
  await writeFile(corrupt, "INI BUKAN FILE WAV, HANYA TEKS.");
  const corruptD = await probeAudioDurationMs(corrupt);
  assert.equal(corruptD, null);
  ok("WAV hilang/rusak -> null dengan log alasan, tidak diasumsikan 9 detik");

  // ---- 3. resolveSceneDuration: probed / estimate / min fallback -----------
  console.log("\n3. Durasi adegan = WAV + jeda 0.5s, dengan batas minimum...");
  const t1 = resolveSceneDuration(3000, null, "");
  assert.equal(t1.durationS, 3.5);
  assert.equal(t1.source, "probed");

  const t2 = resolveSceneDuration(null, 4000, "WAV rusak");
  assert.equal(t2.durationS, 4.5);
  assert.equal(t2.source, "engine_estimate");
  assert.equal(t2.reason, "WAV rusak");

  const t3 = resolveSceneDuration(null, null, "tidak ada audio sama sekali");
  assert.equal(t3.durationS, 2.0);
  assert.equal(t3.source, "min_fallback");

  const t4 = resolveSceneDuration(900, null, ""); // WAV sangat pendek
  assert.equal(t4.durationS, 1.5, "WAV 0.9s + gap 0.5s = 1.4s harus dinaikkan ke minimum adegan 1.5s");
  ok(`probed=${t1.durationS}s, estimate=${t2.durationS}s, min=${t3.durationS}s, clamp pendek=${t4.durationS}s`);

  // ---- 4. computeSequentialBounds: berurutan tanpa celah/tumpang tindih ----
  console.log("\n4. Batas clip berurutan tanpa celah atau tumpang tindih...");
  const bounds = computeSequentialBounds([
    { sceneIndex: 0, durationS: 3.5 },
    { sceneIndex: 1, durationS: 5.7 },
    { sceneIndex: 2, durationS: 6.6 },
  ]);
  assert.deepEqual(
    bounds.map((b) => b.startSecond),
    [0, 3.5, 9.2],
  );
  assert.deepEqual(
    bounds.map((b) => b.endSecond),
    [3.5, 9.2, 15.8],
  );
  for (let i = 1; i < bounds.length; i++) {
    assert.equal(bounds[i].startSecond, bounds[i - 1].endSecond, `scene ${i} harus mulai tepat setelah scene ${i - 1}`);
  }
  ok("start[i] === end[i-1] untuk semua scene; total = 15.8s (bukan 45s paksa)");

  // ---- 5. Skenario end-to-end ringan: probe -> resolve -> bounds -----------
  console.log("\n5. Rangkaian probe -> resolve -> bounds dengan WAV nyata...");
  const realDurations = await Promise.all([probeAudioDurationMs(wav3), probeAudioDurationMs(wav52)]);
  const timings = realDurations.map((ms, i) =>
    resolveSceneDuration(ms, 9000 + i * 1000, `fallback-${i}`), // estimate 9s sengaja salah; harus diabaikan karena probe sukses
  );
  const b2 = computeSequentialBounds(timings.map((t, i) => ({ sceneIndex: i, durationS: t.durationS })));
  assert.equal(timings[0].source, "probed");
  assert.equal(timings[1].source, "probed");
  assert.equal(b2[0].endSecond, b2[1].startSecond);
  const total = b2[b2.length - 1].endSecond;
  assert.ok(Math.abs(total - (3.5 + 5.7)) < 0.01, `total ${total} harus 9.2`);
  ok(`Estimasi engine (9s) diabaikan saat probe sukses; total mengikuti narasi: ${total}s`);

  await rm(TMP, { recursive: true, force: true }).catch(() => {});
  console.log(`\n=== Semua ${passed} kelompok uji P1 Langkah 4 lolos ===`);
}

main().catch((err) => {
  console.error("Uji P1 Langkah 4 GAGAL:", err);
  process.exit(1);
});
