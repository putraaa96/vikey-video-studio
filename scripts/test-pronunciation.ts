/** Kamus ucapan (AI → "ei ai", Ads → "ed", ROAS → "ro-as") + alignment terhadap bentuk ucapan — tes offline. */
import { normalizeForSpeech, pronunciationFingerprintFor } from "../video/voice-engine/normalize.js";
import { mapScriptToSpokenAsr } from "../video/timeline/aligner.js";

let failed = 0;
const ok = (c: boolean, n: string, x = "") => { console.log(`${c ? "ok  " : "FAIL"} ${n}${x ? " — " + x : ""}`); if (!c) failed++; };

const s = normalizeForSpeech("Pakai AI untuk Ads Manager dan pantau ROAS tiap hari.");
ok(s === "Pakai ei ai untuk ed Manager dan pantau ro-as tiap hari.", "singkatan diganti ejaan lisan", s);
ok(normalizeForSpeech("Pakai kain sutra dari Bali") === "Pakai kain sutra dari Bali", "kata Indonesia berisi 'ai' tidak tersentuh");
ok(normalizeForSpeech("ads, AI. ROAS!") === "ed, ei ai. ro-as!", "huruf kecil + tanda baca");
ok(pronunciationFingerprintFor("Halo dunia") === "", "tanpa istilah → sidik jari kosong (cache scene tidak berubah)");
ok(pronunciationFingerprintFor("Pakai AI dan Ads").includes("ai=ei ai") && pronunciationFingerprintFor("Pakai AI dan Ads").includes("ads=ed"), "sidik jari memuat entri yang relevan saja");

// Alignment: ASR mendengar "ei ai" untuk "AI" dan "ed" untuk "Ads" → kata naskah tetap bertimestamp dari ucapan
const script = ["Pakai", "AI", "untuk", "Ads", "Manager"];
const asr = [
  { word: "Pakai", startMs: 0, endMs: 300 }, { word: "ei", startMs: 300, endMs: 480 }, { word: "ai", startMs: 480, endMs: 700 },
  { word: "untuk", startMs: 700, endMs: 1000 }, { word: "ed", startMs: 1000, endMs: 1250 }, { word: "Manager", startMs: 1250, endMs: 1800 },
];
const r = mapScriptToSpokenAsr(script, asr);
ok(r.coverage === 1 && r.words.every((w) => w.matched), "semua kata naskah terpetakan langsung (cakupan 100%)", `cakupan ${r.coverage}`);
ok(r.words[1].startMs === 300 && r.words[1].endMs === 700, "'AI' mencakup dua token ucapan (300–700 ms)", `${r.words[1].startMs}-${r.words[1].endMs}`);
ok(r.words[3].startMs === 1000 && r.words[3].endMs === 1250, "'Ads' = token 'ed' (1000–1250 ms)");
const withNumber = mapScriptToSpokenAsr(["Naik", "50%", "dalam", "seminggu"], [
  { word: "Naik", startMs: 0, endMs: 300 }, { word: "lima", startMs: 300, endMs: 500 }, { word: "puluh", startMs: 500, endMs: 800 }, { word: "persen", startMs: 800, endMs: 1200 },
  { word: "dalam", startMs: 1200, endMs: 1500 }, { word: "seminggu", startMs: 1500, endMs: 2100 },
]);
ok(withNumber.coverage === 1 && withNumber.words[1].startMs === 300 && withNumber.words[1].endMs === 1200, "'50%' = 'lima puluh persen' (sebelumnya hanya diinterpolasi)");
// "Rp50 ribu" diucapkan "lima puluh ribu rupiah": karaoke harus tetap sinkron per kata naskah
const rupiahScript = ["Habis", "Rp50", "ribu", "sehari"];
const rupiahAsr = [
  { word: "Habis", startMs: 0, endMs: 300 }, { word: "lima", startMs: 300, endMs: 500 }, { word: "puluh", startMs: 500, endMs: 800 },
  { word: "ribu", startMs: 800, endMs: 1000 }, { word: "rupiah", startMs: 1000, endMs: 1400 }, { word: "sehari", startMs: 1400, endMs: 1900 },
];
const rp = mapScriptToSpokenAsr(rupiahScript, rupiahAsr);
ok(rp.coverage === 1 && rp.words.every((w) => w.matched), "'Rp50 ribu' terpetakan penuh ke 'lima puluh ribu rupiah'", `cakupan ${rp.coverage}`);
ok(rp.words[1].startMs === 300 && rp.words[1].endMs === 800, "'Rp50' = 'lima puluh' (300–800 ms)", `${rp.words[1].startMs}-${rp.words[1].endMs}`);
ok(rp.words[2].startMs === 800 && rp.words[2].endMs === 1400, "'ribu' = 'ribu rupiah' (800–1400 ms)", `${rp.words[2].startMs}-${rp.words[2].endMs}`);
console.log(failed ? `\n${failed} GAGAL` : "\nsemua lulus");
process.exit(failed ? 1 : 0);

/* ASR menulis istilah sebagaimana naskah ("AI", "Ads") padahal diucapkan "ei ai"/"ed": tetap cocok */
{
  const asrWritten = [
    { word: "Pakai", startMs: 0, endMs: 440 }, { word: "AI", startMs: 440, endMs: 920 }, { word: "untuk", startMs: 920, endMs: 1440 },
    { word: "di", startMs: 1440, endMs: 1600 }, { word: "Ads", startMs: 1600, endMs: 2000 }, { word: "Manager,", startMs: 2000, endMs: 2500 },
    { word: "pantau", startMs: 2600, endMs: 3000 }, { word: "ROAS", startMs: 3000, endMs: 3600 },
  ];
  const r2 = mapScriptToSpokenAsr(["Pakai", "AI", "untuk", "di", "Ads", "Manager,", "pantau", "ROAS"], asrWritten);
  const allMatched = r2.words.every((w) => w.matched);
  const hardcoded = r2.words[1].startMs === 440 && r2.words[1].endMs === 920 && r2.words[4].startMs === 1600 && r2.words[7].endMs === 3600;
  if (!allMatched || r2.coverage !== 1 || !hardcoded) { console.error("FAIL ASR bentuk tulisan tidak cocok", JSON.stringify(r2)); process.exit(1); }
  console.log("ok   ASR yang menulis 'AI'/'Ads'/'ROAS' tetap terpetakan penuh (cakupan 100%)");
}
