import { StoryboardSchema, type Storyboard, type StyleBible, type VoiceAsset } from "./schema.js";
import { lint, detectStoryboardCycles } from "./lint.js";
import { resolveStoryboard, type ResolveContext, type TextMetrics } from "./resolver.js";
import { hashStoryboard } from "./hash.js";
import { hashTokenManifest, type AlignmentSource } from "./token-manifest.js";
import { isSemanticallyStale, type FreshnessRef } from "./freshness.js";
import { Prisma, type PrismaClient } from "@prisma/client";

export const RESOLVER_VERSION = "storyboard-v2-fontkit@1";
export type CommitStatus = "PASS" | "NEEDS_REVISION" | "FAILED";
export type CommitResult = {
  status: CommitStatus;
  reason?: string;
  intent: unknown;
  storyboard: unknown;
  storyboardHash: string;
  intentHash: string;
  tokenManifestHash: string;
  resolverVersion: string;
  fixes: unknown[];
  trace: unknown[];
  issues: ReturnType<typeof lint>;
};

function isLegacyCoordinates(value: unknown): boolean {
  const v = value as { version?: unknown; elements?: Array<Record<string, unknown>> };
  return v?.version === "1.0" || Boolean(v?.elements?.some((el) => el.position && el.size && !el.layout));
}

export type StoryboardCommitContext = {
  /** metadata aset layar (untuk elemen screen) */
  assets?: ResolveContext["assets"];
  bible: StyleBible;
  voice: VoiceAsset;
  metrics: TextMetrics;
  alignmentSource: AlignmentSource;
};

/**
 * Fase 3: kesegaran komit — hash teks beat yang menghasilkan versi ini,
 * pola scene yang dipilih, dan (opsional) referensi versi sebelumnya.
 * prev diisi pipeline; bila teks beat berubah tetapi concept+pattern identik,
 * komit diturunkan menjadi NEEDS_REVISION/SEMANTIC_STALE.
 */
export type StoryboardFreshnessInput = {
  /** null = sengaja dilepas (jalur legacy/migrasi); string = hash teks beat. */
  scriptBeatHash: string | null;
  pattern: string | null;
  prev?: FreshnessRef | null;
};

export function commitStoryboard(input: {
  assets?: ResolveContext["assets"];
  value: unknown;
  bible: StyleBible;
  voice: VoiceAsset;
  metrics: TextMetrics;
  alignmentSource: AlignmentSource;
  resolverVersion?: string;
  freshness?: StoryboardFreshnessInput;
}): CommitResult {
  if (isLegacyCoordinates(input.value)) {
    const empty = hashStoryboard(input.value);
    return { status: "NEEDS_REVISION", reason: "LEGACY_COORDINATES", intent: input.value, storyboard: input.value, storyboardHash: empty, intentHash: empty, tokenManifestHash: hashTokenManifest(input.voice, input.alignmentSource), resolverVersion: "legacy-coordinates@0", fixes: [], trace: [], issues: [{ level: "error", path: "storyboard", message: "legacy position/size storyboard tidak boleh PASS" }] };
  }
  let parsed: Storyboard;
  try { parsed = StoryboardSchema.parse(input.value); } catch (error) {
    const issue = { level: "error" as const, path: "schema", message: error instanceof Error ? error.message : String(error) };
    return { status: "NEEDS_REVISION", reason: "INTENT_INVALID", intent: input.value, storyboard: input.value, storyboardHash: hashStoryboard(input.value), intentHash: hashStoryboard(input.value), tokenManifestHash: hashTokenManifest(input.voice, input.alignmentSource), resolverVersion: input.resolverVersion ?? RESOLVER_VERSION, fixes: [], trace: [], issues: [issue] };
  }
  const pre = lint(parsed, input.bible, input.voice, { requireResolved: false });
  const cycles = detectStoryboardCycles(parsed);
  const preAll = [...pre, ...cycles];
  if (preAll.some((x) => x.level === "error")) return { status: "NEEDS_REVISION", reason: "LINT_FAILED", intent: parsed, storyboard: parsed, storyboardHash: hashStoryboard(parsed), intentHash: hashStoryboard(parsed), tokenManifestHash: hashTokenManifest(input.voice, input.alignmentSource), resolverVersion: input.resolverVersion ?? RESOLVER_VERSION, fixes: [], trace: [], issues: preAll };
  let resolved;
  try { resolved = resolveStoryboard(parsed, input.bible, input.metrics, { voice: input.voice, alignmentSource: input.alignmentSource, assets: input.assets }); } catch (error) {
    return { status: "FAILED", reason: "METRICS_OR_RESOLVER_ERROR", intent: parsed, storyboard: parsed, storyboardHash: hashStoryboard(parsed), intentHash: hashStoryboard(parsed), tokenManifestHash: hashTokenManifest(input.voice, input.alignmentSource), resolverVersion: input.resolverVersion ?? RESOLVER_VERSION, fixes: [], trace: [], issues: [{ level: "error", path: "resolver", message: error instanceof Error ? error.message : String(error) }] };
  }
  if (!resolved.ok) return { status: "NEEDS_REVISION", reason: "RESOLVER_FAILED", intent: parsed, storyboard: resolved, storyboardHash: hashStoryboard(resolved), intentHash: hashStoryboard(parsed), tokenManifestHash: hashTokenManifest(input.voice, input.alignmentSource), resolverVersion: input.resolverVersion ?? RESOLVER_VERSION, fixes: resolved.fixes, trace: resolved.trace, issues: [...preAll, ...resolved.errors.map((e) => ({ level: "error" as const, path: e.elementId ?? "resolver", message: e.code }))] };
  const post = lint(resolved.storyboard, input.bible, input.voice, { requireResolved: true });
  const all = [...preAll, ...post];
  let status: CommitStatus = all.some((x) => x.level === "error") ? "NEEDS_REVISION" : "PASS";
  let reason: string | undefined = status === "PASS" ? undefined : "LINT_FAILED";
  // Fase 3: gate kesegaran semantik — teks beat berubah tapi visual identik.
  if (status === "PASS" && input.freshness && isSemanticallyStale(input.freshness.prev ?? null, { scriptBeatHash: input.freshness.scriptBeatHash, pattern: input.freshness.pattern, concept: parsed.concept ? { noun: parsed.concept.noun, verb: parsed.concept.verb ?? null } : null })) {
    status = "NEEDS_REVISION";
    reason = "SEMANTIC_STALE";
    all.push({ level: "error", path: "freshness", message: "teks beat berubah tetapi concept.noun/verb dan pola visual identik — buat ulang composition dengan objek/aksi baru" });
  }
  return { status, reason, intent: parsed, storyboard: resolved.storyboard, storyboardHash: hashStoryboard(resolved.storyboard), intentHash: hashStoryboard(parsed), tokenManifestHash: hashTokenManifest(input.voice, input.alignmentSource), resolverVersion: input.resolverVersion ?? RESOLVER_VERSION, fixes: resolved.fixes, trace: resolved.trace, issues: all };
}

type Db = Prisma.TransactionClient | PrismaClient;
export async function commitStoryboardVersion(input: {
  db: Db;
  videoJobId: string;
  sceneId: string;
  version: number;
  value: unknown;
  context?: StoryboardCommitContext;
  legacyReason?: "LEGACY_COORDINATES" | "MIGRATION_REQUIRED";
  freshness?: StoryboardFreshnessInput;
}): Promise<{ version: Awaited<ReturnType<Db["storyboardVersion"]["create"]>>; result: CommitResult }> {
  let result: CommitResult;
  if (isLegacyCoordinates(input.value)) {
    const hash = hashStoryboard(input.value);
    result = { status: "NEEDS_REVISION", reason: input.legacyReason ?? "LEGACY_COORDINATES", intent: input.value, storyboard: input.value, storyboardHash: hash, intentHash: hash, tokenManifestHash: "", resolverVersion: "migration-deterministic@1", fixes: [], trace: [], issues: [{ level: "error", path: "storyboard", message: "legacy coordinate storyboard requires composition v2" }] };
  } else if (!input.context) {
    const hash = hashStoryboard(input.value);
    result = { status: "FAILED", reason: "COMMIT_CONTEXT_REQUIRED", intent: input.value, storyboard: input.value, storyboardHash: hash, intentHash: hash, tokenManifestHash: "", resolverVersion: RESOLVER_VERSION, fixes: [], trace: [], issues: [{ level: "error", path: "context", message: "style bible, voice tokens, alignment source, dan metrics wajib tersedia" }] };
  } else {
    result = commitStoryboard({ value: input.value, ...input.context, freshness: input.freshness });
  }
  const json = (value: unknown) => value as Prisma.InputJsonValue;
  const version = await input.db.storyboardVersion.create({ data: {
    videoJobId: input.videoJobId, sceneId: input.sceneId, version: input.version,
    intentJson: json(result.intent), storyboardJson: json(result.storyboard),
    intentHash: result.intentHash, storyboardHash: result.storyboardHash,
    tokenManifestHash: result.tokenManifestHash || null, resolverVersion: result.resolverVersion,
    alignmentSource: input.context?.alignmentSource ?? null,
    resolverFixesJson: json(result.fixes), resolverTraceJson: json(result.trace),
    gateStatus: result.status, gateReason: result.reason ?? null, reviewStatus: "UNREVIEWED",
    scriptBeatHash: input.freshness?.scriptBeatHash ?? null,
    pattern: input.freshness?.pattern ?? null,
  } });
  await input.db.scene.update({ where: { id: input.sceneId }, data: {
    storyboardJson: json(result.storyboard),
    approvalStatus: result.status === "PASS" ? "READY_FOR_REVIEW" : "NEEDS_REVISION",
    approvedAt: null,
    scriptBeatHash: input.freshness?.scriptBeatHash ?? null,
  } });
  return { version, result };
}
