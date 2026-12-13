/**
 * Ukur laju bicara (kata ucapan per detik SUARA aktif) dari WAV suara nyata di DB.
 *   docker compose exec agent-worker npx tsx scripts/measure-voice-tempo.ts [maxFiles]
 * Dipakai untuk memilih EDGE_TTS_TEMPO_TARGET dan memeriksa sebaran antar-beat.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { prisma } from "../core/db.js";
import { normalizeForSpeech } from "../video/voice-engine/normalize.js";
import { speechRate } from "../video/voice-engine/tempo.js";

const max = Number(process.argv[2] ?? 80);
void promisify(execFile);
const scenes = await prisma.scene.findMany({ where: { voiceAssetPath: { not: null } }, select: { voiceOver: true, voiceAssetPath: true, videoJobId: true }, orderBy: { updatedAt: "desc" }, take: max * 3 });
const seen = new Set<string>();
const rows: Array<{ file: string; words: number; rate: number; cps: number }> = [];
for (const s of scenes) {
  const f = s.voiceAssetPath!;
  if (seen.has(f)) continue;
  seen.add(f);
  if (!path.basename(f).startsWith("edge-")) continue;
  const words = normalizeForSpeech(s.voiceOver).split(/\s+/).filter(Boolean).length;
  const letters = normalizeForSpeech(s.voiceOver).replace(/[^\p{L}\p{N}]/gu, "").length;
  const r = await speechRate(f, letters).catch(() => null);
  if (r) rows.push({ file: path.basename(f), words, rate: r.unitsPerSecond, cps: letters / r.activeS });
  if (rows.length >= max) break;
}
if (!rows.length) { console.log("tidak ada WAV edge di DB"); process.exit(0); }
const rates = rows.map((r) => r.rate).sort((a, b) => a - b);
const q = (p: number) => rates[Math.min(rates.length - 1, Math.floor(p * rates.length))];
const mean = rates.reduce((a, b) => a + b, 0) / rates.length;
const sd = Math.sqrt(rates.reduce((a, b) => a + (b - mean) ** 2, 0) / rates.length);
console.log(`n=${rows.length}  median=${q(0.5).toFixed(2)}  rata2=${mean.toFixed(2)}  sd=${sd.toFixed(2)} (${((sd / mean) * 100).toFixed(1)}%)  p10=${q(0.1).toFixed(2)}  p90=${q(0.9).toFixed(2)}  min=${rates[0].toFixed(2)}  max=${rates[rates.length - 1].toFixed(2)}`);
{ const c = rows.map((r) => r.cps); const m = c.reduce((a, b) => a + b, 0) / c.length; const v = Math.sqrt(c.reduce((a, b) => a + (b - m) ** 2, 0) / c.length); console.log(`huruf/dtk: rata2=${m.toFixed(1)} sd=${((v / m) * 100).toFixed(1)}%`); }
const med = q(0.5);
for (const band of [0.06, 0.08, 0.1]) {
  const within = rates.filter((r) => Math.abs(r / med - 1) <= band).length;
  console.log(`dalam ±${Math.round(band * 100)}% dari median: ${within}/${rates.length}`);
}
for (const r of rows.slice(0, 12)) console.log(`${r.file.slice(0, 22)}  ${String(r.words).padStart(3)} kata  ${r.rate.toFixed(2)} kata/dtk`);
await prisma.$disconnect();
process.exit(0);
