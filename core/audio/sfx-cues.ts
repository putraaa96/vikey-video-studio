import type { MotionCatalog } from "../motion/preset-schema.js";
import type { AudioConfig } from "./config.js";
import { SFX_LEAD_MS, type SfxSound } from "./sfx-synth.js";

/**
 * SFX diturunkan dari GERAK (bukan dipilih LLM): setiap cue token elemen →
 * preset → bunyi (katalog `sfx`). Murni: storyboard + waktu token + katalog +
 * AudioConfig → daftar cue absolut (ms). Kepadatan dibatasi per beat.
 */
export type SfxCue = { atMs: number; sound: SfxSound; gainDb: number; sceneIndex: number; elementId: string; preset: string };

export type SceneForAudio = {
  sceneIndex: number;
  /** awal scene pada timeline final (ms) */
  offsetMs: number;
  durationMs: number;
  /** waktu kata relatif awal scene */
  words: Array<{ startMs: number; endMs: number }>;
  storyboard?: unknown;
};

const WEIGHT: Record<SfxSound, number> = { thud: 4, pop: 3, click: 3, swish: 2, whoosh: 1 };

type MotionSpec = { preset?: string; at?: { tokenId?: string; offsetMs?: number } };

export function deriveSfxCues(scenes: SceneForAudio[], catalog: MotionCatalog, cfg: AudioConfig["sfx"], boundaries: Array<{ type: string; durationMs: number }> = []): SfxCue[] {
  if (!cfg.enabled || cfg.maxPerBeat <= 0) return [];
  const sfxOf = new Map(catalog.presets.filter((p) => p.sfx).map((p) => [p.id, p.sfx!]));
  const all: SfxCue[] = [];
  for (const scene of scenes) {
    const sb = scene.storyboard as { beat?: { startTokenId?: string }; elements?: Array<Record<string, unknown>> } | undefined;
    if (!sb || !Array.isArray(sb.elements)) continue;
    const base = Number(String(sb.beat?.startTokenId ?? "").split(":t")[1] ?? 0);
    const tokenMs = (tokenId: string, offsetMs = 0) => {
      const idx = Number(tokenId.split(":t")[1] ?? base) - base;
      const w = scene.words[Math.max(0, idx)];
      return Math.max(0, (w ? w.startMs : Math.max(0, idx) * 350) + offsetMs);
    };
    const candidates: SfxCue[] = [];
    for (const el of sb.elements) {
      const id = String(el.id ?? "");
      const specs: MotionSpec[] = [el.enter as MotionSpec, ...(((el.actions as MotionSpec[] | undefined) ?? []))];
      for (const sp of specs) {
        const map = sp?.preset ? sfxOf.get(sp.preset) : undefined;
        if (!map || !sp.at?.tokenId) continue;
        const t = tokenMs(sp.at.tokenId, sp.at.offsetMs ?? 0);
        const lead = SFX_LEAD_MS[map.sound as SfxSound];
        const atInScene = Math.min(Math.max(0, t - lead), Math.max(0, scene.durationMs - 120));
        candidates.push({ atMs: Math.round(scene.offsetMs + atInScene), sound: map.sound as SfxSound, gainDb: map.gainDb + cfg.gainDb, sceneIndex: scene.sceneIndex, elementId: id, preset: sp.preset! });
      }
    }
    // pilih paling berbobot dulu, lalu hormati jarak minimum & batas per beat
    const ranked = [...candidates].sort((a, b) => WEIGHT[b.sound] - WEIGHT[a.sound] || a.atMs - b.atMs || a.elementId.localeCompare(b.elementId));
    const chosen: SfxCue[] = [];
    for (const c of ranked) {
      if (chosen.length >= cfg.maxPerBeat) break;
      if (chosen.some((x) => Math.abs(x.atMs - c.atMs) < cfg.minGapMs)) continue;
      chosen.push(c);
    }
    all.push(...chosen);
  }
  // transisi wipe/push: whoosh di tengah batas (di luar batas per-beat; dibuang bila berbenturan dengan cue lain)
  boundaries.forEach((b, i) => {
    const next = scenes[i + 1];
    if (!next || (b.type !== "wipe" && b.type !== "push")) return;
    const atMs = Math.max(0, Math.round(next.offsetMs - b.durationMs / 2 - SFX_LEAD_MS.whoosh));
    if (all.some((c) => Math.abs(c.atMs - atMs) < cfg.minGapMs)) return;
    all.push({ atMs, sound: "whoosh", gainDb: (b.type === "wipe" ? -22 : -26) + cfg.gainDb, sceneIndex: next.sceneIndex, elementId: `boundary-${i}`, preset: `boundary:${b.type}` });
  });
  return all.sort((a, b) => a.atMs - b.atMs);
}
