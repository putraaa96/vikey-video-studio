import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { mkdir, readdir, rm } from "node:fs/promises";

const execFileAsync = promisify(execFile);

const FONTFILE = "C\\:/Windows/Fonts/arial.ttf";
const TILE_W = 288;
const TILE_H = 512;

function sanitizeText(t: string): string {
  return t.replace(/[:'\\\n\r;%]/g, " ").replace(/\s+/g, " ").trim();
}

function wrap(text: string, maxLen: number, maxLines: number): string[] {
  const words = sanitizeText(text).split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > maxLen) {
      lines.push(cur.trim());
      cur = w;
      if (lines.length === maxLines) break;
    } else {
      cur = `${cur} ${w}`;
    }
  }
  if (lines.length < maxLines && cur.trim()) lines.push(cur.trim());
  return lines;
}

async function main() {
  const jobId = process.argv[2];
  if (!jobId) {
    console.error("Pemakaian: tsx scripts/make-contact-sheet.ts <videoJobId>");
    process.exit(1);
  }

  // 1. Ambil metadata scene+aset dari DB lewat container (kredensial host beda).
  const psqlOut = (
    await execFileAsync(
      "docker",
      ["compose", "exec", "-T", "postgres", "psql", "-U", "vikey", "-d", "vikey", "-t", "-A", "-F", "|",
        "-c", `SELECT s.scene_index, s.voice_over, s.asset_query, a.provider, a.source_url FROM scenes s LEFT JOIN assets a ON a.id=s.asset_id WHERE s.video_job_id='${jobId}' ORDER BY s.scene_index;`],
      { maxBuffer: 10 * 1024 * 1024 },
    )
  ).stdout.trim();

  const rows = psqlOut.split("\n").filter(Boolean).map((line) => {
    const [idx, vo, query, provider, url] = line.split("|");
    return { idx: Number(idx), vo: vo ?? "", query: query ?? "", provider: provider ?? "?", url: url ?? "" };
  });
  if (!rows.length) {
    console.error(`Tidak ada scene untuk job ${jobId}`);
    process.exit(1);
  }

  // 2. Salin scene mp4 dari container ke tmp.
  const tmp = path.resolve(process.cwd(), `storage/tmp/contact-${jobId.slice(0, 8)}`);
  await rm(tmp, { recursive: true, force: true }).catch(() => {});
  await mkdir(tmp, { recursive: true });
  await execFileAsync("docker", [
    "cp",
    `vikey-video-studio-v1-full-agent-worker-1:/app/storage/renders/${jobId}/.`,
    tmp,
  ]);

  // 3. Ekstrak frame tengah tiap scene + label.
  const tiles: string[] = [];
  for (const r of rows) {
    const sceneFile = path.join(tmp, `scene-${r.idx}.mp4`);
    const tile = path.join(tmp, `tile-${r.idx}.png`);

    // durasi scene untuk titik tengah (ffprobe host)
    const durOut = (
      await execFileAsync(
        path.resolve(process.cwd(), "node_modules/.bin/ffmpeg"),
        ["-v", "error", "-i", sceneFile, "-f", "null", "-"],
        { maxBuffer: 1024 * 1024 },
      ).catch(() => ({ stdout: "", stderr: "" }))
    );
    void durOut;
    // durasi dari nama tidak tersedia; pakai ffprobe host
    const probe = await execFileAsync(
      "ffprobe",
      ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", sceneFile],
    ).catch(() => null);
    const dur = probe ? parseFloat(probe.stdout.trim()) : 4;
    const mid = Math.max(0.1, (Number.isFinite(dur) ? dur : 4) / 2);

    const voLines = wrap(r.vo, 34, 2);
    const qLine = `Q: ${wrap(r.query, 34, 1)[0] ?? "-"}`;
    const host = (() => { try { return new URL(r.url).host; } catch { return r.provider; } })();
    const srcLine = `SRC: ${r.provider} (${host})`;

    const draw = [
      `drawtext=fontfile='${FONTFILE}':text='SCENE ${r.idx}':fontcolor=white:fontsize=20:box=1:boxcolor=black@0.7:boxborderw=8:x=8:y=8`,
      ...voLines.map((l, i) =>
        `drawtext=fontfile='${FONTFILE}':text='${l}':fontcolor=white:fontsize=15:box=1:boxcolor=black@0.65:boxborderw=6:x=8:y=${34 + i * 30}`,
      ),
      `drawtext=fontfile='${FONTFILE}':text='${sanitizeText(qLine)}':fontcolor=0xBFD8FF:fontsize=13:box=1:boxcolor=black@0.65:boxborderw=6:x=8:y=${TILE_H - 64}`,
      `drawtext=fontfile='${FONTFILE}':text='${sanitizeText(srcLine).slice(0, 42)}':fontcolor=0xBFFFD8:fontsize=13:box=1:boxcolor=black@0.65:boxborderw=6:x=8:y=${TILE_H - 30}`,
    ].join(",");

    await execFileAsync("ffmpeg", [
      "-y", "-hide_banner", "-loglevel", "error",
      "-ss", String(mid), "-i", sceneFile,
      "-frames:v", "1",
      "-vf", `scale=${TILE_W}:${TILE_H}:force_original_aspect_ratio=increase,crop=${TILE_W}:${TILE_H},${draw}`,
      tile,
    ]);
    tiles.push(tile);
  }

  // 4. Susun grid 3 kolom (baris kedua diisi hitam bila kurang).
  const outPath = path.resolve(process.cwd(), `contact-${jobId.slice(0, 8)}.jpg`);
  const pad = "-f lavfi -i color=c=0x101018:s=288x512:d=1".split(" ");
  const inputs = tiles.flatMap((t) => ["-i", t]);
  const n = tiles.length;
  const fc =
    n >= 6
      ? `[0:v][1:v][2:v]hstack=3[r1];[3:v][4:v][5:v]hstack=3[r2];[r1][r2]vstack=2`
      : `[0:v][1:v][2:v]hstack=3[r1];[${n}:v]${pad.length ? "" : ""}`; // fallback di bawah
  let filter: string;
  if (n === 5) {
    filter = `[0:v][1:v][2:v]hstack=3[r1];[3:v][4:v]hstack=2,pad=${TILE_W * 3}:${TILE_H}:(iw-ow)/2:0:color=0x101018[r2];[r1][r2]vstack=2`;
  } else if (n === 4) {
    filter = `[0:v][1:v]hstack=2[r1];[2:v][3:v]hstack=2,pad=${TILE_W * 3}:${TILE_H}:(iw-ow)/2:0:color=0x101018[r2];[r1][r2]vstack=2`;
  } else if (n === 3) {
    filter = `[0:v][1:v][2:v]hstack=3`;
  } else {
    filter = fc; // kasus umum >= 6
  }

  await execFileAsync("ffmpeg", [
    "-y", "-hide_banner", "-loglevel", "error",
    ...inputs,
    "-filter_complex", filter,
    "-frames:v", "1",
    "-q:v", "3",
    outPath,
  ]);

  console.log(`Contact sheet: ${outPath} (${n} scene)`);
  for (const r of rows) {
    console.log(`  scene ${r.idx}: ${r.vo.slice(0, 56)}... | ${r.provider} | ${r.query.slice(0, 44)}`);
  }

  await rm(tmp, { recursive: true, force: true }).catch(() => {});
}

main().catch((err) => {
  console.error("Contact sheet GAGAL:", err);
  process.exit(1);
});
