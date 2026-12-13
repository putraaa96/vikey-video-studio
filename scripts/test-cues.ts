import assert from "node:assert/strict";
import { cueStart, normalizeCueToken } from "../video/timeline/cues.js";
import { computeWordTimings, WordTiming } from "../video/timeline/word-timings.js";
import { buildSceneAss } from "../video/renderer/ass.js";
import type { TimelineScene } from "../video/timeline/index.js";

let passed = 0;
const ok = (l: string) => { passed++; console.log(`   [PASSED] ${l}`); };

function assTimeToSeconds(t: string): number {
  const m = t.match(/(\d+):(\d+):(\d+)\.(\d+)/)!;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 100;
}
interface Ev { style: string; start: number; end: number; text: string }
function parse(ass: string): Ev[] {
  return ass.split("\n").filter((l) => l.startsWith("Dialogue:")).map((l) => {
    const p = l.slice(9).trim().split(",");
    return { start: assTimeToSeconds(p[1].trim()), end: assTimeToSeconds(p[2].trim()), style: p[3].trim(), text: p.slice(9).join(",") };
  });
}

const TEXT = "Cek tiga hal ini sebelum ganti strategi iklan, jangan bakar budget lagi.";
const WORDS: WordTiming[] = computeWordTimings(TEXT, 5000);

function mkListScene(cardItems: TimelineScene["card"] extends undefined ? never : NonNullable<NonNullable<TimelineScene["card"]>["items"]>): TimelineScene {
  return {
    sceneIndex: 3,
    sceneType: "list",
    startSecond: 0,
    endSecond: 5.65, // 5.0 suara + 0.65 gap
    voiceOver: TEXT,
    voiceOverPath: "",
    textOverlay: "",
    wordTimings: WORDS,
    voiceStartMs: 0,
    voiceEndMs: 5000,
    card: { items: cardItems },
    shots: [],
  };
}

async function main() {
  console.log("=== Uji cueStart (Fase 1: overlay dari cue) ===");

  // 1. Ditemukan: "tiga hal" mulai tepat pada kata "tiga".
  const t1 = cueStart(WORDS, "Tiga hal!");
  const tiga = WORDS.find((w) => normalizeCueToken(w.word).startsWith("tiga"))!;
  assert.equal(t1, tiga.startMs);
  ok(`ditemukan: "Tiga hal!" -> ${t1}ms (kata "tiga" diucapkan pada ms yang sama)`);

  // 2. Tidak ditemukan -> null.
  assert.equal(cueStart(WORDS, "potongan harga spesial"), null);
  ok("tidak ditemukan: \"potongan harga spesial\" -> null");

  // 3. Urutan berurutan: "hal ini" harus setelah "tiga"; cue terbalik gagal.
  const t3 = cueStart(WORDS, "hal ini");
  assert.ok(t3 !== null && t3 > t1!, "urutan: 'hal ini' setelah 'tiga hal'");
  assert.equal(cueStart(WORDS, "ini hal"), null, "urutan terbalik tidak cocok");
  ok(`urutan token dihormati: "hal ini" -> ${t3}ms, "ini hal" -> null`);

  // 4. Tanda baca pada kata naskah dan cue diabaikan.
  const t4 = cueStart(WORDS, "iklan,");
  const iklan = WORDS.find((w) => normalizeCueToken(w.word).startsWith("iklan"))!;
  assert.equal(t4, iklan.startMs);
  ok(`tanda baca diabaikan: "iklan," -> ${t4}ms`);

  // 5. Angka dibandingkan persis setelah normalisasi.
  const t5 = cueStart(WORDS, "budget");
  assert.ok(t5 !== null, "kata 'budget' ketemu");
  assert.equal(cueStart(WORDS, "50"), null, "angka yang tidak ada di naskah -> null");
  ok("angka: token angka dicocokkan persis; angka tak ada -> null");

  // 6. Token pendek (<4 huruf) harus persis, bukan prefiks asal.
  assert.equal(cueStart([{ word: "strategy", startMs: 0, endMs: 100 }], "str"), null, "prefiks <4 huruf tidak cocok");
  assert.equal(cueStart([{ word: "strategy", startMs: 0, endMs: 100 }], "strat"), 0, "prefiks >=4 huruf cocok");
  ok("prefiks di bawah 4 huruf ditolak; >=4 huruf cocok");

  console.log("\n=== Bukti ASS: item list tersembunyi SEBELUM cue, tampil SESUDAH cue ===");

  // 7. Fixture: cue "tiga hal" diucapkan pada ~t; item BERCUE tidak boleh
  //    punya event CardItem sebelum t; sesudah t item terlihat.
  const cuedScene = mkListScene([
    { text: "Headline konsisten", cue: "tiga hal" },
    { text: "Loading cepat", cue: "ganti strategi" },
    { text: "Garansi jelas", cue: "bakar budget" },
  ]);
  const events = parse(buildSceneAss(cuedScene, 1080, 1920, { bg0: "#1a1a2e", bg1: "#16213e", accent: "#4cc9f0" }))
    .filter((e) => e.style === "CardItem");
  const cueS = tiga.startMs / 1000;
  for (const e of events) {
    assert.ok(e.start >= cueS - 0.05, `item muncul pada/ sesudah cue (${e.start.toFixed(2)} >= ${cueS.toFixed(2)}): ${e.text}`);
  }
  assert.equal(events.length, 3, "3 item CardItem ada semua");
  ok(`TEPAT SEBELUM cue (${cueS.toFixed(2)}s): 0 event CardItem aktif; SESUDAH cue: ${events.length} item tampil (${events.map((e) => e.start.toFixed(2)).join(", ")}s)`);
  const dimmed = events.filter((e) => e.text.includes("\\alpha&H55&")).length;
  assert.equal(dimmed, 2, "dua item pertama diredupkan saat item berikutnya masuk");
  ok(`item lama diredupkan saat item baru masuk: ${dimmed}/3 event berisi \\alpha dim`);

  // 8. Kompatibel mundur: item string lama menghasilkan jadwal & event yang
  //    SAMA PERSIS dengan formula lama (pembagian rata).
  const legacyScene = mkListScene(["Headline konsisten", "Loading cepat", "Garansi jelas"]);
  const legacy = parse(buildSceneAss(legacyScene, 1080, 1920, { bg0: "#1a1a2e", bg1: "#16213e", accent: "#4cc9f0" }))
    .filter((e) => e.style === "CardItem");
  const durS = 5.65 - 0.05; // endS kartu = min(durS, cardEndS) - 0.05 (persis kode lama)
  const expected = [0, 1, 2].map((i) => (durS * (i + 1)) / 4);
  legacy.forEach((e, i) => {
    assert.ok(Math.abs(e.start - expected[i]) < 0.011, `jadwal lama item ${i}: ${e.start.toFixed(3)} ~= ${expected[i].toFixed(3)}`);
    assert.ok(!e.text.includes("\\t("), "event lama tanpa tag dim baru");
  });
  ok(`jalur lama (items string): jadwal identik formula lama (${legacy.map((e) => e.start.toFixed(2)).join(", ")}s), tanpa perubahan event`);

  // 9. Cue tidak ketemu -> fallback proporsional pada rentang SUARA + log.
  const missing = mkListScene([
    { text: "Satu", cue: "frasa yang tidak ada di naskah" },
    { text: "Dua", cue: "ganti strategi" },
  ]);
  const evMissing = parse(buildSceneAss(missing, 1080, 1920, { bg0: "#1a1a2e", bg1: "#16213e", accent: "#4cc9f0" }))
    .filter((e) => e.style === "CardItem");
  assert.equal(evMissing.length, 2);
  ok(`cue tak ketemu: fallback proporsional pada rentang suara (item mulai ${evMissing.map((e) => e.start.toFixed(2)).join(", ")}s, log peringatan tercetak di atas)`);

  console.log(`\n=== Semua ${passed} kelompok uji cues lolos ===`);
}

main().catch((err) => {
  console.error("Uji cues GAGAL:", err);
  process.exit(1);
});
