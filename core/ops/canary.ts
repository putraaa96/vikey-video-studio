import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { env } from "../env.js";
import { childLogger } from "../logger/index.js";
import { compareSignatures, signatureOf, type StillSignature } from "../storyboard/still-compare.js";
import { renderCompositionStill } from "../../video/renderer/remotion-api.js";
import { raiseAlert } from "./alerts.js";
import { incMetric } from "./metrics.js";
import { withRedis } from "./redis.js";

const log = childLogger("canary");

/**
 * Fase 8 — render canary.
 * Merender beat golden tetap lewat jalur produksi (bundle bersama + komposisi
 * StoryboardStill) dan membandingkan dengan baseline yang direkam DI
 * LINGKUNGAN INI (Chromium/font container berbeda dari mesin dev, jadi
 * baseline repo tidak dipakai lintas mesin). Run pertama merekam baseline;
 * run berikutnya mendeteksi drift setelah deploy/update (font, Chromium,
 * komposisi, komponen). Gagal → alert CANARY_FAILED.
 */
const BEATS = ["01", "05", "09"] as const;
const REDIS_KEY = "vikey:ops:canary:last";

export interface CanaryResult {
  at: string;
  ok: boolean;
  rebaselined: boolean;
  durationMs: number;
  beats: Array<{ beat: string; status: "baseline" | "same" | "similar" | "DRIFT" | "ERROR"; mean?: number; worstCell?: number; error?: string }>;
  error?: string;
}

const baselinePath = () => path.resolve(env.storageRoot, "ops", "canary-baseline.json");

export async function lastCanary(): Promise<CanaryResult | null> {
  const raw = await withRedis((r) => r.get(REDIS_KEY));
  if (!raw) return null;
  try { return JSON.parse(raw) as CanaryResult; } catch { return null; }
}

export async function runCanary(opts: { rebaseline?: boolean } = {}): Promise<CanaryResult> {
  const t0 = Date.now();
  const dir = await mkdtemp(path.join(tmpdir(), "canary-"));
  const result: CanaryResult = { at: new Date().toISOString(), ok: true, rebaselined: false, durationMs: 0, beats: [] };
  try {
    let baseline: Record<string, StillSignature> | null = null;
    if (!opts.rebaseline) {
      try { baseline = JSON.parse(await readFile(baselinePath(), "utf8")); } catch { baseline = null; }
    }
    const fresh: Record<string, StillSignature> = {};
    for (const beat of BEATS) {
      try {
        const storyboard = JSON.parse(await readFile(path.resolve("core/storyboard/golden-patterns", `beat-${beat}.json`), "utf8"));
        const out = path.join(dir, `b${beat}.png`);
        await renderCompositionStill({ compositionId: "StoryboardStill", inputProps: { storyboard, theme: "light" }, output: out, frame: 15 });
        fresh[beat] = await signatureOf(await readFile(out));
        if (!baseline) { result.beats.push({ beat, status: "baseline" }); continue; }
        const ref = baseline[beat];
        if (!ref) { result.beats.push({ beat, status: "baseline" }); continue; }
        const d = compareSignatures(ref, fresh[beat]);
        result.beats.push({ beat, status: d.exact ? "same" : d.ok ? "similar" : "DRIFT", mean: Number(d.mean.toFixed(2)), worstCell: Number(d.worstCell.toFixed(1)) });
        if (!d.ok) result.ok = false;
      } catch (err) {
        result.ok = false;
        result.beats.push({ beat, status: "ERROR", error: String(err).slice(0, 200) });
      }
    }
    if (!baseline && Object.keys(fresh).length === BEATS.length && result.ok) {
      await mkdir(path.dirname(baselinePath()), { recursive: true });
      await writeFile(baselinePath(), JSON.stringify(fresh));
      result.rebaselined = true;
    }
  } catch (err) {
    result.ok = false;
    result.error = String(err).slice(0, 300);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
  result.durationMs = Date.now() - t0;

  await withRedis((r) => r.set(REDIS_KEY, JSON.stringify(result)));
  await incMetric(result.ok ? "canary_ok" : "canary_failed");
  if (!result.ok) {
    const bad = result.beats.filter((b) => b.status === "DRIFT" || b.status === "ERROR").map((b) => `${b.beat}:${b.status}`).join(", ");
    await raiseAlert({ kind: "CANARY_FAILED", severity: "critical", title: "Render canary gagal", detail: `${bad || result.error || "tidak diketahui"}; tampilan render menyimpang dari baseline lingkungan ini.`, action: "Periksa perubahan font/Chromium/komponen; bila disengaja jalankan POST /studio/canary?rebaseline=1." });
  }
  log.info({ ok: result.ok, ms: result.durationMs, beats: result.beats.map((b) => `${b.beat}:${b.status}`) }, "canary selesai");
  return result;
}
