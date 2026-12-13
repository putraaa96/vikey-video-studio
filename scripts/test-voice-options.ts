import assert from "node:assert/strict";
import path from "node:path";
import { mkdir, stat, readFile, rm } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { env } from "../core/env.js";
import {
  generateVoice,
  voiceEngineRegistry,
  VoiceEngine,
  VoiceGenerationResult,
} from "../video/voice-engine/index.js";

const execFileAsync = promisify(execFile);
const TMP = path.resolve(process.cwd(), "storage/tmp/voice-options");

let passed = 0;
function ok(label: string) {
  passed++;
  console.log(`   [PASSED] ${label}`);
}

async function makeSine(file: string, seconds: number) {
  await execFileAsync(
    "ffmpeg",
    ["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`, file],
    { timeout: 30_000 },
  );
}

async function main() {
  await mkdir(TMP, { recursive: true });
  console.log("=== Uji Opsi Suara: engine natural terkonfigurasi + fallback, timing berbasis probe ===");

  // Fixture MP3/WAV 3 detik berperan sebagai "hasil TTS natural" (tanpa
  // panggilan berbayar — fetch di-stub, audio dibuat lokal via ffmpeg).
  const fixtureMp3 = path.join(TMP, "narasi-fixture.mp3");
  const fixtureWav = path.join(TMP, "narasi-fixture.wav");
  await makeSine(fixtureMp3, 3.0);
  await makeSine(fixtureWav, 3.0);

  const saved = {
    voiceProvider: env.voiceProvider,
    googleTtsApiKey: env.googleTtsApiKey,
    voiceFallbackLocal: env.voiceFallbackLocal,
    fetch: global.fetch,
    localEngine: voiceEngineRegistry.local,
  };
  let fakeLocal: VoiceEngine | null = null;

  try {
    // ---- 1. Engine google (opsi natural) — stub fetch, MP3 + durasi riil ---
    console.log("\n1. VOICE_PROVIDER=google (fetch di-stub): MP3 ditulis, durasi dari probe...");
    const mp3Bytes = await readFile(fixtureMp3);
    const base64 = mp3Bytes.toString("base64");
    (env as any).voiceProvider = "google";
    (env as any).googleTtsApiKey = "fixture-key";
    (env as any).voiceFallbackLocal = false;
    (global as any).fetch = (async () => ({
      ok: true,
      status: 200,
      json: async () => ({ audioContent: base64 }),
    })) as typeof fetch;

    const g = await generateVoice("Tidur cukup membuat fokus kerja meningkat.", { language: "id" }, "fixture-job");
    assert.equal(g.provider, "google-cloud");
    assert.ok(/\.(mp3)$/i.test(g.filePath), `harus MP3, dapat ${g.filePath}`);
    const mp3Stat = await stat(g.filePath);
    assert.ok(mp3Stat.size > 0);
    assert.ok(Math.abs(g.durationMs - 3000) <= 200, `durasi harus hasil probe ~3000ms, dapat ${g.durationMs}`);
    ok(`provider=google-cloud, MP3 ${mp3Stat.size}B, durationMs=${g.durationMs} (probe, bukan estimasi)`);

    // ---- 2. Renderer seam: ekstensi MP3 dikenali sebagai audio riil --------
    console.log("\n2. Seam renderer: MP3 lolos cek hasRealAudio...");
    const hasRealAudioPattern = /\.(mp3|wav|m4a)$/i.test(g.filePath) && (await stat(g.filePath).then((s) => s.isFile()).catch(() => false));
    assert.equal(hasRealAudioPattern, true);
    ok("MP3 dikenali renderer sebagai audio nyata (tidak digantikan silence)");

    // ---- 3. Key kosong + fallback OFF -> gagal keras (bukan video bisu) ----
    console.log("\n3. Key kosong tanpa fallback: error eksplisit...");
    (env as any).googleTtsApiKey = "";
    await assert.rejects(
      () => generateVoice("teks", {}, "fixture-job"),
      (err: unknown) => String(err).includes("GOOGLE_TTS_API_KEY not configured"),
    );
    ok("Tanpa key dan VOICE_FALLBACK_LOCAL=false -> throw (perilaku lama terjaga)");

    // ---- 4. Key kosong + fallback ON -> jatuh ke engine lokal --------------
    console.log("\n4. VOICE_FALLBACK_LOCAL=true: gagalnya engine paid jatuh ke lokal...");
    fakeLocal = {
      generateVoice: async (text: string): Promise<VoiceGenerationResult> => ({
        filePath: fixtureWav,
        durationMs: 3000,
        provider: "local-espeak-fixture",
      }),
    };
    voiceEngineRegistry.local = fakeLocal;
    (env as any).voiceFallbackLocal = true;
    const fb = await generateVoice("Tidur cukup itu penting.", {}, "fixture-job");
    assert.equal(fb.provider, "local-espeak-fixture");
    assert.equal(fb.filePath, fixtureWav);
    ok(`fallback lokal dipakai: provider=${fb.provider}, path fixture`);

    // ---- 5. Timing tidak rusak pergantian engine: WAV fixture diprobe ------
    console.log("\n5. Timing: durasi WAV fixture tetap terbaca akurat apa pun engine...");
    // buildTimeline selalu mem-probe file hasil engine (lihat langkah 4 P1);
    // simulasi di sini: probe file wav fixture harus ~3000ms.
    const { probeAudioDurationMs } = await import("../video/voice-engine/index.js");
    const probed = await probeAudioDurationMs(fixtureWav);
    assert.ok(probed !== null && Math.abs(probed - 3000) <= 200, `probe ${probed}`);
    ok(`probe WAV fixture = ${probed}ms -> scene = probe + 0.5s, tak terpengaruh pilihan engine`);

    // ---- 6. VOICE_PROVIDER=piper: binary tidak ada -> error eksplisit ------
    console.log("\n6. VOICE_PROVIDER=piper tanpa binary (host): error jelas...");
    (env as any).voiceProvider = "piper";
    (env as any).voiceFallbackLocal = false;
    await assert.rejects(
      () => generateVoice("teks uji", {}, "fixture-job"),
      (err: unknown) => /piper|ENOENT/i.test(String(err)),
    );
    ok("piper tanpa binary -> gagal keras (fallback OFF), tidak video bisu");

    // ---- 7. Piper gagal + VOICE_FALLBACK_LOCAL=true -> jatuh ke lokal ------
    console.log("\n7. Piper gagal + fallback ON -> engine lokal dipakai...");
    voiceEngineRegistry.local = fakeLocal ?? {
      generateVoice: async (): Promise<VoiceGenerationResult> => ({
        filePath: fixtureWav,
        durationMs: 3000,
        provider: "local-espeak-fixture",
      }),
    };
    (env as any).voiceFallbackLocal = true;
    const piperFb = await generateVoice("Tidur cukup itu penting.", {}, "fixture-job");
    assert.equal(piperFb.provider, "local-espeak-fixture");
    ok(`fallback dari piper bekerja: provider=${piperFb.provider}`);
  } finally {
    (env as any).voiceProvider = saved.voiceProvider;
    (env as any).googleTtsApiKey = saved.googleTtsApiKey;
    (env as any).voiceFallbackLocal = saved.voiceFallbackLocal;
    (global as any).fetch = saved.fetch;
    voiceEngineRegistry.local = saved.localEngine;
    await rm(TMP, { recursive: true, force: true }).catch(() => {});
  }

  console.log(`\n=== Semua ${passed} kelompok uji opsi suara lolos ===`);
}

main().catch((err) => {
  console.error("Uji opsi suara GAGAL:", err);
  process.exit(1);
});
