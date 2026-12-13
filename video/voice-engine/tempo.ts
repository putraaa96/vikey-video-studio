import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** Jeda ≥ ini (dtk) di dalam audio TIDAK dihitung sebagai waktu bicara. */
const SILENCE_MIN_S = 0.12;
const SILENCE_DB = -38;

/** Total detik bersuara (di luar hening ≥ SILENCE_MIN_S) dari keluaran `silencedetect`. Murni; diuji. */
export function activeSpeechSeconds(totalS: number, silencedetectStderr: string): number {
  let silent = 0;
  for (const m of silencedetectStderr.matchAll(/silence_duration:\s*([\d.]+)/g)) silent += Number(m[1]);
  return Math.max(0, totalS - silent);
}

/** Faktor atempo menuju target: dijepit ±maxDeviation; selisih kecil (< deadband) tidak diubah. Murni; diuji. */
export function tempoFactor(rate: number, target: number, maxDeviation: number, deadband = 0.02): number {
  if (!(rate > 0) || !(target > 0)) return 1;
  const raw = target / rate;
  const f = Math.min(1 + maxDeviation, Math.max(1 - maxDeviation, raw));
  return Math.abs(f - 1) < deadband ? 1 : Number(f.toFixed(3));
}

/** Jumlah huruf/angka teks ucapan: proksi suku kata yang lebih stabil daripada jumlah kata. */
export function spokenUnits(spoken: string): number {
  return spoken.replace(/[^\p{L}\p{N}]/gu, "").length;
}

export async function speechRate(wavPath: string, units: number): Promise<{ unitsPerSecond: number; activeS: number; totalS: number } | null> {
  if (units < 12) return null; // kalimat sangat pendek: laju tidak stabil
  const probe = await execFileAsync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", wavPath], { timeout: 15_000 });
  const totalS = parseFloat(probe.stdout.trim());
  if (!Number.isFinite(totalS) || totalS <= 0.5) return null;
  const sd = await execFileAsync("ffmpeg", ["-hide_banner", "-nostats", "-i", wavPath, "-af", `silencedetect=noise=${SILENCE_DB}dB:d=${SILENCE_MIN_S}`, "-f", "null", "-"], { timeout: 30_000, maxBuffer: 8 * 1024 * 1024 }).then((r) => r.stderr, (e: { stderr?: string }) => e.stderr ?? "");
  const activeS = activeSpeechSeconds(totalS, sd);
  if (activeS < 0.4) return null;
  return { unitsPerSecond: units / activeS, activeS, totalS };
}
