/** Pemerataan tempo suara + penanda suara cadangan — tes offline. */
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.EDGE_TTS_TEMPO_TARGET = "12.9";
process.env.EDGE_TTS_TEMPO_MAX = "0.08";

const { activeSpeechSeconds, tempoFactor, spokenUnits } = await import("../video/voice-engine/tempo.js");
const { voiceProviderOfPath, isBackupVoice } = await import("../video/voice-engine/provider-of.js");
const { equalizeTempoInPlace, probeAudioDurationMs } = await import("../video/voice-engine/index.js");

let failed = 0;
const ok = (c: boolean, n: string, x = "") => { console.log(`${c ? "ok  " : "FAIL"} ${n}${x ? " — " + x : ""}`); if (!c) failed++; };

/* ── fungsi murni ── */
ok(tempoFactor(12.9, 12.9, 0.08) === 1, "laju sama dengan sasaran: tidak diubah");
ok(tempoFactor(12.7, 12.9, 0.08) === 1, "selisih < 2% (deadband): tidak diubah");
ok(Math.abs(tempoFactor(14, 12.9, 0.08) - 12.9 / 14) < 0.001, "terlalu cepat: diperlambat sebanding", String(tempoFactor(14, 12.9, 0.08)));
ok(tempoFactor(20, 12.9, 0.08) === 0.92, "dijepit -8%");
ok(tempoFactor(8, 12.9, 0.08) === 1.08, "dijepit +8%");
ok(tempoFactor(0, 12.9, 0.08) === 1 && tempoFactor(13, 0, 0.08) === 1, "masukan tidak valid: tidak diubah");
ok(Math.abs(activeSpeechSeconds(10, "silence_duration: 1.5\n...silence_duration: 0.5") - 8) < 1e-9, "detik suara aktif = total - hening");
ok(spokenUnits("ei ai, 12 kata!") === 10, "unit ucapan = huruf+angka", String(spokenUnits("ei ai, 12 kata!")));

/* ── penanda suara cadangan ── */
ok(voiceProviderOfPath("/x/voice/edge-1a2b.wav") === "edge" && voiceProviderOfPath("C:\\v\\piper-3f-9.wav") === "piper" && voiceProviderOfPath(null) === null, "penyedia dari nama berkas");
ok(isBackupVoice("/x/piper-1.wav", "edge") === true, "Edge dikonfigurasi tetapi berkas Piper = cadangan");
ok(isBackupVoice("/x/edge-1.wav", "edge") === false, "berkas Edge = bukan cadangan");
ok(isBackupVoice("/x/piper-1.wav", "piper") === false && isBackupVoice(null, "edge") === false, "Piper dipilih sendiri / belum ada suara = bukan cadangan");

/* ── pemerataan tempo pada WAV sintetis (ffmpeg) ── */
const dir = await mkdtemp(path.join(tmpdir(), "tempo-"));
try {
  // 3 letupan nada 1,2 dtk dipisah hening 0,4 dtk = 3,6 dtk aktif, total ~4,4 dtk
  const wav = path.join(dir, "a.wav");
  const burst = "sine=f=300:d=1.2";
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", burst, "-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono:d=0.4", "-f", "lavfi", "-i", burst, "-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono:d=0.4", "-f", "lavfi", "-i", burst,
    "-filter_complex", "[0:a]aresample=24000[a0];[2:a]aresample=24000[a2];[4:a]aresample=24000[a4];[a0][1:a][a2][3:a][a4]concat=n=5:v=0:a=1[o]", "-map", "[o]", "-ac", "1", "-c:a", "pcm_s16le", wav]);
  const before = (await probeAudioDurationMs(wav))!;
  // 3,6 dtk aktif; 72 huruf → 20 huruf/dtk (jauh di atas 12,9) → dijepit 0,92 → durasi ~ /0.92
  const spoken = "a".repeat(72);
  const f = await equalizeTempoInPlace(wav, spoken);
  const after = (await probeAudioDurationMs(wav))!;
  ok(f === 0.92, "terlalu cepat: faktor dijepit 0,92", String(f));
  ok(Math.abs(after / before - 1 / 0.92) < 0.02, "durasi memanjang sebanding", `${before}ms → ${after}ms`);
  const f2 = await equalizeTempoInPlace(wav, "a".repeat(40)); // ~laju setelah diperlambat: 40/(3.6/0.92)=10.2 → naik, faktor ~1,08 terjepit
  ok(f2 >= 1 && f2 <= 1.08, "laju rendah: dipercepat dalam batas", String(f2));
  const f3 = await equalizeTempoInPlace(wav, "ab"); // terlalu pendek
  ok(f3 === 1, "teks sangat pendek: tidak diubah");
} finally {
  await rm(dir, { recursive: true, force: true });
}

console.log(failed ? `\n${failed} GAGAL` : "\nsemua lulus");
process.exit(failed ? 1 : 0);
