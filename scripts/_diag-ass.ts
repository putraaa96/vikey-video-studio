import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildSceneAss } from "../video/renderer/ass.js";
import { computeWordTimings } from "../video/timeline/word-timings.js";
import type { TimelineScene } from "../video/timeline/index.js";

const execFileAsync = promisify(execFile);
const JOB = "080b62d2-236e-46d2-9913-3ba3920c5ae0"; // uji-4 (kopi)
const OUT = path.resolve(process.cwd(), "storage", "tmp", "diag-ass");

function assTimeToSeconds(t: string): number {
  const m = t.match(/(\d+):(\d+):(\d+)\.(\d+)/);
  if (!m) return NaN;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 100;
}

function parseEvents(ass: string) {
  return ass
    .split("\n")
    .filter((l) => l.startsWith("Dialogue:"))
    .map((l) => {
      const parts = l.slice("Dialogue:".length).trim().split(",");
      const style = parts[3]?.trim();
      const start = assTimeToSeconds(parts[1]?.trim() ?? "");
      const end = assTimeToSeconds(parts[2]?.trim() ?? "");
      const text = parts.slice(9).join(",");
      return { style, start, end, text: text.slice(0, 60) };
    });
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const rows = (
    await execFileAsync(
      "docker",
      ["compose", "exec", "-T", "postgres", "psql", "-U", "vikey", "-d", "vikey", "-t", "-A", "-F", "|",
        `-c`, `SELECT scene_index, scene_type, start_second, end_second, voice_over, text_overlay, COALESCE(shots_json::text,'{}') FROM scenes WHERE video_job_id='${JOB}' ORDER BY scene_index;`],
      { maxBuffer: 8 * 1024 * 1024 },
    )
  ).stdout.trim().split("\n").filter(Boolean);

  let karaoke = 0, topEvents = 0, overlaps = 0, zeroDur = 0;
  const perScene: string[] = [];
  for (const row of rows) {
    const p = row.split("|");
    const scene: TimelineScene = {
      sceneIndex: Number(p[0]),
      sceneType: (p[1] as TimelineScene["sceneType"]) ?? "broll",
      startSecond: Number(p[2]),
      endSecond: Number(p[3]),
      voiceOver: p[4],
      voiceOverPath: "",
      textOverlay: p[5] ?? "",
      wordTimings: computeWordTimings(p[4], (Number(p[3]) - Number(p[2])) * 1000),
      card: (() => { try { return (JSON.parse(p[6]) as any).card; } catch { return undefined; } })(),
      shots: [],
    };
    const ass = buildSceneAss(scene, 1080, 1920, { bg0: "#1a1a2e", bg1: "#16213e", accent: "#4cc9f0" });
    const file = path.join(OUT, `scene-${scene.sceneIndex}.ass`);
    await writeFile(file, ass);
    const events = parseEvents(ass);
    const kara = events.filter((e) => e.style === "Karaoke");
    karaoke += kara.length;
    for (let i = 0; i < kara.length; i++) {
      if (!Number.isFinite(kara[i].start) || kara[i].end - kara[i].start <= 0) zeroDur++;
      if (i > 0 && kara[i].start < kara[i - 1].end) overlaps++;
    }
    const top = events.filter((e) => e.style !== "Karaoke");
    topEvents += top.length;
    perScene.push(
      `scene ${scene.sceneIndex} (${scene.sceneType}, ${scene.startSecond}-${scene.endSecond}s): ` +
      `${kara.length} karaoke [${kara.map((e) => `${e.start.toFixed(2)}-${e.end.toFixed(2)}`).join(", ")}] | top: ` +
      top.map((e) => `${e.style}@${e.start.toFixed(2)}-${e.end.toFixed(2)} "${e.text.slice(0, 28)}"`).join(" ; "),
    );
  }

  console.log(`Total event Karaoke: ${karaoke}`);
  console.log(`H1 - overlap Karaoke x Karaoke: ${overlaps} kasus`);
  console.log(`H1b - event durasi <= 0: ${zeroDur} kasus`);
  console.log(`H2/H3 - event non-karaoke di area atas (HookTitle/kartu): ${topEvents} event`);
  console.log("--- Rincian per scene ---");
  for (const line of perScene) console.log("  " + line);
  console.log(`File .ass rekonstruksi: ${OUT}`);
}

main().catch((err) => {
  console.error("Diagnosis GAGAL:", err);
  process.exit(1);
});
