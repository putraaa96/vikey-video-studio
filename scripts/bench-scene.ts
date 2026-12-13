/**
 * T6 Scene Composer — biaya render pola `scene` vs pola lama (0 token LLM).
 *   npx tsx scripts/bench-scene.ts [--passes=2]
 * Pola lama: 9 beat golden (core/storyboard/golden-patterns). Pola scene: 5 kasus revisi +
 * 7 adegan galeri (scripts/fixtures). Semua MP4 full-res lewat renderCompositionToMp4
 * (jalur produksi, bundle bersama). Metrik = ms per frame (adil untuk durasi berbeda);
 * satu render pemanasan dibuang; putaran diselang-seling lama/scene agar suhu CPU seimbang.
 * Keluaran: storage/verification/bench-scene/{hasil.json,hasil.md}
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { StyleBibleSchema, VoiceAssetSchema } from "../core/storyboard/schema.js";
import { createFontkitMetrics, loadStoryboardFonts } from "../core/storyboard/font-metrics.js";
import { renderCompositionToMp4 } from "../video/renderer/remotion-api.js";
import { env } from "../core/env.js";
import { SCENE_CASES } from "./fixtures/scene-cases.js";
import { SCENE_GALLERY } from "./fixtures/scene-gallery.js";
import { SCENE_FPS, SCENE_LEAD_MS, buildSceneCase } from "./fixtures/build-scene-case.js";

const OUT = path.resolve("storage/verification/bench-scene");
const passes = Number(process.argv.find((a) => a.startsWith("--passes="))?.slice(9) ?? 2);
const json = async (p: string) => JSON.parse(await readFile(p, "utf8"));

type Item = { group: "lama" | "scene"; name: string; pattern: string; props: { durationInFrames: number } & Record<string, unknown> };

async function main() {
  await mkdir(OUT, { recursive: true });
  const bible = StyleBibleSchema.parse(await json("core/storyboard/style-bible.example.json"));
  await loadStoryboardFonts(bible);
  const metrics = createFontkitMetrics(bible);

  // Pola lama: storyboard golden sudah ter-resolve; timing kata dibuat relatif ke awal beat.
  const voice = VoiceAssetSchema.parse(await json("core/storyboard/voice-tokens.example.json"));
  const { beats } = (await json("core/storyboard/golden-patterns/choices.json")) as { beats: Array<{ range: [number, number]; pattern: string }> };
  const items: Item[] = [];
  for (const [i, b] of beats.entries()) {
    const n = String(i + 1).padStart(2, "0");
    const storyboard = await json(`core/storyboard/golden-patterns/beat-${n}.json`);
    const toks = voice.tokens.filter((t) => t.index >= b.range[0] && t.index <= b.range[1]);
    const t0 = toks[0].startMs;
    const wordTimings = toks.map((t) => ({ word: t.text, startMs: t.startMs - t0 + SCENE_LEAD_MS, endMs: t.endMs - t0 + SCENE_LEAD_MS }));
    const durationInFrames = Math.ceil(((toks[toks.length - 1].endMs - t0 + SCENE_LEAD_MS + 1600) / 1000) * SCENE_FPS);
    items.push({ group: "lama", name: `golden-${n}`, pattern: b.pattern, props: { storyboard, wordTimings, brandAccent: null, durationInFrames } });
  }
  for (const c of [...SCENE_CASES, ...SCENE_GALLERY]) {
    const { props } = buildSceneCase(c, bible, metrics);
    const formation = (c.choice as { slots?: { formation?: string } }).slots?.formation ?? "?";
    items.push({ group: "scene", name: c.name, pattern: `scene/${formation}`, props });
  }

  const render = async (it: Item) => {
    const file = path.join(OUT, `${it.name}.mp4`);
    const t = performance.now();
    await renderCompositionToMp4({ compositionId: "StoryboardScene", inputProps: it.props, outputLocation: file });
    const ms = performance.now() - t;
    await rm(file, { force: true });
    return ms;
  };

  console.log(`mesin: ${os.cpus()[0]?.model} · ${os.cpus().length} thread · RAM ${Math.round(os.totalmem() / 2 ** 30)} GB · concurrency ${env.remotionConcurrency ?? "bawaan"}`);
  console.log(`pemanasan (bundle + browser)...`);
  const warm = await render(items[0]);
  console.log(`  pemanasan ${Math.round(warm)} ms (dibuang)`);

  const runs: Record<string, number[]> = {};
  const lama = items.filter((x) => x.group === "lama");
  const scene = items.filter((x) => x.group === "scene");
  for (let p = 1; p <= passes; p++) {
    // Selang-seling lama/scene supaya drift suhu/beban tidak menguntungkan satu kelompok.
    const order: Item[] = [];
    for (let i = 0; i < Math.max(lama.length, scene.length); i++) {
      const pair = [lama[i], scene[i]].filter(Boolean) as Item[];
      order.push(...(p % 2 ? pair : pair.reverse()));
    }
    for (const it of order) {
      const ms = await render(it);
      (runs[it.name] ??= []).push(ms);
      console.log(`  putaran ${p} ${it.group.padEnd(5)} ${it.name.padEnd(24)} ${it.props.durationInFrames} fr  ${Math.round(ms)} ms  ${(ms / it.props.durationInFrames).toFixed(1)} ms/fr`);
    }
  }

  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const rows = items.map((it) => {
    const ms = median(runs[it.name]);
    return { ...it, props: undefined, frames: it.props.durationInFrames, ms: Math.round(ms), msPerFrame: ms / it.props.durationInFrames, realtimeX: ms / ((it.props.durationInFrames / SCENE_FPS) * 1000) };
  });
  const groupStat = (g: "lama" | "scene") => {
    const rs = rows.filter((r) => r.group === g);
    const frames = rs.reduce((a, r) => a + r.frames, 0);
    const ms = rs.reduce((a, r) => a + r.ms, 0);
    return { beats: rs.length, frames, ms, msPerFrame: ms / frames, realtimeX: ms / ((frames / SCENE_FPS) * 1000) };
  };
  const g = { lama: groupStat("lama"), scene: groupStat("scene") };
  const delta = (g.scene.msPerFrame / g.lama.msPerFrame - 1) * 100;

  const L = [
    "# T6 — waktu render pola `scene` vs pola lama",
    "",
    `Mesin: ${os.cpus()[0]?.model}, ${os.cpus().length} thread, RAM ${Math.round(os.totalmem() / 2 ** 30)} GB · concurrency ${env.remotionConcurrency ?? "bawaan"} · ${passes} putaran (median) · 1080×1920@30 h264.`,
    "",
    "| Kelompok | Beat | Frame | ms/frame | × durasi video |",
    "|---|---|---|---|---|",
    `| Pola lama (golden) | ${g.lama.beats} | ${g.lama.frames} | ${g.lama.msPerFrame.toFixed(1)} | ${g.lama.realtimeX.toFixed(2)}× |`,
    `| Pola scene | ${g.scene.beats} | ${g.scene.frames} | ${g.scene.msPerFrame.toFixed(1)} | ${g.scene.realtimeX.toFixed(2)}× |`,
    "",
    `Selisih ms/frame scene vs lama: **${delta >= 0 ? "+" : ""}${delta.toFixed(1)}%**.`,
    "",
    "| Beat | Pola | Frame | ms (median) | ms/frame |",
    "|---|---|---|---|---|",
    ...rows.map((r) => `| ${r.name} | ${r.pattern} | ${r.frames} | ${r.ms} | ${r.msPerFrame.toFixed(1)} |`),
  ];
  await writeFile(path.join(OUT, "hasil.md"), L.join("\n") + "\n");
  await writeFile(path.join(OUT, "hasil.json"), JSON.stringify({ machine: { cpu: os.cpus()[0]?.model, threads: os.cpus().length }, passes, groups: g, deltaPct: delta, rows, runs }, null, 2));
  console.log("\n" + L.slice(0, 10).join("\n"));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
