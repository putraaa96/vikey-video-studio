/**
 * Daftarkan satu lagu ke perpustakaan musik (assets/audio/music/library.json).
 * Menghitung durasi, loudness (ebur128), dan sha256; lisensi diisi dari argumen.
 *
 *   npx tsx scripts/add-music-track.ts --file calm-pulse-01.mp3 --id calm-pulse-01 \
 *     --title "Calm Pulse" --mood calm,focus --bpm 92 \
 *     --license-source "Pixabay" --license-url "https://pixabay.com/music/..." \
 *     --license-type "Pixabay Content License" --attribution-required false \
 *     [--attribution-text "..."] [--proof-file proof/calm-pulse-01.png]
 *
 * --file relatif terhadap assets/audio/music (atau MUSIC_LIBRARY_DIR).
 */
import { readFile, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { LibrarySchema, TrackSchema, musicLibraryDir, sha256File } from "../core/audio/music-library.js";
import { measureLoudness, probeDurationS } from "../core/audio/beds.js";

const args = process.argv.slice(2);
const arg = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const need = (name: string): string => {
  const v = arg(name);
  if (!v) { console.error(`argumen --${name} wajib`); process.exit(2); }
  return v;
};

const dir = musicLibraryDir();
const file = need("file");
const abs = path.join(dir, file);
if (!(await stat(abs).catch(() => null))?.isFile()) { console.error(`berkas tidak ada: ${abs}`); process.exit(2); }

const durationS = await probeDurationS(abs);
const loudness = await measureLoudness(abs);
if (durationS === null || loudness === null) { console.error("ffprobe/ffmpeg gagal membaca berkas"); process.exit(2); }

const attributionRequired = need("attribution-required") === "true";
const track = TrackSchema.parse({
  id: need("id"),
  title: need("title"),
  file,
  ...(arg("bpm") ? { bpm: Number(arg("bpm")) } : {}),
  mood: need("mood").split(",").map((s) => s.trim()),
  durationS: Number(durationS.toFixed(2)),
  loudnessLufs: Number(loudness.toFixed(1)),
  sha256: await sha256File(abs),
  license: {
    source: need("license-source"),
    url: need("license-url"),
    type: need("license-type"),
    attributionRequired,
    ...(arg("attribution-text") ? { attributionText: arg("attribution-text") } : {}),
    ...(arg("proof-file") ? { proofFile: arg("proof-file") } : {}),
    checkedAt: new Date().toISOString().slice(0, 10),
  },
});

const libPath = path.join(dir, "library.json");
const lib = LibrarySchema.parse(JSON.parse(await readFile(libPath, "utf8").catch(() => '{"version":1,"tracks":[]}')));
const next = { ...lib, tracks: [...lib.tracks.filter((t) => t.id !== track.id), track].sort((a, b) => a.id.localeCompare(b.id)) };
await writeFile(libPath, JSON.stringify(LibrarySchema.parse(next), null, 2) + "\n");
console.log(`terdaftar: ${track.id} — ${track.title} (${track.durationS}s, ${track.loudnessLufs} LUFS, mood ${track.mood.join("/")})`);
if (durationS < 90) console.warn("peringatan: trek < 90 detik; video panjang akan memakai loop (terdengar sambungannya)");
if (attributionRequired && !track.license.attributionText) console.warn("atribusi wajib tetapi teks kosong");
