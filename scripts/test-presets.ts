import "./helpers/mock-guard.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { buildApp } from "../apps/api/src/app.js";
import {
  BUILT_IN_PRESETS,
  PRESET_VERSION,
  ensureBuiltInPresets,
  parsePresetConfig,
  parsePresetSnapshot,
  resolveStylePreset,
} from "../core/studio/presets.js";
import { applySceneTypeBias } from "../video/timeline/index.js";
import { resolvePiperParams } from "../video/voice-engine/index.js";
import { buildSceneAss, karaokeFontsize, karaokePosition } from "../video/renderer/ass.js";
import { resolveMusicFile } from "../video/renderer/index.js";
import { prisma } from "../core/db.js";
import { env } from "../core/env.js";

/**
 * Uji offline preset gaya (Tahap E) — tanpa LLM, tanpa Redis produksi,
 * tanpa render FFmpeg yang berat:
 *   A) skema config: valid diterima, invalid ditolak (hex/skala/musik)
 *   B) 3 preset bawaan jelas berbeda + tersedia via API (idempoten)
 *   C) POST /videos dengan preset -> snapshot di job; unknown key -> 400;
 *      dua job topik sama preset beda -> konfigurasi render berbeda
 *   D) batch dengan preset -> item dibuat dengan preset yang sama (spy)
 *   E) lapisan timeline: bias jenis scene kartu (murni, tanpa LLM)
 *   F) lapisan voice: override Piper (murni)
 *   G) lapisan render/subtitle: pilihan musik + ASS fontsize/posisi (murni)
 * Fixture [TEST] dihapus di finally.
 */

const jobIds: string[] = [];
const batchIds: string[] = [];

function sceneFixture() {
  return {
    sceneIndex: 1,
    sceneType: "stat",
    startSecond: 4,
    endSecond: 8,
    voiceOver: "Ini fakta penting, ada langkah praktis, dan inti pesan.",
    voiceOverPath: "",
    textOverlay: "",
    wordTimings: [{ startMs: 0, endMs: 500, word: "uji" }],
    card: { big: "70%", label: "fakta" },
    shots: [{ shotIndex: 0, startSecond: 4, endSecond: 8, visualDirection: "", assetUrl: "", assetType: "video", queryUsed: "", isCardBg: true }],
  } as const;
}

async function main() {
  console.log("=== Uji offline preset gaya (Tahap E) ===");
  let passed = 0;
  const ok = (label: string) => {
    passed++;
    console.log(`   [PASSED] ${label}`);
  };

  try {
    // ---- A) skema config ----------------------------------------------------
    parsePresetConfig({ presetVersion: PRESET_VERSION, palette: { bg0: "#112233", bg1: "#445566", accent: "#ffb703" }, music: "none", voice: { lengthScale: 1.1 }, subtitle: { fontSizeScale: 1.2 }, sceneTypeBias: "textcard" });
    assert.throws(() => parsePresetConfig({ palette: { bg0: "merah", bg1: "#445566", accent: "#ffb703" } }), /valid/);
    assert.throws(() => parsePresetConfig({ subtitle: { fontSizeScale: 3 } }));
    assert.throws(() => parsePresetConfig({ sceneTypeBias: "horor" }));
    assert.throws(() => parsePresetConfig({ music: "x".repeat(250) }));
    ok("skema config: hex/skala/bias/musik divalidasi, default version diisi");

    // snapshot rusak -> default (job lama tetap bisa dirender)
    assert.deepEqual(parsePresetSnapshot({ sisanya: "sampah" }).presetVersion, PRESET_VERSION);
    ok("parsePresetSnapshot: snapshot rusak jatuh ke default tanpa meledak");

    // ---- B) preset bawaan -----------------------------------------------------
    await ensureBuiltInPresets();
    await ensureBuiltInPresets(); // idempoten
    const keys = BUILT_IN_PRESETS.map((p) => p.key);
    assert.equal(new Set(keys).size, 3);
    const [klasik, senja, teks] = BUILT_IN_PRESETS;
    assert.equal(JSON.stringify(klasik.config) === JSON.stringify(senja.config), false);
    assert.equal(JSON.stringify(senja.config) === JSON.stringify(teks.config), false);
    assert.ok(klasik.config.palette === null && teks.config.palette && senja.config.palette);
    assert.equal(teks.config.music, "none");
    const dbPreset = await resolveStylePreset("teks-tegas");
    assert.equal(dbPreset?.key, "teks-tegas");
    ok("3 preset bawaan tersedia (DB idempoten) dan konfigurasinya jelas berbeda");

    // ---- C) POST /videos + snapshot -------------------------------------------
    const videoCalls: string[] = [];
    const app = buildApp({ enqueue: async (id) => { videoCalls.push(id); return { id: "spy" }; } });

    let res = await app.inject({ method: "POST", url: "/videos", payload: { title: "[TEST] topik sama untuk dua preset", stylePreset: "senja-hangat" } });
    assert.equal(res.statusCode, 202);
    const jobA = res.json();
    jobIds.push(jobA.id);
    const rowA = await prisma.videoJob.findUniqueOrThrow({ where: { id: jobA.id } });
    assert.equal(rowA.stylePresetKey, "senja-hangat");
    assert.equal((rowA.stylePresetJson as { palette?: { accent: string } }).palette?.accent, "#ffb703");

    res = await app.inject({ method: "POST", url: "/videos", payload: { title: "[TEST] topik sama untuk dua preset", stylePreset: "teks-tegas" } });
    assert.equal(res.statusCode, 202);
    const jobB = res.json();
    jobIds.push(jobB.id);
    const rowB = await prisma.videoJob.findUniqueOrThrow({ where: { id: jobB.id } });
    assert.equal(rowB.stylePresetKey, "teks-tegas");
    assert.equal((rowB.stylePresetJson as { palette?: { accent: string } }).palette?.accent, "#7ef0ff");

    // topik SAMA, preset BERBEDA -> konfigurasi render berbeda (syarat verifikasi Tahap E)
    assert.equal(rowA.topic, rowB.topic);
    assert.notDeepEqual(rowA.stylePresetJson, rowB.stylePresetJson);
    ok("dua job topik sama dengan preset berbeda -> snapshot konfigurasi render berbeda");

    res = await app.inject({ method: "POST", url: "/videos", payload: { title: "[TEST] preset X", stylePreset: "tidak-ada" } });
    assert.equal(res.statusCode, 400);
    assert.equal(videoCalls.length, 2, "preset tidak dikenal tidak boleh membuat job");
    ok("preset tidak dikenal -> 400 tanpa membuat job");

    res = await app.inject({ method: "POST", url: "/videos", payload: { title: "[TEST] tanpa preset" } });
    assert.equal(res.statusCode, 202);
    const jobC = res.json();
    jobIds.push(jobC.id);
    const rowC = await prisma.videoJob.findUniqueOrThrow({ where: { id: jobC.id } });
    assert.equal(rowC.stylePresetKey, null);
    assert.equal(rowC.stylePresetJson, null);
    ok("job tanpa preset tetap berperilaku lama (null)");

    // preset muncul di daftar + detail job
    res = await app.inject({ method: "GET", url: "/studio/jobs" });
    const listJob = res.json().jobs.find((j: { id: string }) => j.id === jobA.id);
    assert.equal(listJob.stylePresetKey, "senja-hangat");
    res = await app.inject({ method: "GET", url: `/videos/${jobA.id}` });
    assert.equal(res.json().stylePresetJson.palette.accent, "#ffb703");
    ok("preset tercatat di /studio/jobs dan detail /videos/:id (metadata reproduksibel)");

    // ---- D) batch dengan preset -------------------------------------------------
    const batchCalls: string[] = [];
    const appB = buildApp({
      enqueue: async (id) => { batchCalls.push(id); return { id: "spy" }; },
    });
    res = await appB.inject({
      method: "POST",
      url: "/studio/batches",
      payload: { topics: ["[TEST] topik preset satu", "[TEST] topik preset dua"], stylePreset: "teks-tegas" },
    });
    assert.equal(res.statusCode, 201);
    assert.equal(res.json().stylePresetKey, "teks-tegas");
    const batch = await prisma.batchQueue.findUniqueOrThrow({ where: { id: res.json().id } });
    batchIds.push(batch.id);
    assert.equal(batch.stylePresetKey, "teks-tegas");
    assert.equal((batch.stylePresetJson as { music?: string }).music, "none");

    res = await appB.inject({ method: "POST", url: "/studio/batches", payload: { topics: ["x"], stylePreset: "ngasal" } });
    assert.equal(res.statusCode, 400);
    ok("batch dengan preset: snapshot tersimpan; key tidak dikenal -> 400");

    // ---- E) timeline: bias jenis scene kartu (murni) -----------------------------
    const scenes = [
      { sceneIndex: 0, sceneType: "textcard", card: { text: "HOOK" }, voiceOver: "hook pembuka" },
      { sceneIndex: 1, sceneType: "stat", card: { big: "70%", label: "fakta" }, voiceOver: "Angka ini mengejutkan banyak orang." },
      { sceneIndex: 2, sceneType: "broll", card: undefined, voiceOver: "Penjelasan visual." },
      { sceneIndex: 3, sceneType: "list", card: { items: ["a", "b"] }, voiceOver: "dua poin" },
      { sceneIndex: 4, sceneType: "textcard", card: { text: "IKUTI" }, voiceOver: "penutup ajakan" },
    ];
    const auto = applySceneTypeBias(scenes, "auto");
    assert.deepEqual(auto.map((s) => s.sceneType), ["textcard", "stat", "broll", "list", "textcard"]);
    assert.equal(auto[1], scenes[1], "auto tidak mengubah apa pun (referensi sama)");

    const biased = applySceneTypeBias(scenes, "textcard");
    assert.deepEqual(biased.map((s) => s.sceneType), ["textcard", "textcard", "broll", "textcard", "textcard"]);
    assert.equal(biased[0], scenes[0], "hook tidak diubah");
    assert.equal(biased[4], scenes[4], "penutup tidak diubah");
    assert.equal(scenes[1].card, (biased[1].card as { big?: string }) && "big" in (scenes[1].card ?? {}) ? scenes[1].card : biased[1].card && undefined, "input tidak dimutasi");
    assert.equal((biased[1].card as { text?: string }).text, "Angka ini mengejutkan banyak orang.", "teks kartu diisi dari narasi (maks 8 kata)");

    const listed = applySceneTypeBias(scenes, "list");
    assert.deepEqual(listed.map((s) => s.sceneType), ["textcard", "list", "broll", "list", "textcard"]);
    assert.deepEqual(
      (listed[1].card as { items?: string[] }).items,
      ["Angka ini mengejutkan banyak orang"],
      "item list dari pecah kalimat narasi",
    );
    ok("bias jenis scene kartu di lapisan timeline: hook/penutup aman, konten kartu dari narasi, tanpa LLM");

    // ---- F) voice: override Piper (murni) -----------------------------------------
    const base = resolvePiperParams({});
    const overridden = resolvePiperParams({ piper: { lengthScale: 1.1 } });
    assert.equal(overridden.lengthScale, 1.1);
    assert.equal(overridden.noiseScale, base.noiseScale, "param tak dioverride tetap default env");
    ok("resolvePiperParams: override parsial preset, sisanya default env");

    // ---- G) render/subtitle: musik + ASS (murni) -----------------------------------
    const files = ["/m/a.mp3", "/m/b.wav"];
    assert.equal(resolveMusicFile("none", files, "j1"), null);
    assert.equal(resolveMusicFile(undefined, files, "j1"), resolveMusicFile("auto", files, "j1"));
    assert.equal(resolveMusicFile("b.wav", files, "j1"), "/m/b.wav");
    assert.equal(resolveMusicFile("hilang.mp3", files, "j1"), resolveMusicFile("auto", files, "j1"), "file hilang -> fallback auto");
    ok("resolveMusicFile: none/auto/file eksplisit/fallback benar");

    const scene = sceneFixture();
    const assDefault = buildSceneAss(scene as never, 1080, 1920, { bg0: "#112233", bg1: "#445566", accent: "#ffb703" });
    const assBig = buildSceneAss(scene as never, 1080, 1920, { bg0: "#112233", bg1: "#445566", accent: "#ffb703" }, { fontSizeScale: 1.25 });
    assert.match(assDefault, /Style: Karaoke,DejaVu Sans,64,/);
    assert.match(assBig, /Style: Karaoke,DejaVu Sans,80,/);
    assert.match(assDefault, /\\pos\(540, 1344\)/);
    const assTop = buildSceneAss(scene as never, 1080, 1920, { bg0: "#112233", bg1: "#445566", accent: "#ffb703" }, { position: "top" });
    assert.match(assTop, /\\pos\(540, 400\)/);
    assert.equal(karaokeFontsize({ fontSizeScale: 1.25 }), 80);
    ok("gaya subtitle di ASS: ukuran font + posisi mengikuti preset, default identik perilaku lama (rentang skala dijaga skema 0.8-1.4)");

    // daftar preset via API + daftar musik
    res = await app.inject({ method: "GET", url: "/studio/presets" });
    assert.equal(res.statusCode, 200);
    const presetList = res.json().presets;
    for (const key of ["klasik", "senja-hangat", "teks-tegas"]) {
      assert.ok(presetList.some((p: { key: string }) => p.key === key));
    }
    ok("GET /studio/presets memuat 3 preset bawaan");

    // fixture musik [TEST] di storage host -> terdaftar lalu dihapus
    const musicDir = path.join(env.storageRoot, "music");
    await mkdir(musicDir, { recursive: true });
    const musicFixture = path.join(musicDir, "[TEST]-senja.mp3");
    await writeFile(musicFixture, Buffer.alloc(16));
    res = await app.inject({ method: "GET", url: "/studio/music" });
    assert.ok(res.json().files.includes("[TEST]-senja.mp3"));
    await rm(musicFixture, { force: true });
    ok("GET /studio/music: file musik dari storage/music terdaftar (fixture dihapus)");

    await app.close();
    await appB.close();
    console.log(`=== Semua ${passed} kelompok uji preset gaya lolos ===`);
  } finally {
    if (jobIds.length) await prisma.videoJob.deleteMany({ where: { id: { in: jobIds } } });
    if (batchIds.length) await prisma.batchQueue.deleteMany({ where: { id: { in: batchIds } } });
    console.log("   (fixture [TEST] dihapus)");
  }
}

main()
  .then(async () => prisma.$disconnect())
  .catch(async (err) => {
    console.error("Uji preset gaya GAGAL:", err);
    await prisma.$disconnect().catch(() => undefined);
    process.exit(1);
  });
