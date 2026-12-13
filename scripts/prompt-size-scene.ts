/**
 * T6 — ukuran prompt storyboard dengan dan tanpa pola `scene` (offline, 0 token).
 *   npx tsx scripts/prompt-size-scene.ts
 * Merender arc v3/v4 dan composition v5/v6 dengan isian sama (8 beat set 2 live-scene)
 * lalu membandingkan jumlah karakter. Token = karakter / CHARS_PER_TOKEN (dikalibrasi dari
 * usage Gemini asli di scripts/live-scene.ts bila summary-usage tersedia).
 */
import { readFile } from "node:fs/promises";
import { renderTemplate } from "../core/orchestrator/run-agent.js";
import { assetCatalogForPrompt, patternCatalogForPrompt } from "../core/storyboard/patterns.js";
import { metaphorsForPrompt } from "../core/storyboard/metaphors.js";
import { sceneVocabularyForPrompt } from "../core/storyboard/scene.js";

const BEATS = [
  "Banyak seller nggak sadar, pembeli kabur bukan karena produknya jelek.",
  "Pembeli tanya stok jam delapan malam, admin baru bales besok siang.",
  "Kuncinya ada di kecepatan balas chat, bukan di harga paling murah.",
  "Diskon lima puluh persen bikin harga Rp200 ribu turun jadi Rp100 ribu.",
  "Pasang balasan otomatis, lalu tulis template jawaban untuk pertanyaan stok.",
  "Keranjang yang tadinya ditinggal, sekarang langsung checkout.",
  "Hasilnya, chat yang terbalas naik dari 40 persen jadi 90 persen.",
  "Simpan video ini, biar kamu nggak lupa pasang balasan otomatis.",
];

const tpl = (name: string) => readFile(`config/prompts/production.${name}.txt`, "utf8");

async function main() {
  const numbered = BEATS.map((b, i) => `${i + 1}. ${b}`).join("\n");
  const arcVars = (scene: boolean) => ({ beats: numbered, total: BEATS.length, catalog: patternCatalogForPrompt({ assetsAvailable: false, scene }), assets: assetCatalogForPrompt([]) });
  const compVars = (beat: string, i: number, scene: boolean) => ({
    beat,
    tokens: JSON.stringify(beat.split(" ").map((t, k) => ({ tokenId: `vo${i}:t${k}`, text: t }))),
    summary: BEATS.join(" "),
    metaphors: metaphorsForPrompt(beat),
    catalog: patternCatalogForPrompt({ assetsAvailable: false, scene }),
    ...(scene ? { sceneVocabulary: sceneVocabularyForPrompt() } : {}),
    assets: assetCatalogForPrompt([]),
    beatNumber: i + 1, beatTotal: BEATS.length, role: "step", show: "", suggestedPattern: "", previousPatterns: "(belum ada)", critique: "",
  });

  const arc3 = renderTemplate(await tpl("storyboard-arc-v3"), arcVars(false)).length;
  const arc4 = renderTemplate(await tpl("storyboard-arc-v4"), arcVars(true)).length;
  const c5 = await tpl("storyboard-composition-v5");
  const c6 = await tpl("storyboard-composition-v6");
  let comp5 = 0, comp6 = 0;
  BEATS.forEach((b, i) => {
    comp5 += renderTemplate(c5, compVars(b, i, false)).length;
    comp6 += renderTemplate(c6, compVars(b, i, true)).length;
  });
  const vocab = sceneVocabularyForPrompt().length;

  const pct = (a: number, b: number) => `${b >= a ? "+" : ""}${(((b - a) / a) * 100).toFixed(0)}%`;
  console.log(`arc (1x per video):          v3 ${arc3} kar · v4 ${arc4} kar (${pct(arc3, arc4)})`);
  console.log(`composition (per beat, rata): v5 ${Math.round(comp5 / BEATS.length)} kar · v6 ${Math.round(comp6 / BEATS.length)} kar (${pct(comp5, comp6)})`);
  console.log(`  di antaranya kosakata scene: ${vocab} kar`);
  console.log(`total 1 video ${BEATS.length} beat (tanpa retry): lama ${arc3 + comp5} kar · baru ${arc4 + comp6} kar (${pct(arc3 + comp5, arc4 + comp6)})`);
  console.log(JSON.stringify({ arc3, arc4, comp5, comp6, vocab, beats: BEATS.length }));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
