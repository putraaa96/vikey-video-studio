/**
 * Mengukur "dead air" (hening tak terencana) pada satu set fixture WAV.
 * Murni FFmpeg/ffprobe: silencedetect pada -45dB, minimal 0.05s.
 *
 * Dua mode:
 *  - SEBELUM (pipeline lama): scene = durasi WAV + tail gap 0.5s
 *    => dead air per scene = lead + tail silence WAV + 0.5s.
 *  - SESUDAH (Fase 0): WAV di-trim memakai fungsi asli
 *    `trimSilenceInPlace` dari video/voice-engine + tail gap 0.15s
 *    => dead air per scene = residual lead + residual tail + 0.15s.
 *
 * Jalankan: npx tsx scripts/measure-dead-air.ts
 */
import { mkdir, copyFile, rm } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { trimSilenceInPlace } from "../video/voice-engine/index.js";
import { env } from "../core/env.js";

const execFileAsync = promisify(execFile);

const OLD_TAIL_GAP_S = 0.5; // nilai SCENE_TAIL_GAP_S sebelum Fase 0

interface FileStat {
  file: string;
  durationS: number;
  leadS: number;
  tailS: number;
  totalSilenceS: number;
  deadAirS: number;
}

async function runSilenceDetect(file: string): Promise<{ dur: number; silences: Array<{ start: number; end: number }> }> {
  const probe = await execFileAsync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { timeout: 15_000 });
  const dur = parseFloat(probe.stdout.trim());
  const { stderr } = await execFileAsync(
    "ffmpeg",
    ["-hide_banner", "-i", file, "-af", "silencedetect=noise=-45dB:d=0.05", "-f", "null", "-"],
    { timeout: 30_000 },
  );
  const silences: Array<{ start: number; end: number }> = [];
  const starts = [...stderr.matchAll(/silence_start:\s*([\d.]+)/g)].map((m) => Number(m[1]));
  const ends = [...stderr.matchAll(/silence_end:\s*([\d.]+)/g)].map((m) => Number(m[1]));
  for (let i = 0; i < starts.length; i++) {
    silences.push({ start: starts[i], end: i < ends.length ? ends[i] : dur });
  }
  return { dur, silences };
}

async function statFile(file: string, tailGapS: number): Promise<FileStat> {
  const { dur, silences } = await runSilenceDetect(file);
  let leadS = 0;
  if (silences.length > 0 && silences[0].start === 0) leadS = silences[0].end;
  let tailS = 0;
  const last = silences[silences.length - 1];
  if (last && last.end >= dur - 0.01) tailS = dur - last.start;
  const totalSilenceS = silences.reduce((a, s) => a + (s.end - s.start), 0);
  return {
    file: path.basename(file),
    durationS: dur,
    leadS,
    tailS,
    totalSilenceS,
    // Dead air per scene = hening awal + hening ekor + tail gap scene.
    deadAirS: leadS + tailS + tailGapS,
  };
}

async function findFixtures(): Promise<string[]> {
  const fixtureDir = path.resolve(process.cwd(), "voice-compare");
  const files: string[] = [];
  for (const n of ["a-lama-k1", "a-lama-k2", "a-lama-k3", "b-baru-k1", "b-baru-k2", "b-baru-k3"]) {
    const p = path.join(fixtureDir, `${n}.wav`);
    try {
      await execFileAsync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", p], { timeout: 10_000 });
      files.push(p);
    } catch {
      /* skip missing fixture */
    }
  }
  return files;
}

function printTable(title: string, stats: FileStat[]) {
  console.log(`\n=== ${title} ===`);
  for (const s of stats) {
    console.log(
      `${s.file}: dur=${s.durationS.toFixed(2)}s lead=${s.leadS.toFixed(2)}s tail=${s.tailS.toFixed(2)}s | dead air=${s.deadAirS.toFixed(2)}s`,
    );
  }
  const total = stats.reduce((a, s) => a + s.deadAirS, 0);
  console.log(`Total (${stats.length} scene): ${total.toFixed(2)}s`);
  return total;
}

async function main() {
  const files = await findFixtures();
  if (files.length === 0) {
    console.error("Tidak ada fixture WAV ditemukan di voice-compare/. Jalankan scripts/voice-compare.ts dulu (di container agent-worker).");
    process.exit(1);
  }

  // ---- SEBELUM: pipeline lama (tanpa trim, tail gap 0.5s) ------------------
  const before: FileStat[] = [];
  for (const f of files) before.push(await statFile(f, OLD_TAIL_GAP_S));
  const totalBefore = printTable(`DEAD AIR SEBELUM (pipeline lama: tanpa trim + gap ${OLD_TAIL_GAP_S}s)`, before);

  // ---- SESUDAH: Fase 0 (trimSilenceInPlace asli + gap env 0.15s) -----------
  const tmpDir = path.resolve(process.cwd(), "storage", "tmp-dead-air");
  await mkdir(tmpDir, { recursive: true });
  const after: FileStat[] = [];
  for (const f of files) {
    const copy = path.join(tmpDir, path.basename(f));
    await copyFile(f, copy);
    const trimmedMs = await trimSilenceInPlace(copy);
    if (trimmedMs === null) throw new Error(`trim gagal pada ${f}`);
    after.push(await statFile(copy, env.sceneTailGapS));
  }
  const totalAfter = printTable(`DEAD AIR SESUDAH (Fase 0: trimSilenceInPlace + gap ${env.sceneTailGapS}s)`, after);
  await rm(tmpDir, { recursive: true, force: true });

  console.log(`\n=== RINGKASAN ===`);
  console.log(`Sebelum : ${totalBefore.toFixed(2)}s dead air (${files.length} scene)`);
  console.log(`Sesudah : ${totalAfter.toFixed(2)}s dead air (${files.length} scene)`);
  console.log(`Turun   : ${(totalBefore - totalAfter).toFixed(2)}s (${(((totalBefore - totalAfter) / totalBefore) * 100).toFixed(0)}%)`);
  console.log(`Target gerbang: <= 1.00s untuk video ~25 dtk (5 scene) -> proyeksi 5 scene = ${(totalAfter / files.length * 5).toFixed(2)}s`);
}

main().catch((err) => {
  console.error("Pengukuran GAGAL:", err);
  process.exit(1);
});
