import type { BosExpression, PandaExpression, SkitBeat } from "../../remotion/src/skit/types.js";
import type { SkitScript } from "./schema.js";

const BOS_BY_ROLE: Record<string, BosExpression> = { hook: "bangga", solusi: "percayaDiri", eskalasi: "santai", punchline: "percayaDiri" };
const PANDA_BY_ROLE: Record<string, PandaExpression> = { tanya: "siap", keberatan: "datar", jeda: "datar", tag: "siap" };

/**
 * Naskah → beat render dengan arahan BAWAAN per role (bidikan, ekspresi,
 * SFX). Agent sutradara (langkah 2) akan menggantikan pemetaan statis ini;
 * sampai itu ada, naskah hasil LLM tetap bisa langsung dirender.
 * `seconds` hanya dipakai render bisu; dengan suara durasi ikut audio.
 */
export function skitToBeats(script: SkitScript): SkitBeat[] {
  const last = script.lines.length - 1;
  return script.lines.map((l, i): SkitBeat => {
    const words = l.text.split(/\s+/).filter(Boolean).length;
    const beat: SkitBeat = { seconds: Math.max(1.2, words / 2.7 + 0.35), shot: l.speaker };
    if (l.text.trim()) beat.text = l.text;
    if (i < 2) {
      beat.camera = "dua";
      beat.listenerExpression = l.speaker === "bos" ? "mengantuk" : "bangga";
    }
    if (l.speaker === "bos") {
      beat.expression = BOS_BY_ROLE[l.role] ?? "percayaDiri";
      if (l.role === "punchline") beat.move = "snap";
      else if (l.role === "solusi") beat.move = "dorong";
    } else {
      beat.expression = PANDA_BY_ROLE[l.role] ?? "mengantuk";
      if (l.text.trim().startsWith("...")) beat.speechDelay = 0.8;
    }
    if (l.role === "jeda") {
      beat.camera = "wajah";
      beat.seconds = 1.2;
    }
    if (l.role === "tag" && i === last) {
      beat.camera = "dua";
      beat.listenerExpression = l.speaker === "panda" ? "bangga" : "mengantuk";
      beat.speechDelay = 0.9;
      beat.sfx = [{ name: "trombone", at: 0.2 }];
    }
    return beat;
  });
}
