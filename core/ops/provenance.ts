import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "../db.js";
import { tokenManifest } from "../storyboard/tokens.js";
import { canonicalize } from "../storyboard/hash.js";

/**
 * Fase 8 — jejak asal-usul (provenance) satu video: versi style bible, font
 * (hash), resolver, manifest token, aset suara, manifest aset, komposisi.
 * Dipakai render-manifest.json dan VideoLockSnapshot.
 */

/** Naikkan bila kontrak props/komposisi StoryboardScene berubah. */
export const STORYBOARD_COMPOSITION_VERSION = "StoryboardScene@1";

const sha = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");

export function fontManifest() {
  const tm = tokenManifest();
  const fonts = Object.entries(tm.fonts).map(([role, f]) => ({ role, family: f.family, weight: f.weight, file: f.file, sha256: f.sha256 }));
  return { styleBible: tm.version, fonts, fontManifestHash: sha(canonicalize(fonts)) };
}

async function fileSha(p: string): Promise<string | null> {
  try { return sha(await readFile(path.resolve(p))); } catch { return null; }
}

/** Hash gabungan berkas suara per scene (urut sceneIndex); berkas hilang dicatat null. */
export async function voiceAssetManifest(scenes: Array<{ sceneIndex: number; voiceAssetPath: string | null }>) {
  const items = await Promise.all(scenes.map(async (s) => ({ sceneIndex: s.sceneIndex, sha256: s.voiceAssetPath ? await fileSha(s.voiceAssetPath) : null })));
  return { items, voiceAssetHash: sha(canonicalize(items)), complete: items.every((i) => i.sha256 !== null) };
}

/** Hash manifest aset: referensi aset (url/sumber) per scene dari shotsJson. */
export function assetManifestHash(scenes: Array<{ sceneIndex: number; shotsJson: unknown }>): string {
  const refs = scenes.map((s) => {
    const shots = ((s.shotsJson as { shots?: Array<Record<string, unknown>> } | null)?.shots ?? []).map((x) => ({
      assetUrl: x.assetUrl ?? x.url ?? null,
      sourceUrl: x.sourceUrl ?? null,
      assetId: x.assetId ?? null,
    }));
    return { sceneIndex: s.sceneIndex, shots };
  });
  return sha(canonicalize(refs));
}

export async function collectProvenance(videoJobId: string) {
  const scenes = await prisma.scene.findMany({
    where: { videoJobId },
    orderBy: { sceneIndex: "asc" },
    select: { id: true, sceneIndex: true, voiceAssetPath: true, shotsJson: true },
  });
  const versions = await Promise.all(scenes.map((s) => prisma.storyboardVersion.findFirst({ where: { sceneId: s.id }, orderBy: { version: "desc" } })));
  const fm = fontManifest();
  const voice = await voiceAssetManifest(scenes);
  return {
    compositionVersion: STORYBOARD_COMPOSITION_VERSION,
    styleBible: fm.styleBible,
    fonts: fm.fonts,
    fontManifestHash: fm.fontManifestHash,
    voiceAssetHash: voice.voiceAssetHash,
    voiceAssetsComplete: voice.complete,
    assetManifestHash: assetManifestHash(scenes),
    scenes: scenes.map((s, i) => ({
      sceneIndex: s.sceneIndex,
      storyboardVersion: versions[i]?.version ?? null,
      resolverVersion: versions[i]?.resolverVersion ?? null,
      tokenManifestHash: versions[i]?.tokenManifestHash ?? null,
      alignmentSource: versions[i]?.alignmentSource ?? null,
      storyboardHash: versions[i]?.storyboardHash ?? null,
      voiceAssetSha256: voice.items.find((v) => v.sceneIndex === s.sceneIndex)?.sha256 ?? null,
    })),
  };
}
