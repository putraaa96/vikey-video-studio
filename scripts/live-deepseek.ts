/**
 * Uji LIVE khusus DeepSeek V4.1 Flash (rute storytelling + repair), tanpa model lain:
 *   npx tsx --env-file=.env.local scripts/live-deepseek.ts [--repeat=2]
 * - Riset dipakai ulang dari storage/verification/script-ab/research.json (tanpa token).
 * - Naskah: prompt script v9 + guard produksi (assertScriptGuards), 3 percobaan, 6144 token.
 * - Repair: scene rusak yang biasa ditandai juri (CTA templat, kalimat generik) diperbaiki
 *   dengan prompt repair v2 + guard repair produksi (assertRepairGuards).
 * --repair-only: naskah diambil dari deepseek.json putaran sebelumnya (hanya repair yang berbayar).
 * Tidak ada juri LLM: penilaian = guard/lint ketat + dibaca manusia (laporan deepseek.md).
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { OpenAiProvider } from "../providers/openai/index.js";
import { getModelsConfig } from "../core/router/ai-gateway.js";
import { loadPromptTemplate, renderTemplate } from "../core/orchestrator/run-agent.js";
import { RepairOutputSchema, ScriptOutputSchema, defaultCtaFromTopic, parseAndValidate, type ResearchOutput, type ScriptOutput } from "../core/validator/schemas.js";
import { assertRepairGuards, beatRole, repairPromptVars } from "../agents/repair/index.js";
import { assertScriptGuards, scriptPromptVars } from "../agents/script/index.js";
import { lintScript, showsChange } from "../core/script/lint.js";

const OUT = path.join(process.cwd(), "storage/verification/script-ab");
const cfg = getModelsConfig();
const MODEL = cfg.routing.storytelling.model;
const REPAIR_MODEL = cfg.routing.repair.model;
const price = (m: string) => cfg.models.find((x) => x.model === m);
const RP_PER_USD = 16300;
const provider = new OpenAiProvider();

const TOPICS: Array<{ topic: string; audience?: string }> = [
  { topic: "Chat WhatsApp pembeli telat dibalas bikin jualan sepi" },
  { topic: "Cara atur budget iklan Meta biar saldo nggak cepat habis", audience: "pemilik toko online pemula" },
  { topic: "3 kesalahan foto produk di marketplace" },
  { topic: "Ongkir mahal bikin pembeli batal checkout" },
  { topic: "Cara bikin pelanggan laundry kiloan balik lagi", audience: "pemilik usaha laundry" },
];

type Tok = { input: number; output: number; calls: number; errors: string[] };
const newTok = (): Tok => ({ input: 0, output: 0, calls: 0, errors: [] });
const rp = (m: string, t: Tok) => {
  const p = price(m);
  return p ? ((t.input * p.inputPricePerMTok + t.output * p.outputPricePerMTok) / 1e6) * RP_PER_USD : NaN;
};

/** Meniru runAgent: percobaan berulang, alasan penolakan diumpankan balik. */
async function attemptLoop<T>(model: string, prompt: string, maxAttempts: number, parse: (text: string) => T, tok: Tok) {
  let attemptPrompt = prompt;
  let error = "";
  const t0 = Date.now();
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const r = await provider.generate({ model, prompt: attemptPrompt, jsonMode: true, maxOutputTokens: 6144 });
      tok.input += r.inputTokens;
      tok.output += r.outputTokens;
      tok.calls++;
      return { out: parse(r.text), attempts: attempt, ms: Date.now() - t0 };
    } catch (err) {
      error = String(err);
      tok.errors.push(error.slice(0, 160));
      attemptPrompt = `${prompt}\n\nCATATAN PERBAIKAN: percobaan ke-${attempt} DITOLAK validator dengan alasan: ${error.slice(0, 400)}\nPerbaiki output agar lolos alasan tersebut. Tetap kembalikan HANYA JSON valid.`;
    }
  }
  return { out: null, attempts: maxAttempts, ms: Date.now() - t0, error };
}

type ScriptRun = { topic: number; run: number; script: ScriptOutput | null; attempts: number; ms: number; tok: Tok; error?: string };
type RepairRun = { topic: number; kind: string; issue: string; before: string; after: string | null; attempts: number; ms: number; tok: Tok; error?: string };

async function main() {
  const repeat = Number(process.argv.find((a) => a.startsWith("--repeat="))?.slice(9) ?? 2);
  let research: ResearchOutput[];
  try {
    research = JSON.parse(await readFile(path.join(OUT, "research.json"), "utf-8"));
  } catch {
    throw new Error("research.json belum ada — jalankan scripts/ab-script.ts sekali dulu (riset pakai Gemini)");
  }
  console.log(`naskah: ${MODEL} · repair: ${REPAIR_MODEL} · ${TOPICS.length} topik × ${repeat} putaran`);

  const repairOnly = process.argv.includes("--repair-only");
  const scripts: ScriptRun[] = repairOnly ? JSON.parse(await readFile(path.join(OUT, "deepseek.json"), "utf-8")).scripts : [];
  const tpl = loadPromptTemplate("script", "v9");
  for (let run = 1; run <= (repairOnly ? 0 : repeat); run++) {
    await Promise.all(
      TOPICS.map(async (t, ti) => {
        const input = { research: research[ti], topic: t.topic, audience: t.audience, cta: defaultCtaFromTopic(t.topic), brief: null };
        const tok = newTok();
        const r = await attemptLoop(MODEL, renderTemplate(tpl, scriptPromptVars(input)), 3, (text) => {
          const out = parseAndValidate(ScriptOutputSchema, text);
          assertScriptGuards(out, input, true);
          return out;
        }, tok);
        scripts.push({ topic: ti, run, script: r.out, attempts: r.attempts, ms: r.ms, tok, error: r.error });
        console.log(`  naskah topik ${ti + 1} putaran ${run}: ${r.out ? `lolos (${r.attempts}x, ${Math.round(r.ms / 1000)}s)` : `GAGAL: ${r.error?.slice(0, 140)}`}`);
      }),
    );
  }

  // Repair: dua jenis cacat per topik, pada naskah putaran 1.
  const repairs: RepairRun[] = [];
  const repairTpl = loadPromptTemplate("repair", "v2");
  await Promise.all(
    TOPICS.map(async (t, ti) => {
      const s = scripts.find((x) => x.topic === ti && x.run === 1 && x.script)?.script;
      if (!s) return;
      const beats = [s.hook, ...s.narration, s.cta];
      const ctaRule = defaultCtaFromTopic(t.topic);
      const cases = [
        {
          kind: "CTA templat",
          index: beats.length - 1,
          voiceOver: `Simpan video ini biar nggak lupa: ${t.topic}`,
          issue: `CTA "Simpan video ini biar nggak lupa: ${t.topic}" menyalin judul dan memakai templat — sebut langkah terakhir dan alasan konkret.`,
        },
        {
          kind: "kalimat generik",
          index: 2,
          voiceOver: "Pelayanan yang baik itu sangat penting supaya pelanggan percaya dan puas.",
          issue: 'Klaim umum tanpa kejadian, angka, atau benda yang bisa digambar ("pelayanan yang baik itu sangat penting").',
        },
      ];
      for (const c of cases) {
        const tok = newTok();
        const failingScene = { startSecond: c.index * 4, endSecond: c.index * 4 + 4, visualDirection: "storyboard", voiceOver: c.voiceOver, textOverlay: "", assetQuery: "" };
        const neighborContext = [c.index - 1, c.index + 1].filter((i) => i >= 0 && i < beats.length).map((i) => ({ sceneIndex: i, voiceOver: beats[i] }));
        const role = beatRole(c.index, beats.length - 1);
        const prompt = renderTemplate(repairTpl, repairPromptVars({ topic: t.topic, role, failingScene, issue: c.issue, previousAttempts: [], neighborContext, cta: ctaRule }));
        const r = await attemptLoop(REPAIR_MODEL, prompt, 3, (text) => {
          const out = parseAndValidate(RepairOutputSchema, text);
          assertRepairGuards(out.voiceOver, role, { cta: ctaRule }); // guard repair produksi
          return out;
        }, tok);
        repairs.push({ topic: ti, kind: c.kind, issue: c.issue, before: c.voiceOver, after: r.out?.voiceOver ?? null, attempts: r.attempts, ms: r.ms, tok, error: r.error });
        console.log(`  repair topik ${ti + 1} (${c.kind}): ${r.out ? `lolos (${r.attempts}x, ${Math.round(r.ms / 1000)}s)` : `GAGAL: ${r.error?.slice(0, 140)}`}`);
      }
    }),
  );

  const md = report(scripts, repairs, repeat);
  await writeFile(path.join(OUT, "deepseek.md"), md);
  await writeFile(path.join(OUT, "deepseek.json"), JSON.stringify({ model: MODEL, scripts, repairs }, null, 2));
  console.log(md.split("\n## Naskah")[0]);
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

function report(scripts: ScriptRun[], repairs: RepairRun[], repeat: number): string {
  const ok = scripts.filter((s) => s.script);
  const strictClean = ok.filter((s) => !lintScript(s.script!, { topic: TOPICS[s.topic].topic, strict: true }).errors.length).length;
  const sum = (xs: Tok[]) => xs.reduce((a, t) => ({ input: a.input + t.input, output: a.output + t.output, calls: a.calls + t.calls, errors: [...a.errors, ...t.errors] }), newTok());
  const st = sum(scripts.map((s) => s.tok));
  const rt = sum(repairs.map((r) => r.tok));
  const L = [
    "# Uji DeepSeek V4.1 Flash (naskah v9 + repair)",
    "",
    `Model naskah: \`${MODEL}\` · repair: \`${REPAIR_MODEL}\` · ${TOPICS.length} topik × ${repeat} putaran. Tanpa juri LLM.`,
    "",
    "| Tahap | Lolos | Rata-rata percobaan | Rata-rata waktu | Token keluar/panggilan | Biaya/hasil (Rp) | Panggilan gagal |",
    "|---|---|---|---|---|---|---|",
    `| Naskah | ${ok.length}/${scripts.length} | ${avg(scripts.map((s) => s.attempts)).toFixed(2)} | ${Math.round(avg(scripts.map((s) => s.ms)) / 1000)} dtk | ${Math.round(st.output / Math.max(st.calls, 1))} | ${(rp(MODEL, st) / scripts.length).toFixed(1)} | ${st.errors.length} |`,
    `| Repair | ${repairs.filter((r) => r.after).length}/${repairs.length} | ${avg(repairs.map((r) => r.attempts)).toFixed(2)} | ${Math.round(avg(repairs.map((r) => r.ms)) / 1000)} dtk | ${Math.round(rt.output / Math.max(rt.calls, 1))} | ${(rp(REPAIR_MODEL, rt) / Math.max(repairs.length, 1)).toFixed(1)} | ${rt.errors.length} |`,
    "",
    `Lint ketat bersih: ${strictClean}/${ok.length} · rata-rata beat perubahan: ${avg(ok.map((s) => s.script!.narration.filter(showsChange).length)).toFixed(1)}/3`,
    "",
    "Alasan percobaan ditolak/gagal:",
    ...[...st.errors, ...rt.errors].map((e) => `- ${e}`),
    "",
    "## Naskah",
    "",
  ];
  TOPICS.forEach((t, ti) => {
    L.push(`### ${ti + 1}. ${t.topic}`, "");
    for (const s of scripts.filter((x) => x.topic === ti).sort((a, b) => a.run - b.run)) {
      L.push(`**Putaran ${s.run}** (${s.attempts}x, ${Math.round(s.ms / 1000)} dtk)`);
      if (!s.script) L.push(`> GAGAL: ${s.error?.slice(0, 200)}`);
      else L.push(`- hook: ${s.script.hook}`, ...s.script.narration.map((n, i) => `- narasi ${i + 1}: ${n}`), `- cta: ${s.script.cta}`);
      L.push("");
    }
    for (const r of repairs.filter((x) => x.topic === ti)) {
      L.push(`**Repair — ${r.kind}** (${r.attempts}x)`, `- sebelum: ${r.before}`, `- sesudah: ${r.after ?? `GAGAL: ${r.error?.slice(0, 160)}`}`, "");
    }
  });
  return L.join("\n");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
