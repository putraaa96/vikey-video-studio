/** Tema tampilan: kelengkapan token, kontras teks (WCAG), penerapan, dan kunci cache — tes offline. */
import { THEMES, THEME_IDS, DEFAULT_THEME_ID, applyTheme, contrastRatio, resolveStyleTheme } from "../core/storyboard/themes.js";
import { STYLE_COLORS } from "../core/storyboard/tokens.js";
import { StylePresetConfigSchema } from "../core/studio/presets.js";

let failed = 0;
const ok = (c: boolean, n: string, x = "") => { console.log(`${c ? "ok  " : "FAIL"} ${n}${x ? " — " + x : ""}`); if (!c) failed++; };

const baseKeys = Object.keys(THEMES[DEFAULT_THEME_ID].colors).sort().join(",");
ok(THEME_IDS.length >= 4 && THEME_IDS.includes(DEFAULT_THEME_ID), "ada ≥4 tema termasuk bawaan", THEME_IDS.join(", "));
ok(Object.keys(STYLE_COLORS).sort().join(",") === baseKeys && Object.entries(STYLE_COLORS).every(([k, v]) => THEMES[DEFAULT_THEME_ID].colors[k] === v), "tema bawaan = token warna lama (video lama tidak berubah)");

for (const id of THEME_IDS) {
  const t = THEMES[id];
  const c = t.colors;
  ok(Object.keys(c).sort().join(",") === baseKeys && Object.values(c).every((v) => /^#[0-9A-Fa-f]{6}$/.test(v)), `${id}: token lengkap dan hex valid`);
  const checks: Array<[string, number, number]> = [
    ["ink di atas bg", contrastRatio(c.ink, c.bg), 7],
    ["ink di atas paper (kartu)", contrastRatio(c.ink, c.paper), 7],
    ["putih di atas aksen (tombol)", contrastRatio("#FFFFFF", c.accent), 3],
    ["aksen di atas bg (kata aksen judul)", contrastRatio(c.accent, c.bg), 3],
    ["caption: teks di atas bar", contrastRatio(c.captionInk, c.captionBg), 7],
    ["muted di atas bg (teks kecil)", contrastRatio(c.muted, c.bg), 3],
    ["ink di atas stiker", contrastRatio(c.ink, c.sticker), 7],
    ["ink di atas bubble keluar", contrastRatio(c.ink, c.chatOut), 7],
  ];
  for (const [name, got, min] of checks) {
    // Tema bawaan dipertahankan persis (video lama tidak boleh berubah); dua kontras rendah dicatat, bukan disembunyikan.
    const known = id === DEFAULT_THEME_ID && (name.startsWith("aksen di atas bg") || name.startsWith("muted"));
    if (known && got < min) console.log(`note ${id}: kontras ${name} = ${got.toFixed(2)} < ${min} (diketahui rendah pada tema bawaan)`);
    else ok(got >= min, `${id}: kontras ${name} ≥ ${min}`, got.toFixed(2));
  }
}

// penerapan: mengisi tabel token di tempat; tema tak dikenal → bawaan
{
  const target: Record<string, string> = { ...THEMES[DEFAULT_THEME_ID].colors };
  applyTheme("biru-bersih", target);
  ok(target.accent === THEMES["biru-bersih"].colors.accent && target.bg === THEMES["biru-bersih"].colors.bg, "applyTheme mengisi token tema");
  applyTheme("tidak-ada", target);
  ok(target.accent === THEMES[DEFAULT_THEME_ID].colors.accent, "tema tak dikenal jatuh ke bawaan");
  ok(resolveStyleTheme(undefined).id === DEFAULT_THEME_ID, "tanpa id = bawaan");
}

// preset: tema masuk skema, id liar ditolak
ok(StylePresetConfigSchema.safeParse({ theme: "hijau-segar" }).success, "preset menerima tema valid");
ok(!StylePresetConfigSchema.safeParse({ theme: "neon-gila" }).success, "preset menolak tema tak dikenal");

// kunci cache: bawaan tidak berubah; tema lain berbeda
{
  const { storyboardCacheKey } = await import("../video/renderer/index.js");
  const scene = { sceneIndex: 0, startSecond: 0, endSecond: 4, wordTimings: [], storyboard: { elements: [] } } as never;
  const k0 = storyboardCacheKey(scene, null, 1);
  ok(storyboardCacheKey(scene, null, 1, {}, {}, "krem-oranye") === k0, "tema bawaan: kunci cache lama tetap sah");
  ok(storyboardCacheKey(scene, null, 1, {}, {}, "biru-bersih") !== k0, "tema lain: kunci cache berbeda");
}

console.log(failed ? `\n${failed} GAGAL` : "\nsemua lulus");
process.exit(failed ? 1 : 0);
