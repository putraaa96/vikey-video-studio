/** Kursor+klik (fungsi murni), pemeriksaan keamanan SVG, dan peringatan reading hold — tes offline. */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { cursorAt, CURSOR_APPROACH_MS, CURSOR_RIPPLE_MS } from "../core/storyboard/cursor.js";
import { svgSafetyIssues } from "../core/assets/svg-safety.js";
import { addScreenAsset } from "../core/assets/screens.js";
import { readingHoldNeededMs } from "../core/storyboard/lint.js";
import { StyleBibleSchema, VoiceAssetSchema } from "../core/storyboard/schema.js";
import { commitStoryboard } from "../core/storyboard/commit.js";
import { createFontkitMetrics, loadStoryboardFonts } from "../core/storyboard/font-metrics.js";
import { PatternChoiceSchema, buildPattern } from "../core/storyboard/patterns.js";

let failed = 0;
const ok = (c: boolean, n: string, x = "") => { console.log(`${c ? "ok  " : "FAIL"} ${n}${x ? " — " + x : ""}`); if (!c) failed++; };

/* ── kursor ── */
{
  const asset = { w: 1000, h: 600 };
  const T = [{ atMs: 2000, x: 200, y: 100 }, { atMs: 4000, x: 800, y: 400 }];
  ok(cursorAt(0, T, asset) === null && cursorAt(1000, T, asset) === null, "kursor tersembunyi sebelum cue pertama");
  const a = cursorAt(2000, T, asset)!;
  ok(a.x === 200 && a.y === 100 && a.opacity === 1, "tiba tepat di sasaran pada token cue", `${a.x},${a.y}`);
  ok(a.ripple === 0 && cursorAt(2000 + CURSOR_RIPPLE_MS - 1, T, asset)!.ripple! > 0.99 && cursorAt(2000 + CURSOR_RIPPLE_MS, T, asset)!.ripple === null, "gelombang klik hanya dalam jendelanya");
  const mid = cursorAt(4000 - CURSOR_APPROACH_MS / 2, T, asset)!;
  ok(mid.x > 200 && mid.x < 800, "bergerak di antara dua sasaran", mid.x.toFixed(1));
  const hold = cursorAt(3000, T, asset)!;
  ok(hold.x === 200 && hold.y === 100, "diam di sasaran sebelum bergerak lagi");
  const pre = cursorAt(2000 - CURSOR_APPROACH_MS, T, asset)!;
  ok(pre.x > 200, "masuk dari samping (bukan teleport)", pre.x.toFixed(1));
  const s = cursorAt(0, T, asset, true)!;
  ok(s.x === 800 && s.y === 400 && s.ripple === null, "pose akhir (still) di sasaran terakhir");
  ok(JSON.stringify(cursorAt(3333, T, asset)) === JSON.stringify(cursorAt(3333, T, asset)), "deterministik");
  const close = cursorAt(2050, [{ atMs: 2000, x: 1, y: 1 }, { atMs: 2100, x: 500, y: 500 }], asset)!;
  ok(Number.isFinite(close.x) && close.x <= 500, "dua cue berdekatan tidak menghasilkan NaN/lompat");
}

/* ── keamanan SVG ── */
{
  const good = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><defs><linearGradient id="g"/></defs><rect fill="url(#g)" width="100" height="50"/><image href="data:image/png;base64,AAAA"/></svg>`;
  ok(svgSafetyIssues(good).length === 0, "SVG wajar lolos (gradien, data:image)");
  const bads: Array<[string, string]> = [
    ["script", `<svg viewBox="0 0 1 1"><script>alert(1)</script></svg>`],
    ["onload", `<svg viewBox="0 0 1 1" onload="alert(1)"></svg>`],
    ["foreignObject", `<svg viewBox="0 0 1 1"><foreignObject><div/></foreignObject></svg>`],
    ["href luar", `<svg viewBox="0 0 1 1"><image href="https://evil.example/x.png"/></svg>`],
    ["xlink luar", `<svg viewBox="0 0 1 1"><use xlink:href="http://evil.example/a.svg#x"/></svg>`],
    ["url() luar", `<svg viewBox="0 0 1 1"><rect style="fill:url(https://evil.example/p)"/></svg>`],
    ["javascript:", `<svg viewBox="0 0 1 1"><a href="javascript:alert(1)"><rect/></a></svg>`],
    ["entity", `<!DOCTYPE svg [<!ENTITY x "y">]><svg viewBox="0 0 1 1"></svg>`],
    ["@import", `<svg viewBox="0 0 1 1"><style>@import url(//evil.example/a.css);</style></svg>`],
    ["bukan svg", `<html></html>`],
  ];
  for (const [n, s] of bads) ok(svgSafetyIssues(s).length > 0, `SVG berbahaya ditolak: ${n}`);
  const dir = await mkdtemp(path.join(tmpdir(), "svg-"));
  try {
    let rejected = "";
    try { await addScreenAsset({ id: "jahat", title: "x", tags: ["uji"], data: Buffer.from(bads[0][1]), ext: ".svg" }, dir); } catch (e) { rejected = (e as Error).message; }
    ok(rejected.startsWith("SVG ditolak"), "addScreenAsset menolak SVG berskrip", rejected);
    const a = await addScreenAsset({ id: "bersih", title: "x", tags: ["uji"], data: Buffer.from(good), ext: ".svg" }, dir);
    ok(a.width === 100 && a.height === 50, "SVG bersih diterima");
  } finally { await rm(dir, { recursive: true, force: true }); }
}

/* ── reading hold ── */
{
  ok(readingHoldNeededMs(1) === 730 && readingHoldNeededMs(4) === 1420 && readingHoldNeededMs(40) === 2600, "kebutuhan waktu baca: 500ms + 230ms/kata (maks 2,6 dtk)");
  const root = process.cwd();
  const bible = StyleBibleSchema.parse(JSON.parse(await readFile(path.join(root, "core/storyboard/style-bible.example.json"), "utf8")));
  await loadStoryboardFonts(bible);
  const metrics = createFontkitMetrics(bible);
  const vo = "Satu dua tiga empat lima enam tujuh delapan sembilan sepuluh.";
  const toks = vo.split(" ").map((w, i) => ({ tokenId: `vo0:t${i}`, index: i, text: w, startMs: i * 350, endMs: i * 350 + 300 }));
  const voice = VoiceAssetSchema.parse({ voiceAssetId: "vo0", tokens: toks });
  const choice = PatternChoiceSchema.parse({ pattern: "statement", slots: { heading: { text: "Judul yang cukup panjang untuk dibaca", accent: [] }, card: { title: "Ringkas", mono: [] } } });
  const run = (headingAt: string) => {
    const els = buildPattern(choice, { tokens: toks, captionMode: "bar", assets: {} }) as Array<Record<string, any>>;
    const h = els.find((e) => e.type === "heading")!;
    h.enter = { ...h.enter, at: { tokenId: headingAt, offsetMs: 0 } };
    return commitStoryboard({
      value: { version: "2.0", sceneId: "s-1", voiceAssetId: "vo0", styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas, beat: { index: 1, startTokenId: toks[0].tokenId, endTokenId: toks[toks.length - 1].tokenId, vo }, background: { color: "bg", pattern: "dots", driftPct: 2 }, elements: els },
      bible, voice, metrics, alignmentSource: "whisper", assets: {},
    });
  };
  const early = run("vo0:t0"), late = run("vo0:t9");
  const readWarn = (r: ReturnType<typeof run>) => r.issues.filter((i) => i.level === "warn" && /terbaca/.test(i.message));
  ok(readWarn(early).length === 0, "judul muncul di awal beat: tanpa peringatan", readWarn(early).map((i) => i.message).join("; "));
  ok(readWarn(late).length === 1 && late.status === "PASS", "judul muncul di kata terakhir: peringatan saja (bukan galat)", readWarn(late).map((i) => i.message).join("; "));
}

/* ── penempatan label callout ── */
{
  const { chooseCalloutSide, positionCallout, calloutLabelSize } = await import("../core/storyboard/callout-place.js");
  const vp = { w: 1000, h: 600 };
  const label = calloutLabelSize("Anggaran harian");
  ok(label.w > 200 && label.h === 54, "ukuran label diperkirakan dari panjang teks", `${label.w}x${label.h}`);
  const mid = { x: 300, y: 300, w: 300, h: 80 };
  ok(chooseCalloutSide(mid, label, vp, []) === 0, "tanpa halangan: atas-kiri (perilaku lama)");
  // region lain tepat di atas sorotan → label pindah ke bawah
  const above = { x: 290, y: 230, w: 340, h: 60 };
  ok(chooseCalloutSide(mid, label, vp, [above]) === 1, "ada region di atas: label ke bawah");
  // dekat tepi atas viewport → bawah (geser ke atas dihukum)
  ok(chooseCalloutSide({ x: 100, y: 10, w: 300, h: 60 }, label, vp, []) === 1, "dekat tepi atas: label ke bawah");
  // dekat tepi kanan: rata-kanan bila rata-kiri kepotong
  const right = chooseCalloutSide({ x: 700, y: 300, w: 280, h: 60 }, calloutLabelSize("Penargetan minat spesifik"), vp, []);
  ok(right === 2, "dekat tepi kanan: rata-kanan", String(right));
  const p = positionCallout(0, { x: 900, y: 300, w: 200, h: 60 }, label, vp);
  ok(p.left + label.w <= vp.w && p.left >= 0 && p.top >= 6, "posisi selalu di dalam viewport");
  ok(JSON.stringify(positionCallout(1, mid, label, vp)) === JSON.stringify(positionCallout(1, mid, label, vp)), "deterministik");
}

/* ── salinan layar CTA dari data pengguna (bukan karangan LLM) ── */
{
  const { ctaScreenCopy, applyCtaCopy } = await import("../core/storyboard/cta-copy.js");
  const llm = { pattern: "cta", slots: { heading: { text: "x", accent: [] }, handle: "@tipsiklanumkm", button: "Karangan", disclaimer: "karangan model" } };
  const noAcct = applyCtaCopy(llm, ctaScreenCopy({ type: "follow", text: "Ikuti untuk tips lainnya" }, undefined));
  ok(!("handle" in noAcct.slots), "tanpa nama akun: handle karangan LLM dibuang (kartu tidak tampil)");
  ok(noAcct.slots.button === "Ikuti Akunnya" && noAcct.slots.disclaimer === "Ikuti untuk tips lainnya", "tombol dan teks kecil mengikuti jenis CTA + teks pengguna");
  const withAcct = applyCtaCopy(llm, ctaScreenCopy({ type: "link", text: "Panduan di link bio" }, "  @tokokuebunda "));
  ok(withAcct.slots.handle === "@tokokuebunda" && withAcct.slots.button === "Klik Link di Bio", "nama akun pengguna dipakai apa adanya (dirapikan spasi)");
  const longText = ctaScreenCopy({ type: "save", text: "x".repeat(90) }, "a".repeat(40));
  ok(longText.disclaimer === undefined && longText.handle === undefined, "teks/akun terlalu panjang: dikosongkan, tidak dipotong sembarang");
  ok(applyCtaCopy({ pattern: "statement", slots: { a: 1 } }, ctaScreenCopy(null)).slots.a === 1, "pola selain cta tidak disentuh");
  ok(ctaScreenCopy(undefined).button === "Simpan Video Ini", "tanpa CTA: bawaan Simpan");
}

/* ── mock marketing: semua terdaftar, region di dalam gambar, lolos pemeriksaan SVG ── */
{
  const { ensureMockScreens } = await import("../core/assets/mock-screens.js");
  const { MARKETING_MOCKS } = await import("../core/assets/mock-marketing.js");
  const { loadScreenLibrary } = await import("../core/assets/screens.js");
  const dir = await mkdtemp(path.join(tmpdir(), "mocks-"));
  try {
    const added = await ensureMockScreens(dir);
    ok(added.length === MARKETING_MOCKS.length + 2, "semua mock terdaftar (region valid di dalam gambar)", `${added.length} aset`);
    const lib = await loadScreenLibrary(dir);
    ok(lib.assets.every((a) => a.regions.length >= 3 && a.tags.length >= 4), "tiap mock punya ≥3 region dan ≥4 tag");
    ok(MARKETING_MOCKS.every((m) => svgSafetyIssues(m.svg()).length === 0), "semua SVG mock lolos pemeriksaan keamanan");
    ok(new Set(lib.assets.map((a) => a.id)).size === lib.assets.length, "id mock unik");
    ok(MARKETING_MOCKS.every((m) => !/https?:\/\//i.test(m.svg().replace(/xmlns="[^"]*"/g, ""))), "tidak ada URL/logo luar di mock");
  } finally { await rm(dir, { recursive: true, force: true }); }
}

console.log(failed ? `\n${failed} GAGAL` : "\nsemua lulus");
process.exit(failed ? 1 : 0);
