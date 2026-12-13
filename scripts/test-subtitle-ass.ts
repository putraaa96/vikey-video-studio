import assert from "node:assert/strict";
import { buildSceneAss, groupKaraokeWords } from "../video/renderer/ass.js";
import { computeWordTimings } from "../video/timeline/word-timings.js";
import type { TimelineScene } from "../video/timeline/index.js";

const W = 1080, H = 1920;
const PAL = { bg0: "#1a1a2e", bg1: "#16213e", accent: "#4cc9f0" };
let passed = 0;
const ok = (l: string) => { passed++; console.log(`   [PASSED] ${l}`); };

function assTimeToSeconds(t: string): number {
  const m = t.match(/(\d+):(\d+):(\d+)\.(\d+)/)!;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 100;
}

interface Ev { style: string; start: number; end: number; text: string; layer: string }
function parse(ass: string): Ev[] {
  return ass.split("\n").filter((l) => l.startsWith("Dialogue:")).map((l) => {
    const p = l.slice(9).trim().split(",");
    return { layer: p[0].trim(), start: assTimeToSeconds(p[1].trim()), end: assTimeToSeconds(p[2].trim()), style: p[3].trim(), text: p.slice(9).join(",") };
  });
}

function mkScene(i: number, type: TimelineScene["sceneType"], text: string, durS: number, extra: Partial<TimelineScene> = {}): TimelineScene {
  return {
    sceneIndex: i, sceneType: type, startSecond: 0, endSecond: durS,
    voiceOver: text, voiceOverPath: "", textOverlay: i === 0 ? "STOP BAKAR BUDGET" : "",
    wordTimings: computeWordTimings(text, durS * 1000),
    shots: [], ...extra,
  };
}

async function main() {
  console.log("=== Uji Regresi .ass (posisi, overlap, hook, durasi) ===");
  const scenes: TimelineScene[] = [
    mkScene(0, "broll", "CTR iklan tembus 5%, tapi penjualan nol besar? Stop bakar budget.", 5.4),
    mkScene(1, "textcard", "Klik penasaran bukan berarti niat beli produkmu.", 9.2, { card: { text: "Klik Penasaran Bukan Berarti Beli" } }),
    mkScene(2, "stat", "Lima persen klik tidak berarti lima persen pembeli.", 4.6, { card: { big: "5%", label: "klik bukan pembeli" } }),
    mkScene(3, "list", "Cek tiga hal ini sebelum ganti strategi iklan.", 4.2, { card: { items: ["Headline konsisten", "Loading cepat", "Garansi jelas"] } }),
    mkScene(4, "textcard", "Audit funnel iklanmu sekarang juga.", 3.2, { card: { text: "Audit funnel sekarang" } }),
  ];
  const all = scenes.map((s) => parse(buildSceneAss(s, W, H, PAL)));

  // (i) Tidak ada overlap antar event Karaoke (dalam scene).
  let overlaps = 0;
  for (const evs of all) {
    const k = evs.filter((e) => e.style === "Karaoke").sort((a, b) => a.start - b.start);
    for (let i = 1; i < k.length; i++) if (k[i].start < k[i - 1].end) overlaps++;
  }
  assert.equal(overlaps, 0);
  ok("(i) 0 overlap waktu antar event Karaoke di semua scene fixture");

  // (ii) Semua event Karaoke punya Y >= 65% tinggi (pos eksplisit).
  let karaTotal = 0, lowY = 0;
  for (const evs of all) {
    for (const e of evs.filter((x) => x.style === "Karaoke")) {
      karaTotal++;
      const m = e.text.match(/\\pos\(540,\s*(\d+)\)/);
      assert.ok(m, "event karaoke wajib punya \\pos eksplisit");
      if (Number(m[1]) < 0.65 * H) lowY++;
    }
  }
  assert.equal(lowY, 0);
  ok(`(ii) ${karaTotal} event karaoke semuanya diposisikan di Y >= 65% (${Math.round(0.65 * H)}px) via \\pos`);

  // (iii) Hook title: hanya scene 0, hanya < 3.0s, style terpisah dari Karaoke.
  const scene0 = all[0];
  const hooks = scene0.filter((e) => e.style === "HookTitle");
  assert.equal(hooks.length, 1);
  assert.ok(hooks[0].start === 0 && hooks[0].end <= 3.0, "hook hanya di 3 detik pertama");
  assert.ok(hooks[0].layer === "2", "hook di layer lebih tinggi");
  for (const evs of all.slice(1)) assert.equal(evs.filter((e) => e.style === "HookTitle").length, 0);
  ok("(iii) hook title hanya scene 0, <= 3.0s, style HookTitle terpisah, layer 2");

  // (iv) Tidak ada event durasi <= 0.
  let bad = 0;
  for (const evs of all) for (const e of evs) if (!(e.end > e.start)) bad++;
  assert.equal(bad, 0);
  ok("(iv) 0 event dengan durasi <= 0");

  // (v) Input timing BERTUMPUK (dibuat artifaktual) digabung jadi SATU event
  //     karaoke - tidak ada dua baris berdampingan/bergeser.
  const words = "a b c d e f g h".split(" ");
  const overlapTimings = words.map((w, i) => ({ word: w, startMs: i * 300, endMs: i * 300 + 500 })); // overlap 200ms
  const overlapScene = mkScene(1, "textcard", words.join(" "), 2.6, { wordTimings: overlapTimings });
  const evs2 = parse(buildSceneAss(overlapScene, W, H, PAL)).filter((e) => e.style === "Karaoke");
  const sorted = [...evs2].sort((a, b) => a.start - b.start);
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i].start >= sorted[i - 1].end, "clamp overlap");
  ok("(v) timing bertumpuk -> di-clamp/gabung, tetap tanpa overlap");

  // (vi) groupKaraokeWords: dasar grup 3-5 kata.
  const g = groupKaraokeWords(computeWordTimings("satu dua tiga empat lima enam tujuh delapan sembilan sepuluh", 5000));
  assert.ok(g.length >= 2 && g.every((x) => x.length <= 5));
  ok(`(vi) pengelompokan karaoke 3-5 kata (${g.map((x) => x.length).join(", ")})`);

  // (vii) Hook pada scene 0 bertype kartu: dipersingkat & kartu ditunda.
  const hookCardScene = mkScene(0, "textcard", "CTR tinggi kok tapi penjualan nol.", 6.0, { card: { text: "CTR tinggi penjualan nol" } });
  const hc = parse(buildSceneAss(hookCardScene, W, H, PAL));
  const hook = hc.find((e) => e.style === "HookTitle")!;
  const cardText = hc.find((e) => e.style === "CardText")!;
  assert.ok(hook.end <= 1.6 + 0.01, "hook dipersingkat saat bentrok kartu");
  assert.ok(cardText.start >= hook.end, "kartu mulai SETELAH hook selesai");
  ok(`(vii) hook+card di scene 0: hook ${hook.end.toFixed(2)}s, card mulai ${cardText.start.toFixed(2)}s (tidak bersamaan)`);

  console.log(`\n=== Semua ${passed} kelompok uji regresi .ass lolos ===`);
}

main().catch((err) => {
  console.error("Uji regresi .ass GAGAL:", err);
  process.exit(1);
});
