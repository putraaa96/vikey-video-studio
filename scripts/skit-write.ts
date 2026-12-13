/**
 * Uji agent penulis skit dengan model sungguhan, TANPA DB/antrean.
 *
 *   npx tsx scripts/skit-write.ts <polaId> [--premise "..."] [--json naskah.json] [--out file.ts] [--direct] [--attempts 3]
 *
 * Memakai prompt, skema, dan lint yang sama dengan runSkitWriterAgent dan
 * mencetak biaya per percobaan. --json menyimpan naskah (untuk
 * scripts/skit-direct.ts). --out menulis modul beat siap render; dengan
 * --direct beat diarahkan agent sutradara, tanpa itu arahan bawaan.
 */
import { writeFileSync } from "node:fs";
import { loadPromptTemplate, renderTemplate } from "../core/orchestrator/run-agent.js";
import { parseAndValidate } from "../core/validator/schemas.js";
import { getModelsConfig } from "../core/router/ai-gateway.js";
import {
  assertSkitRules,
  createSkitRetryFeedback,
  estimateSeconds,
  skitExtraBody,
  SKIT_EXTRA_BODY,
  SKIT_MAX_OUTPUT_TOKENS,
  skitMaxTokens,
  SKIT_PROMPT_VERSION,
  skitPromptVars,
  skitToBeats,
} from "../agents/skit/index.js";
import { SkitScriptSchema, type SkitScript } from "../agents/skit/schema.js";
import { beatModule, cliArg, cliAttempts } from "./skit-llm.js";
import { directScript } from "./skit-direct.js";

/** Model penulis untuk CLI: --model menimpa rute "skit" di config/models.json. */
function writerModel(): string {
  const config = getModelsConfig();
  return cliArg("model") ?? config.routing[config.agentTaskMap.skit ?? "storytelling"].model;
}

async function main() {
  const patternId = Number(process.argv[2]);
  if (!Number.isInteger(patternId)) throw new Error("pakai: skit-write.ts <polaId> [--premise ...] [--out ...]");
  const input = { patternId, premise: cliArg("premise") };

  // --prompt vN dan --thinking off: eksperimen A/B (bawaan: versi prompt agent, extraBody per model).
  const prompt = renderTemplate(loadPromptTemplate("skit", cliArg("prompt") ?? SKIT_PROMPT_VERSION), skitPromptVars(input));
  const extraBody = cliArg("extra") ? JSON.parse(cliArg("extra")!) : cliArg("thinking") === "off" ? SKIT_EXTRA_BODY : skitExtraBody(writerModel());
  const printTo = cliArg("print-prompt");
  if (printTo) {
    writeFileSync(printTo, prompt);
    console.error(`prompt → ${printTo}`);
    return;
  }

  const res = await cliAttempts(
    "skit",
    prompt,
    (text) => {
      const script: SkitScript = parseAndValidate(SkitScriptSchema, text);
      assertSkitRules(script, input);
      return script;
    },
    { maxTokens: Number(cliArg("max-tokens") ?? skitMaxTokens(writerModel())), extraBody, maxAttempts: Number(cliArg("attempts") ?? 3), feedback: createSkitRetryFeedback(), onReasoningExhausted: { maxTokens: SKIT_MAX_OUTPUT_TOKENS, extraBody: SKIT_EXTRA_BODY } },
  );
  if (!res.value) {
    console.error(`GAGAL setelah ${res.attempts} percobaan (total $${res.cost.toFixed(4)})`);
    process.exit(2);
  }
  const script = res.value;
  report(script, res.attempts, res.cost);

  const json = cliArg("json");
  if (json) {
    writeFileSync(json, JSON.stringify(script, null, 2));
    console.error(`naskah → ${json}`);
  }
  const out = cliArg("out");
  if (out) {
    let beats = skitToBeats(script);
    let how = "arahan bawaan";
    if (process.argv.includes("--direct")) {
      const d = await directScript(script);
      beats = d.beats;
      how = d.fallback ? "arahan bawaan (sutradara gagal)" : "agent sutradara";
    }
    const header = `// Dihasilkan agent penulis skit (pola ${script.pattern}, benang "${script.thread}"); bidikan: ${how}.\n// ${script.punchlineLink}`;
    writeFileSync(out, beatModule(out, header, beats));
    console.error(`beat → ${out}`);
  }
}

function report(script: SkitScript, attempts: number, cost: number) {
  console.log(`Pola ${script.pattern} · benang "${script.thread}" · ±${estimateSeconds(script).toFixed(0)} dtk · ${attempts} percobaan · $${cost.toFixed(4)}`);
  console.log(`Logika Bos: ${script.game ?? "-"} · teknik: ${script.punchTechnique ?? "-"}`);
  console.log(`Kaitan punchline: ${script.punchlineLink}`);
  for (const l of script.lines) {
    const who = l.speaker === "bos" ? "Bos  " : "Panda";
    console.log(`  ${who} [${l.role.padEnd(9)}] ${l.text || "(diam)"}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
