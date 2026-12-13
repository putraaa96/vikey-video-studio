import { createHash } from "node:crypto";
import { canonicalize } from "./hash.js";
import type { VoiceAsset } from "./schema.js";

export type AlignmentSource = "whisper" | "heuristic";
export function tokenManifestPayload(voice: Pick<VoiceAsset, "voiceAssetId" | "tokens">, alignmentSource: AlignmentSource) {
  return { voiceAssetId: voice.voiceAssetId, tokens: voice.tokens.map(({ tokenId, text, startMs, endMs }) => ({ tokenId, text, startMs, endMs })), alignmentSource };
}
export function hashTokenManifest(voice: Pick<VoiceAsset, "voiceAssetId" | "tokens">, alignmentSource: AlignmentSource): string {
  return createHash("sha256").update(canonicalize(tokenManifestPayload(voice, alignmentSource))).digest("hex");
}
