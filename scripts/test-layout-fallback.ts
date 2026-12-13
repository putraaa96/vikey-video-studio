/**
 * Beat yang gagal di resolver (SAFE_AREA_OVERFLOW) harus dipulihkan oleh tangga deterministik,
 * bukan jatuh ke kartu teks bawaan (layar kosong).
 *   npx tsx scripts/test-layout-fallback.ts
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { StyleBibleSchema, VoiceAssetSchema } from "../core/storyboard/schema.js";
import { commitStoryboard } from "../core/storyboard/commit.js";
import { createFontkitMetrics, loadStoryboardFonts } from "../core/storyboard/font-metrics.js";
import { PatternChoiceSchema, buildPattern } from "../core/storyboard/patterns.js";
import { layoutFallbacks } from "../core/storyboard/layout-fallback.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const json = async (p: string) => JSON.parse(await readFile(path.join(root, p), "utf8"));
const bible = StyleBibleSchema.parse(await json("core/storyboard/style-bible.example.json"));
const voice = VoiceAssetSchema.parse(await json("core/storyboard/voice-tokens.example.json"));
await loadStoryboardFonts(bible);
const metrics = createFontkitMetrics(bible);

let passed = 0;
const ok = (l: string) => { passed++; console.log(`   [PASSED] ${l}`); };

const toks = voice.tokens.filter((t) => t.index >= 0 && t.index <= 22);
const commit = (elements: unknown[]) => commitStoryboard({
  value: {
    version: "2.0", sceneId: "fb", voiceAssetId: "vo1", styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas,
    beat: { index: 1, startTokenId: toks[0].tokenId, endTokenId: toks[toks.length - 1].tokenId, vo: toks.map((t) => t.text).join(" ") },
    background: { color: "bg", pattern: "dots", driftPct: 2 }, elements,
  },
  bible, voice, metrics, alignmentSource: "heuristic",
});

// kasus nyata: chat-demo + judul panjang + caption "bar" pada kalimat panjang -> meluber
const choice = PatternChoiceSchema.parse({ pattern: "chat-demo", slots: {
  heading: { text: "Pasang balasan otomatis di WhatsApp", accent: ["otomatis"] },
  chat: { title: "Toko Kamu" },
  messages: [{ side: "in", text: "Kak, baju merah ready?", time: "10.01" }, { side: "out", text: "Ready kak, mau ukuran apa?", time: "10.02" }],
  button: "BALAS",
} });
const broken = commit(buildPattern(choice, { tokens: toks, captionMode: "bar" }));
assert.notEqual(broken.status, "PASS", "kasus uji harus benar-benar gagal dulu");
assert.ok(broken.reason === "RESOLVER_FAILED" || broken.reason === "LINT_FAILED", `alasan: ${broken.reason}`);
ok(`kasus gagal tereproduksi (${broken.reason})`);

const rungs = layoutFallbacks({ choice, noun: "balasan otomatis", tokens: toks, captionMode: "bar" });
assert.ok(rungs.length >= 2, `rung tersedia: ${rungs.map((r) => r.label).join(", ")}`);
const recovered = rungs.map((r) => ({ r, res: commit(r.elements) })).find((x) => x.res.status === "PASS");
assert.ok(recovered, `minimal satu rung lolos; hasil: ${rungs.map((r) => `${r.label}=${commit(r.elements).status}`).join(" | ")}`);
ok(`pulih otomatis lewat rung "${recovered!.r.label}"`);

// tanpa choice (pola gagal total) tetap punya jalan keluar
const noChoice = layoutFallbacks({ choice: null, noun: "balasan otomatis WhatsApp", tokens: toks, captionMode: "bar" });
assert.ok(noChoice.length >= 2 && noChoice.every((r) => r.pattern === "statement"));
assert.ok(noChoice.some((r) => commit(r.elements).status === "PASS"), "statement sederhana lolos");
ok("tanpa pola awal: statement sederhana lolos");

// judul/noun sangat panjang dipotong aman (tidak melempar)
const long = layoutFallbacks({ choice: null, noun: "satu dua tiga empat lima enam tujuh delapan sembilan sepuluh sebelas dua belas", tokens: toks, captionMode: "pages" });
assert.ok(long.length >= 1 && long.some((r) => commit(r.elements).status === "PASS"));
ok("noun sangat panjang dipotong aman");

console.log(`=== Semua ${passed} kelompok uji fallback layout lolos ===`);
process.exit(0);
