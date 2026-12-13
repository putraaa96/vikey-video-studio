import type { Element, Storyboard, StyleBible, VoiceAsset } from "./schema.js";
import { lint, type Issue } from "./lint.js";
import { dependencyOrder, type ResolverError } from "./resolver.js";

export type FailureKind = "intent_invalid" | "layout_unsatisfiable" | "measure_mismatch" | "asset_missing" | "renderer_bug" | "repair_exhausted";
export type QualityResult = { ok: boolean; issues: Issue[]; resolverErrors: ResolverError[]; failureKind?: FailureKind };

export function preLint(sb: Storyboard, bible: StyleBible, voice: VoiceAsset): QualityResult {
  const issues = lint(sb, bible, voice, { requireResolved: false });
  const graph = dependencyOrder(sb.elements);
  const resolverErrors = graph.errors;
  if (resolverErrors.length) return { ok: false, issues, resolverErrors, failureKind: "intent_invalid" };
  return { ok: !issues.some((x) => x.level === "error"), issues, resolverErrors };
}

export function postLint(sb: Storyboard, bible: StyleBible, voice: VoiceAsset): QualityResult {
  const issues = lint(sb, bible, voice, { requireResolved: true });
  return {
    ok: !issues.some((x) => x.level === "error"),
    issues,
    resolverErrors: [],
    failureKind: issues.some((x) => x.level === "error") ? "layout_unsatisfiable" : undefined,
  };
}

export function topLevelContentCount(sb: Storyboard): number {
  return sb.elements.filter((el) => el.role === "content" && !("parentId" in el && el.parentId)).length;
}

export function classifyEngineerFailure(kind: "measure_mismatch" | "renderer_bug" | "asset_missing"): { status: "FAILED"; failureKind: typeof kind } {
  return { status: "FAILED", failureKind: kind };
}

export function classifyRepairExhausted(lastFailureKind: "intent_invalid" | "layout_unsatisfiable"): { status: "NEEDS_REVISION"; lastFailureKind: typeof lastFailureKind } {
  return { status: "NEEDS_REVISION", lastFailureKind };
}

export function hasDetachedElement(sb: Storyboard): boolean {
  return sb.elements.some((el: Element) => "layoutDetached" in el && el.layoutDetached === true);
}
