import { mkdir, copyFile, writeFile, access, rm } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { renderTimelineWithFfmpeg } from "../video/renderer/index.js";
import { computeWordTimings } from "../video/timeline/word-timings.js";
import type { Timeline, TimelineScene } from "../video/timeline/index.js";

const execFileAsync = promisify(execFile);

/**
 * OFFLINE fixture (no DB, no API, no live job):
 *  - clips = the 5 stock clips already downloaded for job 8457eecb
 *    (copied from the docker volume into storage/fixture/).
 *  - narration = local sine WAVs (no TTS on host; Piper only exists in the
 *    agent-worker image). Duration pipeline + karaoke + mux are exercised.
 *  - covers ALL FOUR sceneTypes: broll (2 shots), stat, list, textcard.
 * Output: storage/renders/fixture-v2/final.mp4 + contact-sheet.png (1 frame / 2s).
 */

const JOB = "fixture-v2";
const FIXTURE_DIR = path.resolve(process.cwd(), "storage", "fixture");
const OUT_DIR = path.resolve(process.cwd(), "storage", "renders", JOB);
const CONTAINER_RENDER_DIR = "/app/storage/renders/8457eecb-d040-4901-a03c-13165ee9a16e";

async function exists(p: string): Promise<boolean> {
  return access(p).then(() => true).catch(() => false);
}

async function ensureFixtureClips(): Promise<string[]> {
  await mkdir(FIXTURE_DIR, { recursive: true });
  const clips: string[] = [];
  for (let i = 0; i < 5; i++) {
    const dest = path.join(FIXTURE_DIR, `clip-${i}.mp4`);
    if (!(await exists(dest))) {
      await execFileAsync("docker", [
        "cp", `vikey-video-studio-v1-full-render-worker-1:${CONTAINER_RENDER_DIR}/asset-${i}.mp4`, dest,
      ]);
    }
    clips.push(dest);
  }
  return clips;
}

async function makeSineWav(file: string, seconds: number): Promise<void> {
  await execFileAsync("ffmpeg", [
    "-y", "-hide_banner", "-loglevel", "error",
    "-f", "lavfi", "-i", `sine=frequency=220:duration=${seconds}`,
    "-af", "volume=0.5", "-ar", "44100", "-ac", "2", file,
  ]);
}

async function main() {
  console.log("=== Render Fixture Offline v2 (4 sceneType, klip lokal, tanpa API) ===");
  await mkdir(OUT_DIR, { recursive: true });
  const clips = await ensureFixtureClips();

  const voiceSpecs = [
    { text: "CTR iklan tembus 5%, tapi penjualan nol besar? Stop bakar budget.", durS: 5.4 },
    { text: "Klik penasaran bukan berarti niat beli, lalu funnel harus dicek pelan-pelan sampai ketemu titik bocornya.", durS: 9.2 },
    { text: "Lima persen klik tidak berarti lima persen pembeli.", durS: 3.9 },
    { text: "Cek tiga hal ini sebelum ganti strategi iklan.", durS: 4.0 },
  ];
  const voicePaths: string[] = [];
  for (const [i, v] of voiceSpecs.entries()) {
    const wav = path.join(FIXTURE_DIR, `voice-${i}.wav`);
    await rm(wav, { force: true }); // regen: durasi fixture berubah antar versi
    await makeSineWav(wav, v.durS);
    voicePaths.push(wav);
  }

  const mk = (
    sceneIndex: number,
    s: Partial<TimelineScene> & { durS: number },
  ): TimelineScene => {
    let cursor = 0;
    for (let i = 0; i < sceneIndex; i++) cursor += 0; // filled below
    return {
      sceneIndex,
      sceneType: "broll",
      startSecond: 0,
      endSecond: s.durS,
      voiceOver: "",
      voiceOverPath: "",
      textOverlay: "",
      wordTimings: [],
      shots: [],
      ...s,
    } as TimelineScene;
  };

  // Sequential bounds: 5.4 + 9.2 + 3.9 + 4.0 = 22.5s
  const bounds: Array<[number, number]> = [
    [0, 5.4],
    [5.4, 14.6],
    [14.6, 18.5],
    [18.5, 22.5],
  ];

  const scenes: TimelineScene[] = [
    {
      sceneIndex: 0,
      sceneType: "broll",
      startSecond: bounds[0][0],
      endSecond: bounds[0][1],
      voiceOver: voiceSpecs[0].text,
      voiceOverPath: voicePaths[0],
      textOverlay: "STOP BAKAR BUDGET",
      wordTimings: computeWordTimings(voiceSpecs[0].text, (bounds[0][1] - bounds[0][0]) * 1000),
      shots: [
        { shotIndex: 0, startSecond: bounds[0][0], endSecond: 2.7, visualDirection: "orang frustrasi", assetUrl: "", assetLocalPath: clips[0], assetType: "video", queryUsed: "person frustrated looking at laptop", matchLevel: "cocok", searchTier: "full" },
        { shotIndex: 1, startSecond: 2.7, endSecond: bounds[0][1], visualDirection: "tangan menutup laptop", assetUrl: "", assetLocalPath: clips[1], assetType: "video", queryUsed: "hand closing laptop keyboard", matchLevel: "cocok", searchTier: "full" },
      ],
    },
    {
      // textcard > 4s: kartu di atas klip blur (4s) lalu tail broll —
      // tidak ada layar diam lebih dari 4 detik.
      sceneIndex: 1,
      sceneType: "textcard",
      startSecond: bounds[1][0],
      endSecond: bounds[1][1],
      voiceOver: voiceSpecs[1].text,
      voiceOverPath: voicePaths[1],
      textOverlay: "",
      wordTimings: computeWordTimings(voiceSpecs[1].text, (bounds[1][1] - bounds[1][0]) * 1000),
      card: { text: "Klik Beli Butuh Kepercayaan" },
      shots: [
        { shotIndex: 0, startSecond: bounds[1][0], endSecond: 9.4, visualDirection: "kartu di atas klip blur", assetUrl: "", assetLocalPath: clips[2], assetType: "video", queryUsed: "barista pouring morning coffee", matchLevel: "cocok", searchTier: "full", isCardBg: true },
        { shotIndex: 1, startSecond: 9.4, endSecond: bounds[1][1], visualDirection: "tail broll funnel", assetUrl: "", assetLocalPath: clips[3], assetType: "video", queryUsed: "person checking analytics on phone", matchLevel: "cocok", searchTier: "full" },
      ],
    },
    {
      sceneIndex: 2,
      sceneType: "stat",
      startSecond: bounds[2][0],
      endSecond: bounds[2][1],
      voiceOver: voiceSpecs[2].text,
      voiceOverPath: voicePaths[2],
      textOverlay: "",
      wordTimings: computeWordTimings(voiceSpecs[2].text, (bounds[2][1] - bounds[2][0]) * 1000),
      card: { big: "5%", label: "klik bukan pembeli" },
      shots: [
        { shotIndex: 0, startSecond: bounds[2][0], endSecond: bounds[2][1], visualDirection: "kartu di atas klip blur", assetUrl: "", assetLocalPath: clips[4], assetType: "video", queryUsed: "customer paying at checkout", matchLevel: "cocok", searchTier: "full", isCardBg: true },
      ],
    },
    {
      // list 4.0s: SATU-SATUNYA kartu bergradien polos di video ini.
      sceneIndex: 3,
      sceneType: "list",
      startSecond: bounds[3][0],
      endSecond: bounds[3][1],
      voiceOver: voiceSpecs[3].text,
      voiceOverPath: voicePaths[3],
      textOverlay: "",
      wordTimings: computeWordTimings(voiceSpecs[3].text, (bounds[3][1] - bounds[3][0]) * 1000),
      card: { items: ["Headline konsisten", "Loading cepat", "Garansi jelas"] },
      shots: [
        { shotIndex: 0, startSecond: bounds[3][0], endSecond: bounds[3][1], visualDirection: "kartu gradien", assetUrl: "", assetType: "video", queryUsed: "", isCardBg: true },
      ],
    },
  ];
  void mk;

  const timeline: Timeline = {
    videoJobId: JOB,
    fps: 30,
    width: 1080,
    height: 1920,
    totalDurationSeconds: 22.5,
    clips: [],
    scenes,
  };

  const result = await renderTimelineWithFfmpeg(timeline, path.join(OUT_DIR, "final.mp4"));
  console.log(`render: ${result.outputPath} (${result.renderSeconds}s wall)`);
  console.log(`scenes: ${result.scenes?.length}, method: ${result.method}`);

  // ---- Contact sheet: 1 frame tiap ~2 detik, grid 5 kolom ------------------
  const probe = await execFileAsync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path.join(OUT_DIR, "final.mp4")]);
  const dur = parseFloat(probe.stdout.trim());
  const n = Math.max(1, Math.ceil(dur / 2));
  const cols = 5;
  const rows = Math.ceil(n / cols);
  await execFileAsync("ffmpeg", [
    "-y", "-hide_banner", "-loglevel", "error",
    "-i", path.join(OUT_DIR, "final.mp4"),
    "-vf", `fps=1/2,scale=216:384,tile=${cols}x${rows}`,
    "-frames:v", "1",
    path.join(OUT_DIR, "contact-sheet.png"),
  ]);
  console.log(`contact sheet: ${path.join(OUT_DIR, "contact-sheet.png")} (${n} frame @ ~2s, ${cols}x${rows})`);

  // Simpan timeline untuk inspeksi.
  await writeFile(path.join(OUT_DIR, "timeline.json"), JSON.stringify(timeline, null, 2));
  console.log("SELESAI.");
}

main().catch((err) => {
  console.error("Fixture render GAGAL:", err);
  process.exit(1);
});
