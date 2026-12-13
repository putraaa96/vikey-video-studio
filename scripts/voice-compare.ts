import { mkdir } from "node:fs/promises";
import path from "node:path";
import { synthesizePiperVariants, defaultPiperParams, buildSpeechPhrases, normalizeForSpeech } from "../video/voice-engine/index.js";

/**
 * A/B perbandingan suara Piper (HARUS dijalankan di container agent-worker,
 * satu-satunya tempat /opt/piper ada):
 *   docker exec -w /app vikey-video-studio-v1-full-agent-worker-1 \
 *     npx tsx scripts/voice-compare.ts
 * Output: /app/storage/voice-compare/*.wav (volume Docker) — disalin ke
 * folder proyek voice-compare/ oleh pemanggil.
 *
 * Varian:
 *   a = pengaturan lama (default bawaan piper 1.2.0, tanpa frasa/jitter)
 *   b = default baru (0.95 / 0.8 / 0.9, per frasa + jitter)  [DEFAULT PERMANEN]
 *   c = variasi tinggi (noise_scale 0.9 / noise_w 1.0)
 *   d = lambat (length_scale 1.05)
 *   e = b + audio polish (highpass, kompresor, EQ hangat, echo tipis)
 */

const SENTENCES = [
  "CTR iklan tinggi tapi penjualan tetap nol? Ada yang bocor di funnelmu.",
  "Rp50.000 yang hilang tiap hari bisa jadi 3x lipat dalam setahun.",
  "Kafein bertahan 5-6 jam, jadi ngopi jam 4 sore bikin susah tidur.",
];

async function main() {
  const outDir = path.resolve(process.cwd(), "storage", "voice-compare");
  await mkdir(outDir, { recursive: true });

  const oldParams = { lengthScale: 1.0, noiseScale: 0.667, noiseW: 0.8, sentenceSilence: 0.2 }; // default piper
  const b = defaultPiperParams(); // 0.95 / 0.8 / 0.9 / 0

  for (const [si, text] of SENTENCES.entries()) {
    console.log(`Kalimat ${si + 1}: ${text}`);
    console.log(`  spoken: ${normalizeForSpeech(text)}`);
    console.log(`  frasa : ${buildSpeechPhrases(normalizeForSpeech(text)).map((p) => `"${p.phrase}"(${p.pauseMs}ms)`).join(" ")}`);
    const results = await synthesizePiperVariants(
      text,
      [
        { name: `a-lama-k${si + 1}`, params: oldParams, polish: false, jobId: `compare-${si}` },
        { name: `b-baru-k${si + 1}`, params: b, polish: false, jobId: `compare-${si}` },
        { name: `c-noise-k${si + 1}`, params: { ...b, noiseScale: 0.9, noiseW: 1.0 }, polish: false, jobId: `compare-${si}` },
        { name: `d-lambat-k${si + 1}`, params: { ...b, lengthScale: 1.05 }, polish: false, jobId: `compare-${si}` },
        { name: `e-polish-k${si + 1}`, params: b, polish: true, jobId: `compare-${si}` },
      ],
      outDir,
    );
    for (const r of results) console.log(`  -> ${r.file}`);
  }
  console.log("Selesai. Bandingkan file .wav di storage/voice-compare/ (volume Docker).");
}

main().catch((err) => {
  console.error("voice-compare GAGAL:", err);
  process.exit(1);
});
