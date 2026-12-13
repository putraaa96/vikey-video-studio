import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { prisma } from "../db.js";
import { buildTimeline } from "../../video/timeline/index.js";
import { parsePresetSnapshot } from "../studio/presets.js";
import { commitStoryboardVersion } from "../storyboard/commit.js";
import { StyleBibleSchema, VoiceAssetSchema } from "../storyboard/schema.js";
import { createFontkitMetrics, loadStoryboardFonts } from "../storyboard/font-metrics.js";
import { loadScreenLibrary } from "../assets/screens.js";
import { MotionPreset } from "../storyboard/schema.js";

/**
 * Edit cepat storyboard dari UI: ganti teks atau preset gerak masuk elemen,
 * lalu resolver + lint ulang sebagai VERSI BARU (riwayat utuh). Tidak ada
 * koordinat/ID baru yang bisa disuntik: hanya jalur teks yang diizinkan dan
 * preset dari enum katalog.
 */
export const EditOpSchema = z.union([
  z.object({ elementId: z.string().regex(/^[a-z][a-z0-9-]{0,47}$/), path: z.string().max(40), value: z.string().min(1).max(120) }).strict(),
  z.object({ elementId: z.string().regex(/^[a-z][a-z0-9-]{0,47}$/), enterPreset: MotionPreset }).strict(),
]);
export const EditsSchema = z.array(EditOpSchema).min(1).max(40);
export type EditOp = z.infer<typeof EditOpSchema>;

/** Jalur teks yang boleh diubah (tanpa id/token/koordinat). */
const PATHS = [/^(text|title|subtext|label|duration|time)$/, /^(mono|accent)\.\d+$/, /^items\.\d+\.(text|label)$/, /^callouts\.\d+\.text$/];
export const isEditablePath = (p: string) => PATHS.some((re) => re.test(p));

function setPath(target: Record<string, unknown>, p: string, value: string): void {
  const parts = p.split(".");
  let cur: unknown = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = /^\d+$/.test(parts[i]) ? Number(parts[i]) : parts[i];
    cur = (cur as Record<string | number, unknown>)?.[key];
    if (cur === undefined || cur === null) throw new Error(`jalur "${p}" tidak ada pada elemen`);
  }
  const last = /^\d+$/.test(parts[parts.length - 1]) ? Number(parts[parts.length - 1]) : parts[parts.length - 1];
  const holder = cur as Record<string | number, unknown>;
  if (!(last in holder) && !(typeof last === "string" && ["subtext", "duration", "time"].includes(last))) throw new Error(`jalur "${p}" tidak ada pada elemen`);
  holder[last] = value;
}

/** Terapkan edit ke salinan intent. Melempar bila elemen/jalur tidak ada atau jalur tidak diizinkan. */
export function applyEdits(intent: unknown, edits: EditOp[]): unknown {
  const next = structuredClone(intent) as { elements?: Array<Record<string, unknown>> };
  for (const e of edits) {
    const el = next.elements?.find((x) => x.id === e.elementId);
    if (!el) throw new Error(`elemen "${e.elementId}" tidak ada`);
    if ("enterPreset" in e) {
      (el.enter as Record<string, unknown>).preset = e.enterPreset;
      continue;
    }
    if (!isEditablePath(e.path)) throw new Error(`jalur "${e.path}" tidak boleh diubah`);
    setPath(el, e.path, e.value);
  }
  return next;
}

export async function editSceneStoryboard(input: { videoJobId: string; sceneIndex: number; edits: EditOp[]; requestId: string }): Promise<{ storyboardVersion: number; gateStatus: string; issues: string[] }> {
  const { videoJobId, sceneIndex, requestId } = input;
  const scene = await prisma.scene.findFirst({ where: { videoJobId, sceneIndex } });
  if (!scene) throw new Error(`scene ${sceneIndex} tidak ditemukan`);
  if (scene.approvalStatus === "LOCKED") throw new Error("scene LOCKED; buka kunci dulu");
  const latest = await prisma.storyboardVersion.findFirst({ where: { sceneId: scene.id }, orderBy: { version: "desc" } });
  if (!latest) throw new Error("scene belum punya versi storyboard");
  if ((latest.intentJson as { version?: unknown } | null)?.version !== "2.0") throw new Error("storyboard lama (koordinat v1) tidak dapat diedit; regenerate beat");

  const candidate = applyEdits(latest.intentJson, input.edits);
  const bible = StyleBibleSchema.parse(JSON.parse(await readFile(path.resolve("core/storyboard/style-bible.example.json"), "utf8")));
  await loadStoryboardFonts(bible);
  const metrics = createFontkitMetrics(bible);
  const job = await prisma.videoJob.findUnique({ where: { id: videoJobId }, select: { stylePresetJson: true } });
  const timeline = await buildTimeline(videoJobId, parsePresetSnapshot(job?.stylePresetJson));
  const ts = timeline.scenes.find((s) => s.sceneIndex === sceneIndex);
  if (!ts?.wordTimings.length) throw new Error("word timing scene tidak tersedia");
  const voiceAssetId = `vo${sceneIndex}`;
  const voice = VoiceAssetSchema.parse({ voiceAssetId, tokens: ts.wordTimings.map((w, index) => ({ tokenId: `${voiceAssetId}:t${index}`, index, text: w.word, startMs: w.startMs, endMs: w.endMs })) });
  const lib = await loadScreenLibrary().catch(() => ({ version: 1 as const, assets: [] }));
  const assets = Object.fromEntries(lib.assets.map((a) => [a.id, { width: a.width, height: a.height, regions: a.regions }]));

  const committed = await prisma.$transaction((tx) =>
    commitStoryboardVersion({
      db: tx, videoJobId, sceneId: scene.id, version: latest.version + 1, value: candidate,
      context: { bible, voice, metrics, alignmentSource: (ts.alignmentSource as "whisper" | "heuristic") ?? "heuristic", assets },
      // Fase 3: edit manual mempertahankan hash teks beat (visual yang diedit
      // tetap terikat pada VO yang sama); pattern null = bebas gate semantik.
      freshness: { scriptBeatHash: scene.scriptBeatHash, pattern: null, prev: null },
    }),
  );
  const pass = committed.result.status === "PASS";
  await prisma.scene.update({ where: { id: scene.id }, data: { approvalStatus: pass ? "DRAFT" : "NEEDS_REVISION", approvedAt: null } });
  await prisma.storyboardEvent.upsert({
    where: { videoJobId_requestId: { videoJobId, requestId } },
    update: { result: committed.result.status, reason: pass ? null : committed.result.reason ?? "gate gagal", storyboardVersionId: committed.version.id, newStoryboardHash: committed.result.storyboardHash, oldStoryboardHash: latest.storyboardHash },
    create: { videoJobId, sceneId: scene.id, requestId, action: "EDIT_STORYBOARD_UI", result: committed.result.status, reason: pass ? null : committed.result.reason ?? "gate gagal", storyboardVersionId: committed.version.id, baseVersion: latest.version, oldStoryboardHash: latest.storyboardHash, newStoryboardHash: committed.result.storyboardHash, fieldChanges: { edits: input.edits } as never },
  });
  return { storyboardVersion: committed.version.version, gateStatus: committed.result.status, issues: committed.result.issues.filter((i) => i.level === "error").map((i) => `${i.path}: ${i.message}`).slice(0, 6) };
}
