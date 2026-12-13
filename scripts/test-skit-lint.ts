import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assertSkitRules, createSkitRetryFeedback, wordBudget, lintSkit, skitToBeats, estimateSeconds, lintDirection, applyDirection, cleanPoster, SKIT_PATTERNS, BUDGET_SCRIPT, BUDGET_DIRECTION, ARTIS_SCRIPT, FOTOGRAFER_SCRIPT, RAPAT_SCRIPT, type SkitDirection } from "../agents/skit/index.js";
import { SkitScriptSchema, type SkitScript } from "../agents/skit/schema.js";
import { budget as approvedBudgetBeats } from "../remotion/src/skit/scripts/budget.js";
import { CreateVideoRequestSchema } from "../core/validator/schemas.js";
import { SkitJobInputSchema } from "../core/skit/input.js";
import { ttsText } from "../core/skit/voice.js";

// Naskah acuan "Budget" (docs/skit-studio-aturan-naskah.md §4) harus lolos bersih.
const budget: SkitScript = SkitScriptSchema.parse(BUDGET_SCRIPT);
assert.deepEqual(lintSkit(budget), [], "naskah acuan Budget harus lolos tanpa catatan");
const secs = estimateSeconds(budget);
assert.ok(secs > 20 && secs < 35, `perkiraan durasi Budget masuk akal (${secs.toFixed(1)} dtk)`);

// Versi "nggak nyambung" (benang hilang di tengah, Panda menjelaskan, digit, merek).
const bad: SkitScript = {
  pattern: 3,
  thread: "lima puluh ribu",
  punchlineLink: "kembalian",
  lines: [
    { speaker: "panda", role: "tanya", text: "Pak, budget iklannya?" },
    { speaker: "bos", role: "eskalasi", text: "Lima puluh ribu." },
    { speaker: "bos", role: "solusi", text: "Sekalian endorse artis ya, biar viral di TikTok!" },
    { speaker: "bos", role: "solusi", text: "Ponakan saya kenal artisnya." },
    { speaker: "panda", role: "keberatan", text: "Itu persis seperti yang Bapak minta!" },
    { speaker: "bos", role: "punchline", text: "Target 1000 pembeli, kembaliannya jangan lupa." },
    { speaker: "panda", role: "keberatan", text: "Siap." },
  ],
};
const issues = lintSkit(bad);
const expect = (needle: string) => assert.ok(issues.some((i) => i.includes(needle)), `harus menandai: ${needle}\n${issues.join("\n")}`);
expect("hook dari Bos");
expect("tag");
expect("jeda");
expect("tiga eskalasi");
expect("menjelaskan lelucon");
expect("merek");
expect("digit");
expect("tidak pernah marah");
expect("lebih dari dua baris beruntun");

// Punchline yang mengulang baris Bos sebelumnya ditolak (kasus nyata dari model: "jangan dihitung").
const repeat: SkitScript = {
  ...budget,
  lines: budget.lines.map((l, i) => (i === 12 ? { ...l, text: "Makanya kontennya harus viral, biar nggak bayar." } : l)),
};
assert.ok(lintSkit(repeat).some((i) => i.includes("Punchline mengulang baris 7")), "punchline berulang harus ditandai");

// Konversi ke beat: jumlah sama, punchline snap, jeda bidikan wajah, tag dua tokoh + trombon.
const beats = skitToBeats(budget);
assert.equal(beats.length, budget.lines.length);
assert.equal(beats[12].move, "snap");
assert.equal(beats[11].camera, "wajah");
assert.equal(beats[11].text, undefined);
assert.equal(beats[13].camera, "dua");
assert.deepEqual(beats[13].sfx, [{ name: "trombone", at: 0.2 }]);
assert.equal(beats[0].camera, "dua");

// Sutradara: arahan acuan lolos bersih dan menghasilkan bidikan yang disetujui (budget.ts).
assert.deepEqual(lintDirection(budget, BUDGET_DIRECTION), [], "arahan acuan Budget harus lolos");
const directed = applyDirection(budget, BUDGET_DIRECTION);
const visual = (b: (typeof directed)[number]) => ({
  shot: b.shot, expression: b.expression, camera: b.camera, move: b.move, listener: b.listenerExpression, prop: b.prop, text: b.text, delay: b.speechDelay,
});
assert.deepEqual(directed.map(visual), approvedBudgetBeats.map(visual), "arahan acuan = bidikan budget.ts");
assert.deepEqual(directed[13].sfx, [{ name: "trombone", at: 0.2 }]);

// Arahan buruk: setiap aturan bidikan tertangkap.
const shots = BUDGET_DIRECTION.shots;
const badDir: SkitDirection = {
  setting: "kantor",
  shots: shots.map((s, i) => {
    if (i === 0) return { ...s, camera: "dekat", listener: "none" }; // pembuka bukan "dua"
    if (i === 2) return { ...s, expression: "datar" }; // ekspresi Panda pada Bos
    if (i === 3) return { ...s, expression: "tertidur" }; // tidur sambil bicara
    if (i === 4) return { ...s, move: "snap" }; // snap bukan di punchline
    if (i === 5) return { ...s, listener: "bangga" }; // listener tanpa "dua"
    if (i === 8) return { ...s, prop: "uang" }; // uang tanpa menyebut uang ("Ya udah, pakai artis.")
    if (i === 12) return { ...s, expression: "kaget" }; // punchline kaget
    if (i === 13) return { ...s, sfx: "ding" }; // sfx di tag
    return s;
  }),
};
const dIssues = lintDirection(budget, badDir);
const expectD = (needle: string) => assert.ok(dIssues.some((i) => i.includes(needle)), `arahan harus menandai: ${needle}\n${dIssues.join("\n")}`);
expectD("Baris 1 harus bidikan");
expectD("bukan milik bos");
expectD("tertidur");
expectD('"snap" hanya untuk baris punchline');
expectD('"listener" hanya untuk bidikan');
expectD('properti "uang"');
expectD("punchline diucapkan dengan yakin");
expectD("trombon");
expectD("tepat satu");
assert.ok(lintDirection(budget, { ...BUDGET_DIRECTION, shots: shots.slice(1) })[0].includes("Jumlah"), "jumlah shots harus sama dengan baris");

// Job SKIT di API: jobType SKIT wajib membawa skit; pola harus ada di bank.
const okReq = CreateVideoRequestSchema.safeParse({ title: "x", jobType: "SKIT", skit: { patternId: 15, premise: " lembur " } });
assert.ok(okReq.success && okReq.data.jobType === "SKIT" && okReq.data.skit?.premise === "lembur");
assert.equal(CreateVideoRequestSchema.safeParse({ title: "x", jobType: "SKIT" }).success, false, "SKIT tanpa skit ditolak");
assert.equal(CreateVideoRequestSchema.parse({ title: "x" }).jobType, "STANDARD", "default jalur lama");
assert.equal(SkitJobInputSchema.safeParse({ patternId: 99 }).success, false, "pola tak dikenal ditolak");
assert.equal(SkitJobInputSchema.safeParse({ patternId: 3 }).success, true);
assert.equal(ttsText("...Siap, Pak."), "Siap Pak.");

// Teladan 2 di prompt v3 harus lolos aturannya sendiri; naskah tanpa logika/teknik ditolak.
for (const [name, s] of Object.entries({ ARTIS_SCRIPT, FOTOGRAFER_SCRIPT, RAPAT_SCRIPT })) assert.deepEqual(lintSkit(s), [], `teladan v4 ${name} harus lolos`);
// Teladan di prompt v4 = fixture (lolos lint), kata per kata.
const promptV4 = readFileSync(new URL("../config/prompts/skit.v4.txt", import.meta.url), "utf8");
for (const s of [ARTIS_SCRIPT, FOTOGRAFER_SCRIPT, RAPAT_SCRIPT]) for (const l of s.lines) assert.ok(promptV4.includes(JSON.stringify(l.text)), `teladan prompt v4 harus memuat ${l.text}`);
// Gaya kartun v3 (dinilai garing): pengakuan panjang + tanpa "..." dari Panda → ditolak.
const cartoon = lintSkit({
  ...ARTIS_SCRIPT,
  lines: ARTIS_SCRIPT.lines.map((l) =>
    l.role === "eskalasi" && l.speaker === "bos" ? { ...l, text: "Tulis pagar fyp-nya di chat ke semua kontak jam sebelas." } : l.speaker === "panda" && l.role === "tanya" ? { ...l, text: l.text.replace(/^\.\.\./, "") } : l,
  ),
});
assert.ok(cartoon.some((i) => i.includes("pengakuan Bos")) && cartoon.some((i) => i.includes('diawali "..."')), cartoon.join("\n"));
const noGame = lintSkit({ ...budget, game: undefined, punchTechnique: "lucu" });
assert.ok(noGame.some((i) => i.includes('"game"')) && noGame.some((i) => i.includes('"punchTechnique"')));
const chatty = lintSkit({ ...budget, lines: budget.lines.map((l, i) => (i === 1 ? { ...l, text: "Siap Pak, tapi kalau budget segitu kita mau iklan di mana ya Pak?" } : i === 12 ? { ...l, text: "Sama kembaliannya jangan lupa ya, kan itu uang perusahaan juga, wkwk." } : l)) });
assert.ok(chatty.some((i) => i.includes("Panda 13 kata")), chatty.join("\n"));
assert.ok(chatty.some((i) => i.includes("Punchline 11 kata")) && chatty.some((i) => i.includes('"wkwk"')), chatty.join("\n"));

// Umpan balik percobaan ulang: membawa naskah yang ditolak + masalah kumulatif.
const fb = createSkitRetryFeedback();
const errOf = (s: SkitScript) => {
  try {
    assertSkitRules(s, { patternId: 3 });
  } catch (e) {
    return e;
  }
  throw new Error("harus ditolak");
};
const first = fb(errOf(repeat), 1);
assert.ok(first.includes('"thread":"lima puluh ribu"') && first.includes("Punchline mengulang") && first.includes("EDIT naskah"), first);
const longer: SkitScript = { ...budget, lines: budget.lines.map((l) => (l.text ? { ...l, text: `${l.text} Ya, betul sekali begitu ya Pak.` } : l)) };
const second = fb(errOf(longer), 2);
assert.ok(second.includes("Perkiraan durasi") && second.includes("kata total; targetkan"), second);
assert.ok(second.includes("JANGAN muncul lagi") && second.includes("Punchline mengulang"), "masalah percobaan 1 ikut diingatkan");
assert.ok(lintSkit(budget).length === 0 && wordBudget(15, 35).maxWords >= 54, "anggaran kata memuat naskah acuan");

// Prompt v5: semua teladan JSON di prompt lolos lint ketat (hook memuat benang + POV), kata per kata.
const promptV5 = readFileSync(new URL("../config/prompts/skit.v5.txt", import.meta.url), "utf8");
const v5Examples: string[] = [];
{
  let cur: string[] | null = null;
  for (const l of promptV5.split("\n")) {
    if (!cur && l.startsWith('{"pattern":') && !l.includes("{{")) cur = [];
    if (cur) {
      cur.push(l);
      if (l.endsWith("]}")) {
        v5Examples.push(cur.join("\n"));
        cur = null;
      }
    }
  }
}
assert.equal(v5Examples.length, 3, "prompt v5 memuat tiga teladan");
for (const raw of v5Examples) {
  const ex = SkitScriptSchema.parse(JSON.parse(raw));
  assert.deepEqual(lintSkit(ex, { requirePov: true }), [], `teladan v5 (${ex.thread}) harus lolos lint ketat`);
  assert.ok(cleanPoster(ex.poster), `poster teladan ${ex.thread} valid`);
}
// Hook lemah (benang baru di baris ketiga) dan POV hilang/kepanjangan ditolak pada mode ketat.
const strict = lintSkit({ ...budget, pov: undefined }, { requirePov: true });
assert.ok(strict.some((i) => i.includes("Hook harus memuat benang")), strict.join("\n"));
assert.ok(strict.some((i) => i.includes('"pov" wajib')), strict.join("\n"));
assert.ok(lintSkit({ ...budget, pov: "POV: bosmu minta seribu pembeli dengan modal sangat sedikit sekali" }, { requirePov: true }).some((i) => i.includes("POV ")), "POV kepanjangan ditandai");
assert.ok(lintSkit({ ...budget, pov: "POV: kembaliannya jangan lupa" }, { requirePov: true }).some((i) => i.includes("membocorkan")), "POV yang membocorkan punchline ditandai");
assert.deepEqual(lintSkit({ ...budget, pov: "POV: kembaliannya endorse artis" }), [], "mode lama tidak mewajibkan POV");
// Poster: huruf besar, maks 3 kata / 18 huruf, selain itu dibuang (bukan menolak naskah).
assert.equal(cleanPoster(" budget 50rb "), "BUDGET 50RB");
assert.equal(cleanPoster("satu dua tiga empat"), undefined);
assert.equal(cleanPoster("PROFESIONALISME BERLEBIHAN"), undefined);
assert.equal(cleanPoster(""), undefined);
assert.equal(cleanPoster(undefined), undefined);
// Bank pola 50: id berurutan 1–50, tanpa merek nyata di bahan.
assert.deepEqual(SKIT_PATTERNS.map((x) => x.id), Array.from({ length: 50 }, (_, i) => i + 1));
for (const x of SKIT_PATTERNS) assert.ok(!/tiktok|instagram|whatsapp|youtube|shopee/i.test(x.example), `pola ${x.id} menyebut merek`);
assert.equal(SkitJobInputSchema.safeParse({ patternId: 50 }).success, true);

console.log(`skit lint: PASS (acuan bersih, ${issues.length} pelanggaran naskah + ${dIssues.length} pelanggaran arahan terdeteksi, ${beats.length} beat)`);
