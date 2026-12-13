import { execFile } from "node:child_process";
import { copyFile, mkdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { SKIT_SFX, synthSkitSfx } from "../audio/skit-sfx.js";
import { encodeWavStereo } from "../audio/sfx-synth.js";
import { getServeUrl, renderCompositionToMp4 } from "../../video/renderer/remotion-api.js";
import { skitDurationFrames, SKIT_FPS, type SkitBeat, type SkitVoiceClip } from "../../remotion/src/skit/types.js";

const execFileAsync = promisify(execFile);

/** Loudness akhir skit (standar platform video pendek). */
const TARGET_LUFS = -14;

/**
 * Bundle Remotion bersama (getServeUrl) adalah folder di disk; isi
 * `public/` disalin saat bundle dibuat dan disajikan per permintaan saat
 * render. Berkas per job (suara) dan SFX skit (dibuat runtime, tidak ada di
 * image) disalin ke `<bundle>/public/...` tepat sebelum render, lalu suara
 * job dibuang lagi. Dengan begitu bundle tidak perlu dibangun ulang per job.
 */
async function bundlePublicDir(): Promise<string> {
  const serveUrl = await getServeUrl();
  if (/^https?:\/\//.test(serveUrl)) throw new Error(`bundle Remotion bukan folder lokal (${serveUrl}); skit butuh public/ yang bisa ditulis`);
  return path.join(serveUrl, "public");
}

const exists = (p: string) => stat(p).then(() => true, () => false);

async function ensureSfx(publicDir: string): Promise<void> {
  const dir = path.join(publicDir, "skit", "sfx");
  await mkdir(dir, { recursive: true });
  for (const sound of SKIT_SFX) {
    const file = path.join(dir, `${sound}.wav`);
    if (!(await exists(file))) await writeFile(file, encodeWavStereo(synthSkitSfx(sound)));
  }
}

export interface SkitRenderResult {
  outputPath: string;
  durationSeconds: number;
}

/**
 * Render skit → `outputPath` (MP4, loudness -14 LUFS).
 * `voiceDir` berisi file klip; `voice[i].src` = `<srcPrefix>/<file>`.
 */
export async function renderSkit(opts: {
  jobId: string;
  beats: SkitBeat[];
  voice: (SkitVoiceClip | null)[];
  pov?: string;
  poster?: string;
  voiceDir: string;
  srcPrefix: string;
  outputPath: string;
}): Promise<SkitRenderResult> {
  const publicDir = await bundlePublicDir();
  await ensureSfx(publicDir);
  const jobPublic = path.join(publicDir, opts.srcPrefix);
  await mkdir(jobPublic, { recursive: true });
  const raw = `${opts.outputPath}.raw.mp4`;
  try {
    for (const clip of opts.voice) {
      if (!clip) continue;
      const name = clip.src.split("/").pop()!;
      await copyFile(path.join(opts.voiceDir, name), path.join(jobPublic, name));
    }
    await mkdir(path.dirname(opts.outputPath), { recursive: true });
    await renderCompositionToMp4({ compositionId: "Skit", inputProps: { beats: opts.beats, voice: opts.voice, pov: opts.pov, poster: opts.poster }, outputLocation: raw });
    await execFileAsync(
      "ffmpeg",
      ["-v", "error", "-y", "-i", raw, "-c:v", "copy", "-af", `loudnorm=I=${TARGET_LUFS}:TP=-1.5:LRA=11`, "-ar", "48000", "-c:a", "aac", "-b:a", "160k", opts.outputPath],
      { timeout: 5 * 60_000 },
    );
  } finally {
    await rm(jobPublic, { recursive: true, force: true });
    await rm(raw, { force: true });
  }
  return { outputPath: opts.outputPath, durationSeconds: skitDurationFrames(opts.beats, opts.voice) / SKIT_FPS };
}
