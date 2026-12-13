/**
 * Audio deterministik (SFX dari gerak, ducking dari token, library musik) — tes offline.
 *   npx tsx scripts/test-audio.ts      (butuh ffmpeg/ffprobe)
 */
import { createHash } from "node:crypto";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { AudioConfigSchema, resolveAudioConfig } from "../core/audio/config.js";
import { SAMPLE_RATE, SFX_SOUNDS, encodeWavStereo, synthSfx } from "../core/audio/sfx-synth.js";
import { deriveSfxCues, type SceneForAudio } from "../core/audio/sfx-cues.js";
import { duckEnvelope, voiceIntervals } from "../core/audio/ducking.js";
import { LibrarySchema, TrackSchema, pickTrack, verifyTrack, sha256File, attributionLines, type MusicLibrary } from "../core/audio/music-library.js";
import { buildAudioBeds } from "../core/audio/beds.js";
import { loadMotionCatalog } from "../core/motion/preset-schema.js";

let failed = 0;
const ok = (c: boolean, n: string, x = "") => { console.log(`${c ? "ok  " : "FAIL"} ${n}${x ? " — " + x : ""}`); if (!c) failed++; };
const root = process.cwd();
const catalog = loadMotionCatalog();

/* ── sintesis ── */
for (const s of SFX_SOUNDS) {
  const a = synthSfx(s);
  const h1 = createHash("sha1").update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest("hex");
  // sintesis ulang tanpa cache harus sama: panggil modul lewat impor dinamis berparameter
  const b = (await import(`../core/audio/sfx-synth.js?x=${s}`)).synthSfx(s) as Float32Array;
  const h2 = createHash("sha1").update(Buffer.from(b.buffer, b.byteOffset, b.byteLength)).digest("hex");
  let peak = 0; for (const v of a) peak = Math.max(peak, Math.abs(v));
  ok(h1 === h2 && peak > 0.3 && peak <= 1 && a.length > 100 && a.length < SAMPLE_RATE, `sfx ${s}: deterministik, tidak senyap/clip`, `${a.length} sampel, puncak ${peak.toFixed(2)}`);
}

/* ── cue SFX dari storyboard golden ── */
const voice = JSON.parse(await readFile(path.join(root, "core/storyboard/voice-tokens.example.json"), "utf8")) as { tokens: Array<{ index: number; startMs: number; endMs: number }> };
const scenes: SceneForAudio[] = [];
let offset = 0;
for (let i = 1; i <= 9; i++) {
  const sb = JSON.parse(await readFile(path.join(root, `core/storyboard/golden-patterns/beat-0${i}.json`), "utf8"));
  const first = Number(sb.beat.startTokenId.split(":t")[1]), last = Number(sb.beat.endTokenId.split(":t")[1]);
  const toks = voice.tokens.filter((t) => t.index >= first && t.index <= last);
  const t0 = toks[0].startMs;
  const words = toks.map((t) => ({ startMs: t.startMs - t0, endMs: t.endMs - t0 }));
  const dur = words[words.length - 1].endMs + 600;
  scenes.push({ sceneIndex: i - 1, offsetMs: offset, durationMs: dur, words, storyboard: sb });
  offset += dur;
}
const cfg = AudioConfigSchema.parse({});
const cues = deriveSfxCues(scenes, catalog, cfg.sfx);
ok(cues.length > 0, "cue SFX dihasilkan dari gerak", `${cues.length} cue`);
ok(JSON.stringify(cues) === JSON.stringify(deriveSfxCues(scenes, catalog, cfg.sfx)), "cue deterministik");
const perBeatOk = scenes.every((s) => cues.filter((c) => c.sceneIndex === s.sceneIndex).length <= cfg.sfx.maxPerBeat);
ok(perBeatOk, `maks ${cfg.sfx.maxPerBeat} cue per beat`);
let gapOk = true;
for (const s of scenes) {
  const mine = cues.filter((c) => c.sceneIndex === s.sceneIndex);
  for (let i = 1; i < mine.length; i++) if (mine[i].atMs - mine[i - 1].atMs < cfg.sfx.minGapMs) gapOk = false;
}
ok(gapOk, `jarak antar cue ≥ ${cfg.sfx.minGapMs} ms`);
ok(cues.every((c) => { const s = scenes[c.sceneIndex]; return c.atMs >= s.offsetMs && c.atMs <= s.offsetMs + s.durationMs; }), "semua cue berada di dalam scene-nya");
ok(deriveSfxCues(scenes, catalog, { ...cfg.sfx, enabled: false }).length === 0, "enabled=false → tanpa cue");
ok(deriveSfxCues(scenes, catalog, { ...cfg.sfx, maxPerBeat: 1 }).length <= scenes.length, "maxPerBeat=1 dihormati");
ok(cues.every((c) => c.preset !== "fade" && c.preset !== "none"), "gerak dasar (fade/none) senyap");

/* ── ducking ── */
{
  const words = [{ startMs: 1000, endMs: 1300 }, { startMs: 1450, endMs: 1800 }, { startMs: 4000, endMs: 4400 }];
  const iv = voiceIntervals(words, 350);
  ok(iv.length === 2 && iv[0].endMs === 1800, "celah kecil digabung (anti-memompa)", JSON.stringify(iv));
  const env = duckEnvelope(6000, iv, cfg.music.duck);
  const db = (ms: number) => 20 * Math.log10(env[ms]);
  ok(Math.abs(db(1500) - cfg.music.duck.dbWhileVO) < 0.6, "tengah VO ≈ dbWhileVO", `${db(1500).toFixed(1)} dB`);
  ok(db(3000) > -0.6, "celah panjang kembali ke 0 dB", `${db(3000).toFixed(1)} dB`);
  ok(db(950) < -1 && db(1000) < cfg.music.duck.dbWhileVO + 1, "musik sudah turun penuh saat kata pertama mulai", `${db(950).toFixed(1)} → ${db(1000).toFixed(1)} dB`);
  const again = duckEnvelope(6000, iv, cfg.music.duck);
  ok(Buffer.compare(Buffer.from(env.buffer), Buffer.from(again.buffer)) === 0, "envelope deterministik");
}

/* ── library ── */
const dir = await mkdtemp(path.join(tmpdir(), "vikey-music-"));
try {
  ok(!TrackSchema.safeParse({ id: "x-track", title: "t", file: "a.wav", mood: ["calm"], durationS: 10, loudnessLufs: -14, sha256: "0".repeat(64), license: { source: "S", url: "https://e.com", type: "CC-BY", attributionRequired: true, checkedAt: "2026-01-01" } }).success, "lisensi atribusi wajib punya teks");
  // 20 dtk nada 220 Hz stereo
  const n = SAMPLE_RATE * 20;
  const tone = new Float32Array(n).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 220 * i) / SAMPLE_RATE));
  await writeFile(path.join(dir, "calm-test-01.wav"), encodeWavStereo(tone));
  const sha = await sha256File(path.join(dir, "calm-test-01.wav"));
  const lib: MusicLibrary = LibrarySchema.parse({ version: 1, tracks: [{ id: "calm-test-01", title: "Calm Test", file: "calm-test-01.wav", mood: ["calm"], durationS: 20, loudnessLufs: -9, sha256: sha, license: { source: "Test", url: "https://example.com/l", type: "CC-BY 4.0", attributionRequired: true, attributionText: "Calm Test oleh Penguji", checkedAt: "2026-10-12" } }] });
  await writeFile(path.join(dir, "library.json"), JSON.stringify(lib));
  const t = pickTrack(lib, { trackId: "auto", mood: "calm", videoDurationS: 12, jobId: "job-1" });
  ok(t?.id === "calm-test-01", "pickTrack mood");
  ok(pickTrack(lib, { trackId: "tidak-ada", videoDurationS: 12, jobId: "j" }) === null, "id tak dikenal → null (tidak mengarang)");
  ok((await verifyTrack(lib.tracks[0], dir)).ok, "verifikasi sha256 lulus");
  ok(!(await verifyTrack({ ...lib.tracks[0], sha256: "f".repeat(64) }, dir)).ok, "sha256 salah ditolak");
  ok(attributionLines(lib.tracks[0]).length === 1, "atribusi dihasilkan");

  /* ── bed: musik + SFX ── */
  const total = (scenes[scenes.length - 1].offsetMs + scenes[scenes.length - 1].durationMs) / 1000;
  const plan = await buildAudioBeds({ videoJobId: "job-1", totalDurationS: Math.min(total, 15), scenes: scenes.filter((s) => s.offsetMs < 15000), config: resolveAudioConfig({ music: { track: "auto", mood: "calm" } }), catalog, workDir: path.join(dir, "out"), libraryDir: dir });
  ok(Boolean(plan.musicWav && plan.sfxWav), "bed musik + SFX dibuat", plan.warnings.join("; "));
  ok(plan.music?.trackId === "calm-test-01" && plan.attribution.length === 1, "plan mencatat trek + atribusi");
  if (plan.musicWav) {
    const wav = await readFile(plan.musicWav);
    const pcm = new Int16Array(wav.buffer, wav.byteOffset + 44, Math.floor((wav.length - 44) / 2));
    const rms = (fromMs: number, toMs: number) => { let s = 0, c = 0; for (let i = Math.floor((fromMs / 1000) * SAMPLE_RATE) * 2; i < Math.floor((toMs / 1000) * SAMPLE_RATE) * 2 && i < pcm.length; i += 2) { s += (pcm[i] / 32768) ** 2; c++; } return Math.sqrt(s / Math.max(1, c)); };
    const durMs = Math.min(total, 15) * 1000;
    ok(rms(durMs - 200, durMs) < rms(durMs / 2 - 100, durMs / 2 + 100) * 0.5 || rms(durMs - 200, durMs) < 0.01, "fade-out di ujung video");
    // normalisasi: trek -9 LUFS diturunkan 7 dB ke -16, lalu gain -20 → puncak jauh di bawah 0 dBFS
    ok(rms(2000, 2500) < 0.05, "level musik berada jauh di bawah VO", rms(2000, 2500).toFixed(4));
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}

console.log(failed ? `\n${failed} GAGAL` : "\nsemua lulus");
process.exit(failed ? 1 : 0);
