/**
 * Fase 5 — scaffold scene deterministik (PRODUCTION_MINIMAL=on).
 *
 * Jalur motion-first: storyboard adalah satu-satunya pengambil keputusan
 * visual. Bila flag aktif, production agent (v3/v4) dan asset search
 * DILEWATI — baris Scene dibuat langsung dari script yang sudah disetujui:
 *   hook, narration[0..n], cta -> 5 beat berurutan.
 * VO/timing tetap dibangun buildTimeline dari audio; storyboard dibangun
 * pipeline storyboard seperti biasa. Nol panggilan LLM, nol API aset.
 *
 * Jalur lama (flag off) tidak berubah apa pun.
 */
import { prisma } from "../db.js";
import type { ScriptOutput } from "../validator/schemas.js";
import { childLogger } from "../logger/index.js";
import { Prisma } from "@prisma/client";

const log = childLogger("scaffold");

/** Estimasi durasi beat: ~2,4 kata/detik + jeda 0,5 dtk; minimal 2 dtk. */
/** Judul overlay dari hook: klausa pertama bila <=6 kata, selain itu 5 kata pertama;
 * kata sambung di ujung potongan dibuang agar tidak menggantung ("...rame pas"). */
export function overlayFromHook(hook: string): string {
  const clause = hook.split(/[,;:?!.]/)[0].trim().split(/\s+/).filter(Boolean);
  const words = clause.length <= 6 ? clause : hook.split(/\s+/).filter(Boolean).slice(0, 5);
  const dangling = new Set(["pas", "yang", "di", "ke", "dan", "atau", "buat", "untuk", "dengan", "biar", "sama", "dari", "pada", "itu", "ini"]);
  while (words.length > 2 && dangling.has(words[words.length - 1].toLowerCase())) words.pop();
  return words.join(" ");
}

export function estimateBeatSeconds(line: string): number {
  const words = (line.trim().match(/\S+/g) ?? []).length;
  return Math.max(2, Math.round((words / 2.4 + 0.5) * 10) / 10);
}

export interface ScaffoldInput {
  videoJobId: string;
  script: ScriptOutput;
  durationTarget?: string;
}

/** Skala estimasi agar total mendekati durasi sasaran (bila angka eksplisit). */
export function scaleToTargetInPlace(est: number[], durationTarget: string | undefined): number[] {
  const target = Number(durationTarget);
  if (!durationTarget || !Number.isFinite(target) || target <= 0) return est;
  const total = est.reduce((a, b) => a + b, 0);
  const k = target / total;
  return est.map((e) => Math.max(1.5, Math.round(e * k * 10) / 10));
}

/** Buat baris Scene deterministik dari script. Return jumlah beat. */
export async function createSceneScaffold(input: ScaffoldInput): Promise<number> {
  const lines = [input.script.hook, ...input.script.narration, input.script.cta].map((l) => l.trim()).filter(Boolean);
  // Idempoten: scaffold bisa berjalan ulang (resume/checkpoint) — hapus baris
  // lama agar tidak ada scene duplikat per index. Aman: jalur minimal tidak
  // punya aset berbayar yang menempel pada scene (Edge TTS gratis, dibuat ulang).
  await prisma.scene.deleteMany({ where: { videoJobId: input.videoJobId } });
  const est = scaleToTargetInPlace(lines.map(estimateBeatSeconds), input.durationTarget);
  let t = 0;
  for (let i = 0; i < lines.length; i++) {
    const startSecond = Math.round(t * 10) / 10;
    t += est[i];
    const endSecond = Math.round(t * 10) / 10;
    await prisma.scene.create({
      data: {
        videoJobId: input.videoJobId,
        sceneIndex: i,
        startSecond,
        endSecond,
        visualDirection: "storyboard (scaffold deterministik)",
        voiceOver: lines[i],
        textOverlay: i === 0 ? overlayFromHook(lines[0]) : "",
        assetQuery: "",
        assetId: null,
        sceneType: null,
        shotsJson: Prisma.JsonNull,
        status: "READY",
      },
    });
  }
  log.info({ videoJobId: input.videoJobId, beats: lines.length, totalSeconds: t }, "scene scaffold dibuat (tanpa LLM/aset)");
  return lines.length;
}
