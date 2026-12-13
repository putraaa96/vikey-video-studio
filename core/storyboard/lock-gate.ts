export type LockVersion = { gateStatus: string; resolverVersion: string | null; alignmentSource: string | null } | null;
export function checkVideoLockVersions(versions: LockVersion[], acceptHeuristicTiming: boolean): { ok: true; heuristicIndexes: number[] } | { ok: false; reason: string; indexes: number[] } {
  const invalid = versions.map((v, i) => ({ v, i })).filter(({ v }) => !v || v.gateStatus !== "PASS" || v.resolverVersion?.startsWith("migration-deterministic@"));
  if (invalid.length) return { ok: false, reason: "all scenes require PASS from the v2 resolver", indexes: invalid.map(({ i }) => i) };
  const heuristicIndexes = versions.map((v, i) => ({ v, i })).filter(({ v }) => v?.alignmentSource === "heuristic").map(({ i }) => i);
  if (heuristicIndexes.length && !acceptHeuristicTiming) return { ok: false, reason: "heuristic timing requires explicit acceptance", indexes: heuristicIndexes };
  return { ok: true, heuristicIndexes };
}
