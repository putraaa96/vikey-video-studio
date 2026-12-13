import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { env } from "../core/env.js";
import { prisma } from "../core/db.js";
import { generateVoice } from "../video/voice-engine/index.js";

/**
 * Uji sintesis ElevenLabs (tanpa membuat job, tanpa panggilan LLM):
 *   docker compose exec -w /app agent-worker npx tsx scripts/voice-compare-elevenlabs.ts
 * Memakai wrapper generateVoice() produksi sehingga cost_events
 * VOICE_GENERATION ikut tercatat (videoJobId kosong).
 * Output: storage/voice-compare/elevenlabs-k*.mp3
 */

const SENTENCES = [
  "Halo, selamat datang di Vikey Video Studio. Hari ini kita bahas cara menghemat pengeluaran bulanan.",
  "Kafein bertahan lima sampai enam jam, jadi ngopi jam empat sore bisa bikin susah tidur.",
];

async function main() {
  if (env.voiceProvider !== "elevenlabs") {
    throw new Error(`VOICE_PROVIDER harus "elevenlabs" (sekarang: "${env.voiceProvider}")`);
  }
  const outDir = path.resolve(process.cwd(), "storage", "voice-compare");
  await mkdir(outDir, { recursive: true });

  for (const [i, text] of SENTENCES.entries()) {
    const r = await generateVoice(text, { language: "id" });
    if (r.provider !== "elevenlabs") throw new Error(`provider tak terduga: ${r.provider}`);
    const out = path.join(outDir, `elevenlabs-k${i + 1}.mp3`);
    await copyFile(r.filePath, out);
    console.log(`k${i + 1}: ${text.length} chars, ${r.durationMs} ms -> ${out}`);
  }
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error("voice-compare-elevenlabs GAGAL:", String(err));
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
