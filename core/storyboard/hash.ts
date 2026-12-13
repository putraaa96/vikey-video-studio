import { createHash } from "node:crypto";

/** Field yang berubah tanpa mengubah isi visual — tidak ikut hash. */
const VOLATILE = new Set(["updatedAt", "createdAt", "approvedAt", "approvedBy"]);

/** JSON kanonik: key diurutkan, field volatil & undefined dibuang. */
export function canonicalize(v: unknown): string {
  if (Array.isArray(v)) return "[" + v.map(canonicalize).join(",") + "]";
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return (
      "{" +
      Object.keys(o)
        .filter((k) => !VOLATILE.has(k) && o[k] !== undefined)
        .sort()
        .map((k) => JSON.stringify(k) + ":" + canonicalize(o[k]))
        .join(",") +
      "}"
    );
  }
  return JSON.stringify(v);
}

/** Hash dihitung dari hasil parse Zod (default sudah terisi), supaya default tidak mengubah hash. */
export const hashStoryboard = (parsed: unknown) =>
  createHash("sha256").update(canonicalize(parsed)).digest("hex");

/** Hash snapshot render: visual data + voice/assets/fonts + render settings. */
export function hashRenderSnapshot(input: {
  storyboard: unknown;
  voiceAssetHash: string;
  assetManifestHash: string;
  fontManifestHash: string;
  fps: number;
  rendererVersion: string;
}): string {
  return createHash("sha256").update(canonicalize(input)).digest("hex");
}
