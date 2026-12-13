/** Aset layar: library, kamera, pola screen-demo, resolver/lint — tes offline. */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { StyleBibleSchema, VoiceAssetSchema } from "../core/storyboard/schema.js";
import { commitStoryboard } from "../core/storyboard/commit.js";
import { createFontkitMetrics, loadStoryboardFonts } from "../core/storyboard/font-metrics.js";
import { PatternChoiceSchema, buildPattern, choiceIntegrityIssue, rankAssetsForBeat, assetCatalogForPrompt, patternCatalogForPrompt } from "../core/storyboard/patterns.js";
import { cameraAt, focusState, baseState, frameGeometry } from "../core/storyboard/camera.js";
import { addScreenAsset, loadScreenLibrary, loadAssetsForStoryboards, removeScreenAsset } from "../core/assets/screens.js";
import { directBeat, planArc } from "../core/storyboard/direct.js";
import { ensureMockScreens } from "../core/assets/mock-screens.js";

let failed = 0;
const ok = (c: boolean, n: string, x = "") => { console.log(`${c ? "ok  " : "FAIL"} ${n}${x ? " — " + x : ""}`); if (!c) failed++; };

/* ── kamera ── */
{
  const vp = { w: 1000, h: 310 }, asset = { w: 1875, h: 582 };
  const b = baseState(vp, asset);
  ok(Math.abs(b.scale - 1000 / 1875) < 1e-9 && b.tx === 0, "keadaan awal = fit lebar");
  const rect = { x: 1620, y: 322, w: 125, h: 185 };
  const f = focusState(rect, vp, asset);
  ok(f.scale > b.scale && f.scale <= b.scale * 2.6 + 1e-9, "fokus memperbesar (maks 2,6x)", f.scale.toFixed(3));
  const left = rect.x * f.scale + f.tx, right = (rect.x + rect.w) * f.scale + f.tx;
  ok(left >= 0 && right <= vp.w, "region terlihat penuh di viewport", `${left.toFixed(0)}..${right.toFixed(0)}`);
  ok(f.tx <= 0 && f.tx >= vp.w - asset.w * f.scale - 1e-6, "tidak ada tepi kosong");
  const mid = cameraAt(1375, [{ atMs: 1000, rect }], vp, asset);
  ok(mid.scale > b.scale && mid.scale < f.scale, "transisi kamera berjalan (di antara awal dan akhir)");
  ok(cameraAt(5000, [{ atMs: 1000, rect }], vp, asset).scale === f.scale, "selesai di keadaan fokus");
  ok(cameraAt(500, [{ atMs: 1000, rect }], vp, asset).scale === b.scale, "sebelum cue: keadaan awal");
  const g = frameGeometry("phone", 948, { w: 1080, h: 2340 }, 900);
  ok(g.height <= 900 && g.width < 948, "bingkai HP dibatasi tinggi maks", `${g.width}x${g.height}`);
}

/* ── library: unggah, redaksi, sha ── */
const dir = await mkdtemp(path.join(tmpdir(), "vikey-screens-"));
try {
  const png = await readFile("assets/test-fixtures/meta-ads-campaigns.png");
  const a = await addScreenAsset({ id: "uji-meta-ads", title: "uji", tags: ["meta-ads"], device: "browser", regions: [{ id: "buat", label: "Buat kampanye", x: 69, y: 272, w: 83, h: 36 }], redact: [{ x: 183, y: 0, w: 290, h: 34 }], data: png, ext: ".png" }, dir);
  ok(a.width === 1875 && a.height === 582 && a.redactions === 1, "unggah: ukuran terbaca + 1 redaksi");
  const stored = await readFile(path.join(dir, a.file));
  ok(!stored.equals(png), "berkas tersimpan telah dimodifikasi (redaksi)");
  let bad = "";
  try { await addScreenAsset({ id: "region-luar", title: "x", tags: ["a"], regions: [{ id: "r", label: "r", x: 1800, y: 500, w: 400, h: 400 }], data: png, ext: ".png" }, dir); } catch (e) { bad = String(e); }
  ok(/keluar dari gambar/.test(bad), "region di luar gambar ditolak");
  const lib = await loadScreenLibrary(dir);
  ok(lib.assets.length === 1, "library.json terbaca");
  const loaded = await loadAssetsForStoryboards([{ elements: [{ type: "screen", assetId: "uji-meta-ads" }] }], dir);
  ok(loaded["uji-meta-ads"]?.src.startsWith("data:image/png;base64,"), "aset dimuat sebagai data URI (sha256 terverifikasi)");
  let missing = "";
  try { await loadAssetsForStoryboards([{ elements: [{ type: "screen", assetId: "tidak-ada" }] }], dir); } catch (e) { missing = String(e); }
  ok(/tidak ada di library/.test(missing), "aset dipakai tapi tidak ada: galat jelas");
  const added = await ensureMockScreens(dir);
  ok(added.length === 16 && (await ensureMockScreens(dir)).length === 0, "mock UI bawaan (2 generik + 14 marketing) ditambahkan sekali (idempoten)", String(added.length));
  ok(await removeScreenAsset("uji-meta-ads", dir), "hapus aset");

  /* ── pola screen-demo via commit ── */
  const root = process.cwd();
  const bible = StyleBibleSchema.parse(JSON.parse(await readFile(path.join(root, "core/storyboard/style-bible.example.json"), "utf8")));
  await loadStoryboardFonts(bible);
  const metrics = createFontkitMetrics(bible);
  await addScreenAsset({ id: "meta-ads-uji", title: "Meta Ads daftar kampanye", tags: ["meta-ads", "campaign-list", "iklan"], device: "browser", description: "tabel kampanye", regions: [{ id: "buat", label: "Buat kampanye", x: 69, y: 272, w: 83, h: 36 }, { id: "anggaran", label: "Anggaran", x: 1620, y: 322, w: 125, h: 185 }], data: png, ext: ".png" }, dir);
  const lib2 = await loadScreenLibrary(dir);
  const info = Object.fromEntries(lib2.assets.map((x) => [x.id, { width: x.width, height: x.height, regions: x.regions }]));
  const ctxAssets = Object.fromEntries(lib2.assets.map((x) => [x.id, { device: x.device, regions: x.regions.map((r) => ({ id: r.id, label: r.label })) }]));
  const vo = "Buka Meta Ads Manager lalu klik buat kampanye dan atur anggaran harianmu.";
  const toks = vo.split(" ").map((w, i) => ({ tokenId: `vo0:t${i}`, index: i, text: w, startMs: i * 350, endMs: i * 350 + 300 }));
  const voice = VoiceAssetSchema.parse({ voiceAssetId: "vo0", tokens: toks });
  const choiceOf = (assetId: string, region = "anggaran") => PatternChoiceSchema.parse({ pattern: "screen-demo", slots: { heading: { text: "Atur anggaran harian", accent: ["anggaran"] }, assetId, focus: [{ region: "buat" }, { region }], callouts: [{ region, text: "Anggaran harian" }] } });
  const mk = (choice: ReturnType<typeof choiceOf>, mode: "bar" | "pages", assets: typeof info = info) => commitStoryboard({
    value: { version: "2.0", sceneId: "s-1", voiceAssetId: "vo0", styleBibleId: `${bible.id}@${bible.version}`, canvas: bible.canvas, beat: { index: 1, startTokenId: toks[0].tokenId, endTokenId: toks[toks.length - 1].tokenId, vo }, background: { color: "bg", pattern: "dots", driftPct: 2 }, elements: buildPattern(choice, { tokens: toks, captionMode: mode, assets: ctxAssets }) },
    bible, voice, metrics, alignmentSource: "whisper", assets,
  });
  for (const mode of ["bar", "pages"] as const) {
    const r = mk(choiceOf("meta-ads-uji"), mode);
    ok(r.status === "PASS", `screen-demo (${mode}) lolos`, r.issues.filter((i) => i.level === "error").map((i) => i.message).join("; "));
    const scr = (r.storyboard as any).elements.find((e: any) => e.type === "screen");
    ok(scr?.resolved?.screen?.regions?.length === 2 && scr.resolved.y + scr.resolved.height <= 1310, `bingkai tidak menimpa area caption (${mode})`, `bawah=${scr?.resolved?.y + scr?.resolved?.height}`);
    ok(scr.focus.length === 2 && scr.focus.every((f: any) => /^vo0:t\d+$/.test(f.at)), "cue fokus terisi", scr.focus.map((f: any) => f.at).join(","));
    if (mode === "bar") {
      // "buat" = indeks 6, "anggaran" = indeks 10
      ok(scr.focus[0].at === "vo0:t6" && scr.focus[1].at === "vo0:t10", "fokus mengikuti kata yang disebut di VO", scr.focus.map((f: any) => f.at).join(","));
    }
  }
  ok(choiceIntegrityIssue(choiceOf("aset-karangan"), vo, ctxAssets) !== null, "integritas: assetId karangan ditolak");
  ok(choiceIntegrityIssue(choiceOf("meta-ads-uji", "region-palsu"), vo, ctxAssets) !== null, "integritas: region karangan ditolak");
  ok(choiceIntegrityIssue(choiceOf("meta-ads-uji"), vo, ctxAssets) === null, "integritas lolos untuk id dan region benar");
  const noAsset = mk(choiceOf("meta-ads-uji"), "bar", {});
  ok(noAsset.status !== "PASS", "tanpa metadata aset: gate gagal (tidak render gambar kosong)");

  /* ── pemilihan kandidat ── */
  const prompt = lib2.assets.map((x) => ({ id: x.id, title: x.title, tags: x.tags, device: x.device, description: x.description, regions: x.regions.map((r) => ({ id: r.id, label: r.label })) }));
  const extra = { id: "dashboard-ga4", title: "GA4 laporan akuisisi", tags: ["ga4", "analytics"], device: "browser", description: "", regions: [] };
  const ranked = rankAssetsForBeat([extra, ...prompt], "Buka Meta Ads Manager lalu klik buat kampanye");
  ok(ranked[0].id === "meta-ads-uji", "peringkat aset: yang relevan lebih dulu", ranked.map((x) => x.id).join(","));
  ok(assetCatalogForPrompt(prompt).includes("anggaran (Anggaran)") && assetCatalogForPrompt([]) === "(tidak ada aset)", "katalog aset untuk prompt");
  ok(!patternCatalogForPrompt({ assetsAvailable: false }).includes("screen-demo") && patternCatalogForPrompt({ assetsAvailable: true }).includes("screen-demo"), "pola screen-demo hanya muncul bila ada aset");
  /* ── directBeat dengan LLM tiruan: aset masuk prompt, id karangan dicoba ulang ── */
  {
    const seen: Array<Record<string, unknown>> = [];
    let n = 0;
    const llm = (async (name: string, vars: Record<string, unknown>) => {
      if (name === "storyboard-judge-v1") return { score: 5, understandableWithoutAudio: true, issues: [], fix: "" };
      seen.push(vars);
      n++;
      const assetId = n === 1 ? "aset-karangan" : "meta-ads-uji";
      return { pattern: "screen-demo", slots: { heading: { text: "Atur anggaran", accent: [] }, assetId, focus: [{ region: "anggaran" }], callouts: [] } };
    }) as never;
    const res = await directBeat(llm, { beat: vo, concept: {}, summary: vo, beatNumber: 1, beatTotal: 1, previousPatterns: [], tokens: toks, assets: prompt });
    ok(String(seen[0].assets).includes("meta-ads-uji") && String(seen[0].catalog).includes("screen-demo"), "prompt memuat daftar aset + pola screen-demo");
    ok(res.attempts === 2 && res.choice.pattern === "screen-demo" && (res.choice.slots as { assetId: string }).assetId === "meta-ads-uji", "assetId karangan ditolak lalu dicoba ulang", `percobaan=${res.attempts}`);
    ok(String(seen[1].critique).includes("tidak ada di daftar aset"), "kritik ke LLM menyebut aset tidak ada");
    const none = await (async () => { const v: Array<Record<string, unknown>> = []; const l = (async (name: string, vars: Record<string, unknown>) => { if (name === "storyboard-judge-v1") return { score: 5, understandableWithoutAudio: true, issues: [], fix: "" }; v.push(vars); return { pattern: "statement", slots: { heading: { text: "Halo dunia", accent: [] }, card: { title: "Ringkas", mono: [] } } }; }) as never; await directBeat(l, { beat: vo, concept: {}, summary: vo, beatNumber: 1, beatTotal: 1, previousPatterns: [], tokens: toks, assets: [] }); return v[0]; })();
    ok(!String(none.catalog).includes("screen-demo") && none.assets === "(tidak ada aset)", "tanpa aset: pola screen-demo disembunyikan");
    const arc = await planArc((async () => ({ beats: [{ index: 1, role: "hook", show: "x", pattern: "screen-demo" }] })) as never, ["satu"], { assetsAvailable: false });
    ok(arc.beats[0].pattern !== "screen-demo", "arc tanpa aset tidak menyarankan screen-demo");
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} GAGAL` : "\nsemua lulus");
process.exit(failed ? 1 : 0);
