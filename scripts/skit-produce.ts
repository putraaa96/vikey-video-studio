/**
 * Uji tahap job SKIT setelah naskah — sutradara → suara → render — TANPA
 * DB/antrean, di lingkungan worker (Edge CLI + Chromium + ffmpeg).
 *
 *   npx tsx scripts/skit-produce.ts <naskah.json | budget> [--out final.mp4]
 *
 * naskah.json = keluaran `skit-write.ts --json`. Memakai modul yang sama
 * dengan core/skit/workflow.ts (synthSkitVoice, renderSkit), jadi lulus di
 * sini = tahap suara & render job SKIT bekerja di container.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { BUDGET_SCRIPT } from "../agents/skit/index.js";
import { SkitScriptSchema, type SkitScript } from "../agents/skit/schema.js";
import { synthSkitVoice } from "../core/skit/voice.js";
import { renderSkit } from "../core/skit/render.js";
import { directScript } from "./skit-direct.js";
import { cliArg } from "./skit-llm.js";

async function main() {
  const src = process.argv[2];
  if (!src) throw new Error("pakai: skit-produce.ts <naskah.json | budget> [--out final.mp4]");
  const script: SkitScript = src === "budget" ? BUDGET_SCRIPT : SkitScriptSchema.parse(JSON.parse(readFileSync(src, "utf8")));
  const jobId = `cli-${Date.now()}`;
  const out = path.resolve(cliArg("out") ?? path.join("storage", "skit-cli", `${jobId}.mp4`));

  const t0 = Date.now();
  const { beats, fallback } = await directScript(script);
  const t1 = Date.now();
  const voiceDir = path.resolve("storage", "skit", jobId, "voice");
  const srcPrefix = `skit-jobs/${jobId}`;
  const voice = await synthSkitVoice(beats, { dir: voiceDir, srcPrefix, onLine: (m) => console.error(m) });
  const t2 = Date.now();
  const r = await renderSkit({ jobId, beats, voice, voiceDir, srcPrefix, outputPath: out });
  const t3 = Date.now();

  console.log(
    JSON.stringify({
      out,
      planned: Number(r.durationSeconds.toFixed(2)),
      director: fallback ? "fallback" : "ok",
      seconds: { direct: (t1 - t0) / 1000, voice: (t2 - t1) / 1000, render: (t3 - t2) / 1000 },
    }),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
