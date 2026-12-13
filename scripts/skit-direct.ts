/**
 * Uji agent sutradara skit dengan model sungguhan, TANPA DB/antrean.
 *
 *   npx tsx scripts/skit-direct.ts <naskah.json | budget> [--out file.ts] [--attempts 3]
 *
 * naskah.json = keluaran `skit-write.ts --json`; "budget" = naskah acuan.
 * Prompt, skema, dan lint sama dengan runSkitDirectorAgent; gagal semua
 * percobaan → arahan bawaan (sama seperti di worker).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { loadPromptTemplate, renderTemplate } from "../core/orchestrator/run-agent.js";
import { parseAndValidate } from "../core/validator/schemas.js";
import {
  applyDirection,
  assertDirection,
  BUDGET_DIRECTION,
  BUDGET_SCRIPT,
  directorPromptVars,
  SKIT_DIRECTOR_MAX_OUTPUT_TOKENS,
  SKIT_DIRECTOR_PROMPT_VERSION,
  SkitDirectionSchema,
  skitToBeats,
  type SkitDirection,
} from "../agents/skit/index.js";
import { SkitScriptSchema, type SkitScript } from "../agents/skit/schema.js";
import type { SkitBeat } from "../remotion/src/skit/types.js";
import { beatModule, cliArg, cliAttempts } from "./skit-llm.js";

export async function directScript(script: SkitScript): Promise<{ beats: SkitBeat[]; direction: SkitDirection | null; fallback: boolean; cost: number }> {
  const prompt = renderTemplate(
    loadPromptTemplate("skit_director", SKIT_DIRECTOR_PROMPT_VERSION),
    directorPromptVars(script, { script: BUDGET_SCRIPT, direction: BUDGET_DIRECTION }),
  );
  const res = await cliAttempts(
    "skit_director",
    prompt,
    (text) => {
      const d = parseAndValidate(SkitDirectionSchema, text);
      assertDirection(script, d);
      return d;
    },
    { maxTokens: SKIT_DIRECTOR_MAX_OUTPUT_TOKENS, maxAttempts: Number(cliArg("attempts") ?? 3) },
  );
  console.error(`sutradara: ${res.value ? `${res.attempts} percobaan` : "GAGAL → arahan bawaan"} · $${res.cost.toFixed(4)}`);
  if (!res.value) return { beats: skitToBeats(script), direction: null, fallback: true, cost: res.cost };
  report(script, res.value);
  return { beats: applyDirection(script, res.value), direction: res.value, fallback: false, cost: res.cost };
}

function report(script: SkitScript, d: SkitDirection) {
  console.log(`Setting: ${d.setting}`);
  d.shots.forEach((s, i) => {
    const l = script.lines[i];
    const extra = [s.move !== "none" && s.move, s.listener !== "none" && `pendengar:${s.listener}`, s.prop !== "none" && s.prop, s.sfx !== "none" && `sfx:${s.sfx}`]
      .filter(Boolean)
      .join(" ");
    console.log(`  ${String(i + 1).padStart(2)}. ${(l.speaker === "bos" ? "Bos" : "Panda").padEnd(5)} ${s.camera.padEnd(5)} ${s.expression.padEnd(11)} ${extra.padEnd(26)} ${l.text || "(diam)"}`);
  });
}

async function main() {
  const src = process.argv[2];
  if (!src) throw new Error("pakai: skit-direct.ts <naskah.json | budget> [--out file.ts]");
  const script: SkitScript = src === "budget" ? BUDGET_SCRIPT : SkitScriptSchema.parse(JSON.parse(readFileSync(src, "utf8")));
  const d = await directScript(script);
  const out = cliArg("out");
  if (out) {
    const header = `// Naskah pola ${script.pattern} (benang "${script.thread}"); bidikan: ${d.fallback ? "arahan bawaan (sutradara gagal)" : "agent sutradara"}.\n// ${script.punchlineLink}`;
    writeFileSync(out, beatModule(out, header, d.beats));
    console.error(`beat → ${out}`);
  }
  if (d.fallback) process.exit(2);
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/skit-direct.ts")) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
