/**
 * A/B naskah: model penulis × versi prompt × best-of-N, tanpa DB dan tanpa render.
 *   npx tsx --env-file=.env.local scripts/ab-script.ts [--only=A,C] [--fresh-research]
 * Riset dibuat SEKALI (Gemini, prompt research v2) lalu dipakai semua konfigurasi,
 * jadi bedanya murni di tahap naskah. Tiap naskah melewati guard PRODUKSI yang sama
 * (assertScriptGuards) dengan 1 kali rewrite seperti runAgent. Penilaian buta: semua
 * naskah satu topik diacak dan dinilai dua juri yang bukan penulis/pemilih.
 * Keluaran: storage/verification/script-ab/{research.json,results.json,laporan.md}
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { OpenAiProvider } from "../providers/openai/index.js";
import { loadPromptTemplate, renderTemplate } from "../core/orchestrator/run-agent.js";
import { ResearchOutputSchema, ScriptOutputSchema, defaultCtaFromTopic, parseAndValidate, type ResearchOutput, type ScriptOutput } from "../core/validator/schemas.js";
import { assertScriptGuards, scriptPromptVars } from "../agents/script/index.js";
import { lintScript, showsChange } from "../core/script/lint.js";
import { SCRIPT_JUDGE_DIMENSIONS, candidateId, parseJudgement, pickBestScript, scoreTotal, scriptJudgePrompt } from "../core/script/judge.js";

const OUT = path.join(process.cwd(), "storage/verification/script-ab");
const provider = new OpenAiProvider();

const GEMINI = "gemini/gemini-3.8-flash";
const SONNET = "anthropic/claude-sonnet-5";
const GLM_FLASH = "glm/glm-5.3-flash";
const GLM = "zai/glm-5.3";
// Qwen 3.8 Max (putaran 1) dan Kimi K3 (putaran 2) sering timeout -> Gemini 3.7 Flash High
// sebagai juri kedua (bukan penulis di uji ini).
const EVALUATORS = ["anthropic/claude-opus-5.5", "gemini/gemini-3.7-flash-high"];
const DEEPSEEK = "deepseek/deepseek-v4.1-flash";

type Config = { id: string; label: string; model: string; version: "v8" | "v9"; n: number };
// GLM 5.3 Flash dikeluarkan: di gateway Vikey timeout >300 dtk / HTTP 502 (putaran 1, 2026-10-14).
const CONFIGS: Config[] = [
  { id: "A", label: "Sonnet 5 + v8 (produksi sekarang)", model: SONNET, version: "v8", n: 1 },
  { id: "F", label: "Sonnet 5 + v9", model: SONNET, version: "v9", n: 1 },
  { id: "B", label: "GLM 5.3 + v8", model: GLM, version: "v8", n: 1 },
  { id: "E", label: "GLM 5.3 + v9", model: GLM, version: "v9", n: 1 },
  { id: "G", label: "GLM 5.3 + v9 + 3 kandidat/juri", model: GLM, version: "v9", n: 3 },
  // deepseek-v4-flash TIDAK dipakai: token "berpikir" habis (502) / 60+ dtk; v4.1-flash stabil 8-16 dtk.
  { id: "H", label: "DeepSeek V4.1 Flash + v8", model: DEEPSEEK, version: "v8", n: 1 },
  { id: "I", label: "DeepSeek V4.1 Flash + v9", model: DEEPSEEK, version: "v9", n: 1 },
];
void GLM_FLASH;

const TOPICS: Array<{ topic: string; audience?: string }> = [
  { topic: "Chat WhatsApp pembeli telat dibalas bikin jualan sepi" },
  { topic: "Cara atur budget iklan Meta biar saldo nggak cepat habis", audience: "pemilik toko online pemula" },
  { topic: "3 kesalahan foto produk di marketplace" },
  { topic: "Ongkir mahal bikin pembeli batal checkout" },
  { topic: "Cara bikin pelanggan laundry kiloan balik lagi", audience: "pemilik usaha laundry" },
];

type Usage = { input: number; output: number; calls: number };
const usage: Record<string, Usage> = {};
// Harga Vikey per 1 juta token (Rp, dari halaman model Vikey 2026-10-14; Sonnet: kurs ~Rp16.300/USD).
const PRICE_RP: Record<string, [number, number]> = {
  [DEEPSEEK]: [1350, 5400],
  [SONNET]: [3 * 16300, 15 * 16300],
};
const costRp = (model: string, t: { input: number; output: number }) => {
  const p = PRICE_RP[model];
  return p ? (t.input * p[0] + t.output * p[1]) / 1e6 : NaN;
};
async function llm(model: string, prompt: string, maxOutputTokens = 3072, acc?: { input: number; output: number }): Promise<string> {
  const r = await provider.generate({ model, prompt, jsonMode: true, maxOutputTokens });
  if (acc) {
    acc.input += r.inputTokens;
    acc.output += r.outputTokens;
  }
  const u = (usage[model] ??= { input: 0, output: 0, calls: 0 });
  u.input += r.inputTokens;
  u.output += r.outputTokens;
  u.calls++;
  return r.text;
}

async function research(): Promise<ResearchOutput[]> {
  const file = path.join(OUT, "research.json");
  if (!process.argv.includes("--fresh-research")) {
    try {
      return JSON.parse(await readFile(file, "utf-8"));
    } catch {}
  }
  const tpl = loadPromptTemplate("research", "v2");
  const out = await Promise.all(
    TOPICS.map(async (t) => parseAndValidate(ResearchOutputSchema, await llm(GEMINI, renderTemplate(tpl, { topic: t.topic, contentGoal: "edukasi", ...(t.audience ? { audience: t.audience } : {}) })))),
  );
  await writeFile(file, JSON.stringify(out, null, 2));
  return out;
}

type Gen = { script: ScriptOutput | null; attempts: number; error?: string; ms: number; tokens: { input: number; output: number } };
/** Meniru runAgent: maks 2 percobaan, alasan penolakan diumpankan balik. */
async function generate(model: string, version: "v8" | "v9", input: Parameters<typeof scriptPromptVars>[0]): Promise<Gen> {
  const prompt = renderTemplate(loadPromptTemplate("script", version), scriptPromptVars(input));
  let attemptPrompt = prompt;
  let error = "";
  const t0 = Date.now();
  const tokens = { input: 0, output: 0 };
  const maxAttempts = version === "v9" ? 3 : 2; // sama dengan agents/script
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const out = parseAndValidate(ScriptOutputSchema, await llm(model, attemptPrompt, 6144, tokens));
      assertScriptGuards(out, input, version === "v9");
      return { script: out, attempts: attempt, ms: Date.now() - t0, tokens };
    } catch (err) {
      error = String(err);
      attemptPrompt = `${prompt}\n\nCATATAN PERBAIKAN: percobaan ke-${attempt} DITOLAK validator dengan alasan: ${error.slice(0, 400)}\nPerbaiki output agar lolos alasan tersebut. Tetap kembalikan HANYA JSON valid.`;
    }
  }
  return { script: null, attempts: maxAttempts, error, ms: Date.now() - t0, tokens };
}

type Row = { tokens: { input: number; output: number }; model: string; config: string; topic: number; script: ScriptOutput | null; attempts: number; error?: string; ms: number; candidates?: number; strictErrors: string[]; changeBeats: number; scores: Record<string, number[]>; notes: string[] };

async function main() {
  await mkdir(OUT, { recursive: true });
  const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(",");
  const configs = CONFIGS.filter((c) => !only || only.includes(c.id));
  const res = await research();
  console.log(`riset siap (${res.length} topik)`);

  const rows: Row[] = [];
  const runTopic = async (t: (typeof TOPICS)[number], ti: number) => {
      const input = { research: res[ti], topic: t.topic, audience: t.audience, cta: defaultCtaFromTopic(t.topic), brief: null };
      for (const c of configs) {
        let gen: Gen;
        let candidates: number | undefined;
        if (c.n > 1) {
          const gens = await Promise.all(Array.from({ length: c.n }, () => generate(c.model, c.version, input)));
          const okGens = gens.filter((g) => g.script);
          candidates = okGens.length;
          if (!okGens.length) gen = gens[0];
          else {
            const pick = await pickBestScript((p) => llm(GEMINI, p, 1500), t.topic, okGens.map((g) => g.script!));
            gen = { ...okGens[pick.index], ms: Math.max(...gens.map((g) => g.ms)), attempts: gens.reduce((a, g) => a + g.attempts, 0), tokens: { input: gens.reduce((a, g) => a + g.tokens.input, 0), output: gens.reduce((a, g) => a + g.tokens.output, 0) } };
          }
        } else gen = await generate(c.model, c.version, input);
        const s = gen.script;
        rows.push({
          tokens: gen.tokens, model: c.model, config: c.id, topic: ti, script: s, attempts: gen.attempts, error: gen.error, ms: gen.ms, candidates,
          strictErrors: s ? lintScript(s, { topic: t.topic, strict: true }).errors : [],
          changeBeats: s ? s.narration.filter(showsChange).length : 0,
          scores: {}, notes: [],
        });
        console.log(`  [${c.id}] topik ${ti + 1}: ${s ? `lolos (${gen.attempts}x, ${Math.round(gen.ms / 1000)}s)` : `GAGAL: ${gen.error?.slice(0, 120)}`}`);
      }
  };
  // Maks 2 topik paralel: putaran 1 (semua paralel) membuat gateway lambat/timeout.
  for (let i = 0; i < TOPICS.length; i += 2) await Promise.all(TOPICS.slice(i, i + 2).map((t, k) => runTopic(t, i + k)));

  // Penilaian buta per topik, urutan diacak tetap (bukan berdasarkan konfigurasi).
  for (let ti = 0; ti < TOPICS.length; ti++) {
    const items = rows.filter((r) => r.topic === ti && r.script);
    const order = items.map((_, i) => i).sort((a, b) => ((a * 7 + ti * 3) % 11) - ((b * 7 + ti * 3) % 11));
    const shuffled = order.map((i) => items[i]);
    const ids = shuffled.map((_, i) => candidateId(i));
    for (const ev of EVALUATORS) {
      try {
        const j = parseJudgement(await llm(ev, scriptJudgePrompt(TOPICS[ti].topic, shuffled.map((r) => r.script!), ids), 3000));
        shuffled.forEach((r, i) => {
          const s = j.scores.find((x) => x.id.trim().toUpperCase() === ids[i]);
          if (!s) return;
          r.scores[ev] = SCRIPT_JUDGE_DIMENSIONS.map((k) => s[k]);
          if (s.catatan) r.notes.push(`${ev.split("/")[1]}: ${s.catatan}`);
        });
      } catch (err) {
        console.warn(`juri ${ev} gagal di topik ${ti + 1}: ${String(err).slice(0, 160)}`);
      }
    }
  }

  await writeFile(path.join(OUT, "results.json"), JSON.stringify({ configs, topics: TOPICS, rows, usage }, null, 2));
  await writeFile(path.join(OUT, "laporan.md"), report(configs, rows));
  console.log(report(configs, rows).split("\n## Naskah")[0]);
  console.log("token per model:", JSON.stringify(usage));
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const total = (r: Row) => avg(Object.values(r.scores).map((v) => v.reduce((a, b) => a + b, 0)));

function report(configs: Config[], rows: Row[]): string {
  const L: string[] = ["# A/B naskah", "", `Skor juri = jumlah 6 dimensi (maks 30), rata-rata ${EVALUATORS.join(" + ")}; penilaian buta.`, ""];
  L.push("| Konfigurasi | Lolos guard | Rata-rata percobaan | Skor juri | " + SCRIPT_JUDGE_DIMENSIONS.join(" | ") + " | Lint ketat bersih | Beat perubahan | Waktu (dtk) | Token keluar/naskah | Biaya/naskah (Rp) |");
  L.push("|---|---|---|---|" + SCRIPT_JUDGE_DIMENSIONS.map(() => "---").join("|") + "|---|---|---|---|---|");
  for (const c of configs) {
    const rs = rows.filter((r) => r.config === c.id);
    const ok = rs.filter((r) => r.script);
    const dims = SCRIPT_JUDGE_DIMENSIONS.map((_, k) => avg(ok.flatMap((r) => Object.values(r.scores).map((v) => v[k]))).toFixed(1));
    L.push(`| ${c.id} ${c.label} | ${ok.length}/${rs.length} | ${avg(rs.map((r) => r.attempts)).toFixed(1)} | ${avg(ok.map(total)).toFixed(1)} | ${dims.join(" | ")} | ${ok.filter((r) => !r.strictErrors.length).length}/${ok.length} | ${avg(ok.map((r) => r.changeBeats)).toFixed(1)}/3 | ${Math.round(avg(rs.map((r) => r.ms)) / 1000)} | ${Math.round(avg(rs.map((r) => r.tokens.output)))} | ${(() => { const v = avg(rs.map((r) => costRp(r.model, r.tokens))); return Number.isNaN(v) ? "?" : v.toFixed(1); })()} |`);
  }
  L.push("", "## Naskah per topik", "");
  TOPICS.forEach((t, ti) => {
    L.push(`### ${ti + 1}. ${t.topic}${t.audience ? ` (audiens: ${t.audience})` : ""}`, "");
    for (const c of configs) {
      const r = rows.find((x) => x.config === c.id && x.topic === ti);
      if (!r) continue;
      L.push(`**${c.id} — ${c.label}** · skor ${r.script ? total(r).toFixed(1) : "-"}${r.candidates ? ` · ${r.candidates} kandidat lolos` : ""}`);
      if (!r.script) L.push(`> GAGAL: ${r.error?.slice(0, 200)}`);
      else {
        L.push(`- hook: ${r.script.hook}`, ...r.script.narration.map((n, i) => `- narasi ${i + 1}: ${n}`), `- cta: ${r.script.cta}`);
        if (r.strictErrors.length) L.push(`- ⚠ lint ketat: ${r.strictErrors.join("; ")}`);
        for (const n of r.notes) L.push(`- 🗒 ${n}`);
      }
      L.push("");
    }
  });
  return L.join("\n");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
