import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { MotionCatalog } from "../motion/preset-schema.js";
import type { AudioConfig } from "./config.js";
import { duckEnvelope, voiceIntervals } from "./ducking.js";
import { MUSIC_REFERENCE_LUFS, attributionLines, loadMusicLibrary, musicLibraryDir, pickTrack, verifyTrack, type MusicTrack } from "./music-library.js";
import { deriveSfxCues, type SceneForAudio, type SfxCue } from "./sfx-cues.js";
import { SAMPLE_RATE, encodeWavStereo, synthSfx } from "./sfx-synth.js";

const execFileAsync = promisify(execFile);

export type AudioPlan = {
  config: AudioConfig;
  music: null | {
    source: "library" | "legacy-folder";
    trackId: string;
    title: string;
    file: string;
    sha256: string | null;
    license: MusicTrack["license"] | null;
    gainDb: number;
    normalizeDb: number;
    looped: boolean;
  };
  sfx: { enabled: boolean; count: number; cues: SfxCue[] };
  duck: { intervals: number };
  attribution: string[];
  warnings: string[];
  /** berkas bed yang siap dicampur (WAV 44,1 kHz stereo, panjang = durasi video) */
  musicWav?: string;
  sfxWav?: string;
};

/** Loudness terintegrasi (LUFS) lewat ebur128; null bila gagal. */
export async function measureLoudness(file: string): Promise<number | null> {
  try {
    const r = await execFileAsync("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "ebur128=peak=none", "-f", "null", "-"], { maxBuffer: 16 * 1024 * 1024, timeout: 120_000 }).catch((e) => e as { stderr?: string });
    const m = [...String((r as { stderr?: string }).stderr ?? "").matchAll(/I:\s+(-?\d+(?:\.\d+)?)\s+LUFS/g)];
    return m.length ? Number(m[m.length - 1][1]) : null;
  } catch {
    return null;
  }
}

export async function probeDurationS(file: string): Promise<number | null> {
  const probe = await execFileAsync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file], { timeout: 30_000 }).catch(() => null);
  const v = probe ? Number(String(probe.stdout).trim()) : NaN;
  return Number.isFinite(v) ? v : null;
}

async function decodeStereoF32(file: string, durationS: number): Promise<{ l: Float32Array; r: Float32Array; looped: boolean }> {
  const trackS = await probeDurationS(file);
  const looped = trackS !== null && trackS + 0.05 < durationS;
  const args = ["-hide_banner", "-loglevel", "error", ...(looped ? ["-stream_loop", "-1"] : []), "-i", file, "-t", durationS.toFixed(3), "-vn", "-ac", "2", "-ar", String(SAMPLE_RATE), "-f", "f32le", "-"];
  const raw = await new Promise<Buffer>((resolve, reject) => {
    execFile("ffmpeg", args, { encoding: "buffer", maxBuffer: 1024 * 1024 * 1024, timeout: 5 * 60_000 }, (err, stdout) => (err ? reject(err) : resolve(stdout as unknown as Buffer)));
  });
  const frames = Math.floor(raw.length / 8);
  const l = new Float32Array(frames);
  const r = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    l[i] = raw.readFloatLE(i * 8);
    r[i] = raw.readFloatLE(i * 8 + 4);
  }
  return { l, r, looped };
}

export type BuildBedsInput = {
  videoJobId: string;
  totalDurationS: number;
  scenes: SceneForAudio[];
  config: AudioConfig;
  catalog: MotionCatalog;
  workDir: string;
  /** "none" mematikan musik (preset lama) */
  legacyChoice?: string;
  /** hasil resolveMusicFile lama (folder storage/music) untuk fallback bila library kosong */
  legacyMusicFile?: string | null;
  libraryDir?: string;
  /** batas antar beat (wipe/push mendapat whoosh) */
  boundaries?: Array<{ type: string; durationMs: number }>;
};

export async function buildAudioBeds(input: BuildBedsInput): Promise<AudioPlan> {
  const { config } = input;
  const warnings: string[] = [];
  const totalMs = Math.round(input.totalDurationS * 1000);
  const totalSamples = Math.round(input.totalDurationS * SAMPLE_RATE);
  await mkdir(input.workDir, { recursive: true });
  const plan: AudioPlan = { config, music: null, sfx: { enabled: config.sfx.enabled, count: 0, cues: [] }, duck: { intervals: 0 }, attribution: [], warnings };

  /* ── SFX ── */
  const cues = deriveSfxCues(input.scenes, input.catalog, config.sfx, input.boundaries ?? []);
  if (cues.length) {
    const bed = new Float32Array(totalSamples);
    for (const c of cues) {
      const buf = synthSfx(c.sound);
      const gain = Math.pow(10, c.gainDb / 20);
      const start = Math.round((c.atMs / 1000) * SAMPLE_RATE);
      for (let i = 0; i < buf.length && start + i < totalSamples; i++) bed[start + i] += buf[i] * gain;
    }
    for (let i = 0; i < bed.length; i++) bed[i] = Math.max(-1, Math.min(1, bed[i]));
    const sfxWav = path.join(input.workDir, "sfx-bed.wav");
    await writeFile(sfxWav, encodeWavStereo(bed));
    plan.sfxWav = sfxWav;
  }
  plan.sfx.count = cues.length;
  plan.sfx.cues = cues;

  /* ── Musik ── */
  if (config.music.track !== "none" && input.legacyChoice !== "none") {
    const dir = input.libraryDir ?? musicLibraryDir();
    const lib = await loadMusicLibrary(dir);
    const requested = config.music.track;
    let track: MusicTrack | null = pickTrack(lib, { trackId: requested, mood: config.music.mood, videoDurationS: input.totalDurationS, jobId: input.videoJobId });
    if (requested !== "auto" && !track) warnings.push(`trek "${requested}" tidak ada di library`);
    let file: string | null = null;
    let loudness: number | null = null;
    let source: "library" | "legacy-folder" = "library";
    let sha: string | null = null;
    if (track) {
      const check = await verifyTrack(track, dir);
      if (!check.ok) {
        warnings.push(`trek ${track.id}: ${check.reason}`);
        track = null;
      } else {
        file = check.file;
        loudness = track.loudnessLufs;
        sha = track.sha256;
      }
    }
    if (!file && input.legacyMusicFile) {
      file = input.legacyMusicFile;
      source = "legacy-folder";
      loudness = await measureLoudness(file);
      if (lib.tracks.length === 0) warnings.push("library musik kosong: memakai berkas dari storage/music (tanpa catatan lisensi)");
    }
    if (file) {
      const decoded = await decodeStereoF32(file, input.totalDurationS);
      if (decoded.looped) warnings.push("trek lebih pendek dari video: di-loop (pilih trek lebih panjang)");
      const normalizeDb = loudness === null ? 0 : MUSIC_REFERENCE_LUFS - loudness;
      const base = Math.pow(10, (config.music.gainDb + normalizeDb) / 20);
      const words = input.scenes.flatMap((s) => s.words.map((w) => ({ startMs: s.offsetMs + w.startMs, endMs: s.offsetMs + w.endMs })));
      const intervals = voiceIntervals(words, config.music.duck.mergeGapMs);
      plan.duck.intervals = intervals.length;
      const gainEnv = duckEnvelope(totalMs, intervals, config.music.duck);
      const n = Math.min(decoded.l.length, totalSamples);
      const outL = new Float32Array(totalSamples);
      const outR = new Float32Array(totalSamples);
      const fadeIn = Math.round((config.music.fadeInMs / 1000) * SAMPLE_RATE);
      const fadeOut = Math.round((config.music.fadeOutMs / 1000) * SAMPLE_RATE);
      for (let i = 0; i < n; i++) {
        const ms = (i / SAMPLE_RATE) * 1000;
        const e0 = Math.min(gainEnv.length - 1, Math.floor(ms));
        const e1 = Math.min(gainEnv.length - 1, e0 + 1);
        const g = gainEnv[e0] + (gainEnv[e1] - gainEnv[e0]) * (ms - e0);
        let f = 1;
        if (fadeIn > 0 && i < fadeIn) f = i / fadeIn;
        if (fadeOut > 0 && i > totalSamples - fadeOut) f = Math.min(f, Math.max(0, (totalSamples - i) / fadeOut));
        const k = base * g * f;
        outL[i] = decoded.l[i] * k;
        outR[i] = decoded.r[i] * k;
      }
      const musicWav = path.join(input.workDir, "music-bed.wav");
      await writeFile(musicWav, encodeWavStereo(outL, outR));
      plan.musicWav = musicWav;
      plan.music = {
        source,
        trackId: track?.id ?? path.basename(file),
        title: track?.title ?? path.basename(file),
        file: path.basename(file),
        sha256: sha,
        license: track?.license ?? null,
        gainDb: config.music.gainDb,
        normalizeDb: Number(normalizeDb.toFixed(2)),
        looped: decoded.looped,
      };
      plan.attribution = attributionLines(track);
    }
  }
  return plan;
}

/** Ringkasan JSON (tanpa path berkas sementara) untuk manifest/delivery. */
export function publicAudioPlan(plan: AudioPlan) {
  return {
    music: plan.music,
    sfx: {
      enabled: plan.sfx.enabled,
      count: plan.sfx.count,
      cues: plan.sfx.cues.map((c) => ({ atMs: c.atMs, sound: c.sound, gainDb: c.gainDb, scene: c.sceneIndex, element: c.elementId, preset: c.preset })),
    },
    duck: { ...plan.config.music.duck, intervals: plan.duck.intervals },
    config: plan.config,
    attribution: plan.attribution,
    warnings: plan.warnings,
  };
}
