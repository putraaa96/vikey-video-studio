/**
 * Transisi antar beat — ditentukan di level BATAS (boundary[i] = antara beat i
 * dan i+1), bukan di dalam storyboard beat. Klip dirender terpisah dan tidak
 * saling menumpuk (durasi timeline & offset audio tidak bergeser), jadi tiap
 * transisi dibuat sebagai pasangan: exit di klip i + enter di klip i+1.
 *
 * Jenis: cut | fade | wipe (batang aksen menyapu) | push (geser keluar lalu
 * masuk: efek "dip", bukan push sejati karena tanpa tumpang-tindih).
 */
export const BOUNDARY_TYPES = ["cut", "fade", "wipe", "push"] as const;
export type BoundaryType = (typeof BOUNDARY_TYPES)[number];
export type Boundary = { type: BoundaryType; durationMs: number };
export type SceneBoundaries = { boundaryIn?: Boundary; boundaryOut?: Boundary };

const DEFAULT_MS: Record<BoundaryType, number> = { cut: 0, fade: 240, wipe: 420, push: 360 };

type SbLike = { elements?: Array<{ type?: string; role?: string }> } | undefined;

/** Tanda tangan struktural beat: tipe elemen isi (tanpa judul/caption/label). */
function signature(sb: SbLike): Set<string> | null {
  if (!sb || !Array.isArray(sb.elements)) return null;
  return new Set(
    sb.elements
      .filter((e) => e.role === "content" && !["heading", "caption", "tag", "connector"].includes(String(e.type)))
      .map((e) => String(e.type)),
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size && !b.size) return 1;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/**
 * Rencana batas otomatis: `wipe` untuk pergantian bagian (struktur isi beat
 * berbeda), `fade` untuk kelanjutan; tidak lebih dari 2 jenis sama berturut-turut.
 * `durationsMs` = durasi tiap scene (transisi dibatasi 25% scene terpendek di batas itu).
 */
export function planBoundaries(storyboards: SbLike[], durationsMs: number[]): Boundary[] {
  const out: Boundary[] = [];
  for (let i = 0; i < storyboards.length - 1; i++) {
    const a = signature(storyboards[i]);
    const b = signature(storyboards[i + 1]);
    let type: BoundaryType = !a || !b ? "cut" : jaccard(a, b) < 0.5 ? "wipe" : "fade";
    if (type !== "cut" && i >= 2 && out[i - 1].type === type && out[i - 2].type === type) {
      type = type === "fade" ? "push" : "fade";
    }
    const cap = Math.floor(Math.min(durationsMs[i] ?? 1e9, durationsMs[i + 1] ?? 1e9) * 0.25);
    out.push({ type, durationMs: type === "cut" ? 0 : Math.max(0, Math.min(DEFAULT_MS[type], cap)) });
  }
  return out;
}

/** Pasangan exit/enter untuk scene urutan ke-`index`. */
export function boundariesForScene(boundaries: Boundary[], index: number): SceneBoundaries {
  const inB = index > 0 ? boundaries[index - 1] : undefined;
  const outB = index >= 0 && index < boundaries.length ? boundaries[index] : undefined;
  return {
    ...(inB && inB.type !== "cut" && inB.durationMs > 0 ? { boundaryIn: inB } : {}),
    ...(outB && outB.type !== "cut" && outB.durationMs > 0 ? { boundaryOut: outB } : {}),
  };
}
