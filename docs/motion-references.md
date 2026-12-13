# Referensi motion & visual (Fase 1 — riset saja, tanpa perubahan kode)

Tanggal: 2026-10-13. Status: **menunggu persetujuan sebelum Fase 2.**
Metode: semua repo di-clone READ-ONLY ke folder temp di luar repo Vikey
(`%TEMP%\opencode\vikey-ref-repos\`). Lisensi diverifikasi langsung dari file
LICENSE di tiap clone (bukan dari ringkasan pihak ketiga). Tidak ada kode yang
disalin ke repo Vikey.

Masalah yang diselesaikan:
- **A. Celah motion** — transisi antar scene, caption karaoke per kata, count-up,
  highlight, mask reveal, shine CTA, ken-burns/parallax latar.
- **B. Visual otomatis mengikuti script** — LLM hanya memilih `visualIntent`
  dari daftar tertutup; program yang memilih aset.

---

## 1. Ringkasan repo (lisensi terverifikasi)

| Repo | Lisensi (dibaca dari LICENSE) | Boleh dipakai sebagai |
|---|---|---|
| tsensei/OpenReels | MIT (© 2026 Talha Jubair Siam) | konsep + parameter |
| AgriciDaniel/claude-shorts | MIT (© 2026 Daniel Agrici) | konsep + parameter |
| 45ck/content-machine | MIT (© 2026 45ck) | konsep + parameter |
| nicolaigaina/ai-video-captions | MIT (© 2026 AutoShorts) | konsep + parameter |
| magicuidesign/magicui | MIT (© Magic UI) | konsep + parameter (hanya shimmer-button & number-ticker) |
| ai/easings.net | **GPL-3.0** | **konsep saja** — nilai bezier = fakta matematis; dilarang salin kode |
| animate-css/animate.css | **Hippocratic-2.1** | **kosakata nama preset saja**; dilarang salin apa pun |
| gongnyang/awesome-ai-motion | MIT (© 2026 gongnyang) | konsep + parameter (katalog kartu; per-kartu cek `sources[]`) |
| guanmo-ai/awesome-ai-motion | MIT untuk kurasi; **media/prompt pihak ketiga TIDAK termasuk MIT** | **konsep/inspirasi saja**; dilarang pakai medianya |
| microsoft/fluentui-emoji | MIT (© Microsoft Corporation) | **aset** (simpan notice) |
| phosphor-icons/core | MIT (© 2023 Phosphor Icons) | **aset** |
| lucide-icons/lucide | **ISC** (+ MIT untuk ~110 ikon turunan Feather) | **aset** (simpan kedua notice) |
| tabler/tabler-icons | MIT (© 2020-2026 Paweł Kuna) | **aset** |
| milesj/emojibase | MIT (© 2017-2019 Miles Johnson) | data — TAPI lihat §2.9: **tidak ada locale `id`** |

---

## 2. Detail per repo + parameter konkret

### 2.1 tsensei/OpenReels (MIT)

Renderer Remotion 1080×1920 @30fps dengan arketipe (JSON config per gaya).

**Transisi scene** (`TransitionSeries` + `linearTiming`; semua linear timing):
- Jenis: `crossfade` (opacity blend), `slide_left`/`slide_right`, `wipe`, `flip`.
- Durasi **per arketipe 12–18 frame @30fps** (≈400–600 ms); fallback 15; rentang
  valid diuji 5–30 frame. Contoh: cinematic-documentary `crossfade` 18f,
  bold-illustration `slide_left` 12f. Durasi tiap scene dikurangi total frame
  transisi (overlap, bukan tambahan).

**Caption spring** `{damping, stiffness, mass}` per gaya:
`bold_outline {15,250,0.5}` · `clean {12,200,0.5}` · `gradient_rise {8,150,0.5}` ·
`block_impact {18,300,0.5}` · `box_highlight {10,180,0.5}`.

**Karaoke per kata** (`KaraokeSweep.tsx`): state kata = `unspoken` (opacity 0.4),
`active` (gradient wipe `interpolate(currentTime, [word.start, word.end], [0,100])`),
`spoken` (warna aksen solid). fontSize 56, gap antar kata 10, teks UPPERCASE.

**Chunk caption**: 5 kata/halaman, linger 0,3 s, fade masuk 6 frame; spring kata
mulai di `round(word.start × fps)`.

**Ken-burns per beat** (`AIImageBeat`/`StockImageBeat`): `zoom_in` scale
`1 → 1 + 0.15×intensity`; `zoom_out` kebalikannya; `pan_right/pan_left`
translateX `±50px × intensity`; `motionIntensity` default 1.2. Semua linear.

**Per-arketipe**: `captionChunkSize` 4–5, `captionLingerS` 0.3–0.5,
`motionIntensity` 1.1–1.2, palet + font per gaya. → Model "arketipe" ini acuan
bagus untuk variasi gaya antar video Vikey tanpa LLM menyentuh angka.

### 2.2 AgriciDaniel/claude-shorts (MIT)

- **BoldCaptions**: spring `{mass 1, damping 12, stiffness 200}` (pop-in halaman,
  settle ≈0,4 s); halaman = `createTikTokStyleCaptions({combineTokensWithinMilliseconds: 800})`
  → 2–3 kata/halaman; fontSize 72, Montserrat 800, uppercase, textShadow 4 arah
  `3px 3px 0 #000`; highlight kata aktif via `fromMs <= t < toMs` (token TTS).
- **BounceCaptions**: spring `{mass 1, damping 8, stiffness 180}`; scale
  `0.7 + raw × 0.3` → **0,7 → 1,2 → 1,0**; halaman 600 ms → 1–2 kata; Bangers 84.
- **Tema**: `activeColor #FFD700`; warna berputar 6 nilai per halaman (`index % 6`).
- **Panduan spring** (dok mereka): damping <10 bounce terlihat; 10–15 overshoot
  kecil (profesional); >20 tanpa overshoot; stiffness >150 cepat, <100 lambat.
- **HookOverlay**: `{mass 1, damping 14, stiffness 200}`.

### 2.3 45ck/content-machine (MIT)

**9 preset caption** (nilai kunci; `src/render/captions/presets.ts`):

| Preset | fontSize | Highlight | Animasi halaman | Animasi kata | Lainnya |
|---|---|---|---|---|---|
| tiktok | 66 | pill `#0066FF` r8 | pop 150 ms | pop 110 ms, intensitas 0.65 | stroke 3; offset timing −50 ms; chunk 3 kata |
| youtube | 64 | warna `#FFCC00` | fade 200 ms | – | stroke 4; chunk 4 |
| reels | 68 | pill `#FF3366` r12 | slideUp 180 ms | pop 110 ms, 0.60 | stroke 2 |
| bold | 96 | warna `#00FF00` | bounce 250 ms | – | maks 2 kata/halaman, 12 karakter/baris |
| capcut | 80 | `#FFE600`, stroke 10 | pop 180 ms | pop 120 ms, 0.55, wordTransition 80 ms | emphasis: scale 1.2, offset −100 ms |
| hormozi | 88 | `#FFE600`, stroke 5 | bounce 220 ms | – | emphasis scale 1.25 warna `#00FF00`; maks 3 kata/halaman |
| karaoke | 68 | pill `#6C5CE7`, teks redup 0.6 | fade 150 ms | wordTransition 80 ms | highlight `background` putih |

**Chunking default**: target 5 kata/chunk (min 2, maks 7), maks 180 kata/menit,
15 karakter/detik, minOnScreen 1100 ms (pendek 800), pauseGap 300 ms,
chunkGap 80 ms, tipe emphasis: `number, power, negation, pause`.
**Display mode**: `page` / `single` / `buildup` / `chunk`; **highlight mode**:
`none/color/background/underline/scale/glow`.

**Pemisahan import vs render** (model arsitektur untuk visualIntent):
tahap import (`skills/timestamps-to-visuals` → `visuals.json`; `src/visuals/`
provider-router: pexels/pixabay/lokal/mock) **terpisah** dari tahap render
(`src/render/` yang hanya membaca rencana). Render tidak pernah meng-import ulang.

### 2.4 nicolaigaina/ai-video-captions (MIT)

Definisi gaya di JSON (`backend/caption-styles.config.json`):

| Gaya | Font/size | Warna / highlight | Outline/shadow | Animasi |
|---|---|---|---|---|
| hormozi | Montserrat 105 | putih / `#00FFFF` | outline 5.0, shadow 4.5 | highlight (warna) |
| mrbeast | Bebas Neue 120 | `#FFFF00` / `#FF6600` | outline 8.0 | highlight |
| karaoke | Montserrat 105 | putih / `#0080FF` | outline 4.0 | **karaoke wipe kiri→kanan** (`\kf` per kata) |
| minimal | Bebas Neue 120 | `#F5F5F5` | outline 4.0 | scale 110% kata aktif |
| bounce | Bangers 110 | `#00FF88` / `#FF00FF` | outline 5.0 | bounce: scale 120% (112% bila kecil) 50 ms naik + 50 ms turun |
| classic | Anton 105 | `#FFFF00` | outline 6.0 | highlight |

Posisi caption 5–50% dari bawah (default 10%). Nilai jelas dan kecil — acuan
ringkas parameter gaya caption.

### 2.5 magicuidesign/magicui (MIT) — hanya 2 komponen

- **ShimmerButton** (`shimmer-button.tsx`): `shimmerDuration 3s`
  (`--speed`), spread **90deg** (`--spread`), band = conic-gradient dari
  `270deg − spread/2`, blur 2 px, animasi `ease-in-out infinite alternate`
  (translate 0 → 100cqw); titik aktif `active:translate-y-px`, durasi 300 ms.
- **NumberTicker** (`number-ticker.tsx`): spring `{damping 60, stiffness 100}`
  (mass default 1), delay 0, sekali saat masuk viewport.

→ Untuk Vikey: ambil **nilai**-nya (band 90–112°, durasi 1,2–3 s, ease in-out;
spring lembut untuk ticker) — BUKAN pola infinite loop (aturan Vikey: sekali
per scene).

### 2.6 ai/easings.net (**GPL-3.0 — konsep saja**)

Nilai cubic-bezier (fakta matematis; implementasi sendiri, jangan salin kode):

| Nama | cubic-bezier | Catatan pemakaian Vikey |
|---|---|---|
| easeOutCubic | `(0.33, 1, 0.68, 1)` | ≡ `cubicOut` (sudah ada di motion.ts) |
| easeOutExpo | `(0.16, 1, 0.3, 1)` | ≡ `expoOut` (sudah ada) |
| easeInOutCubic | `(0.65, 0, 0.35, 1)` | **baru** — padanan `power3.inOut`, untuk zoomWipe |
| easeOutBack | `(0.34, 1.56, 0.64, 1)` | ≡ `backOut(1.70158)` (sudah ada) |
| easeInOutSine | `(0.37, 0, 0.63, 1)` | alternatif halus untuk sweep |
| easeOutQuint | `(0.22, 1, 0.36, 1)` | alternatif masuk kartu yang lebih "duduk" |

### 2.7 animate-css/animate.css (**Hippocratic-2.1 — kosakata saja**)

Hanya daftar nama (tidak menyalin apa pun): kelompok entrance/exit —
`fadeIn/Up/Down/Left/Right(+Big)`, `zoomIn/Out`, `bounceIn/Out`,
`backIn/Out*`, `slideIn/Out*`, `rotateIn/Out*`, `flipIn/Out*`,
`lightSpeedIn/Out*`, attention: `pulse, shake, headShake, heartBeat, tada, wobble,
jello, rubberBand, swing`; specials: `hinge, jackInTheBox, rollIn, rollOut`.
→ Gunakan sebagai **cek kosakata** saat menamai preset baru (hindari nama ganda
bermakna beda).

### 2.8 awesome-ai-motion — DUA repo berbeda (kesimpulan investigasi)

- **gongnyang/awesome-ai-motion** (MIT, © 2026 gongnyang) — **inilah acuan lama
  di `docs/motion-audit.md`** ("katalog kartu, 637 kartu, 128 render done" cocok).
  Sumber kebenaran `index.json`; setiap kartu punya `params[]` (default+rentang),
  `ease`, `sources[]` per-konsep dengan lisensi, `ATTRIBUTIONS.md` 1.409 baris
  (klaim: semua implementasi orisinal MIT; GSAP hanya bundel Snippet, tidak
  disalin). Kartu relevan:

| Kartu | Parameter (default (rentang)) | Ease |
|---|---|---|
| `zoom-wipe` | durasi 0,65 s (0,5–1,0); scene depan scale 1→1,4 (1,2–1,6); scene belakang `clip-path: inset(0 100% 0 0)` → `inset(0 0 0 0)`; scale 1,4→1 | power3.inOut |
| `crossfade` | mulai 0,35 s (0,3–0,8); overlap 0,8 s (0,5–1,2); opacity A 1→0 & B 0→1 bersamaan | none |
| `ken-burns` | scale 1→1,12 (1,05–1,18); pan −28 px x, −18 px y (10–40); durasi 2,2 s (1,8–2,2) | none |
| `parallax` | travel kamera 240 px (160–300); kedalaman 0,3 / 0,6 / 1,2 (0,2–1,4); durasi 2,1 s | none |
| `light-sweep` | sudut 112° (100–125); lebar band 9% (200–360 px); pass 1,5 s (0,8–1,8) | power1.inOut |
| `word-pop-caption` | pop 160 ms (120–220); scale 0,85→1,08→1; 3 kata/halaman (2–5) | back.out(2) — sumber Remotion License → **konsep saja** |
| `karaoke-caption` | transisi sorot 150 ms (80–200); offset sinkron 0 ms (−50–50); warna sorot kontras ≥7:1; 4–6 kata/baris | power1.out |
| `count-up` | durasi 1,65 s (1,0–2,0); delay mulai 0,3 s; label unit muncul setelah angka mendarat (+0,37 s) | power2.out |

- **guanmo-ai/awesome-ai-motion** (MIT © 2026 观默/@guanmo_ai) — repo BERBEDA
  dengan nama mirip: galeri **811 kasus** video AI dari X/Twitter
  (`data/cases.json`). `THIRD_Party.md` menyatakan video/cover/prompt pihak
  ketiga **tidak** termasuk MIT. → hanya inspirasi arah; **dilarang** memakai
  medianya. Katalog kartu TIDAK ada di sini.

### 2.9 milesj/emojibase (MIT) — **temuan penting: TIDAK ada locale `id`**

28 locale tersedia (bn da de en es … th vi zh …); **tidak ada folder `id`**
(terdekat `ms` = Melayu). Implikasi: kata kunci emoji bahasa Indonesia tidak bisa
diambil dari emojibase. Alternatif: (a) katalog metafora kurasi Vikey sendiri
(keyword Indonesia manual — rekomendasi, lihat §4), atau (b) ambil anotasi CLDR
`id` dari `cldr-json` (perlu cek Unicode License — izin pakai dengan atribusi).

### 2.10 Aset: fluentui-emoji / phosphor / lucide / tabler (semua terverifikasi)

| Repo | Isi | Format | Konvensi path (untuk resolver) |
|---|---|---|---|
| microsoft/fluentui-emoji (MIT) | 1595 emoji; folder `assets/<CLDR Name>/` per gaya: `3D/` (**PNG 256×256**), `Color/`, `Flat/`, `High Contrast/` (SVG); skin tone `Default/Light/Medium-Light/Medium/Medium-Dark/Dark` | PNG + SVG | `metadata.json` berisi `cldr, glyph, unicode, group, keywords, tts` → nama file `snake_case(cldr)_3d.png`; konvensi id: `fe:<snake>_3d` |
| phosphor-icons/core (MIT) | 1512 ikon × 6 weight (thin/light/regular/bold/fill/duotone) | SVG | `assets/<weight>/<name>-<weight>.svg`; id: `ph:<name>-<weight>` |
| lucide-icons/lucide (ISC + MIT subset) | 1890 ikon SVG 24×24 stroke; tanpa brand logo | SVG | `icons/<kebab>.svg`; id: `lucide:<kebab>` |
| tabler/tabler-icons (MIT) | 6238 ikon (5184 outline + 1054 filled), 24×24 stroke 2px; termasuk `brand-*` | SVG | id: `tabler:<outline\|filled>/<name>` |

---

## 3. Gap analysis + usulan preset baru

### 3.1 Yang sudah tercakup di `motion.ts` (22 preset)

`none, fade, slideFromBottom/Left/Right, tiltSettle, drawLine, stampHit, popIn,
pulse, press, glow(kosong), alignLock, shake, stagger, maskReveal, wordStagger,
underlineDraw, lightSweep, perspectiveTilt, countUp, wordPop`.

| Celah (audit) | Status vs referensi | Kesimpulan |
|---|---|---|
| G2 transisi antar scene | `transitionOut` hanya enum `fade/none`, tidak dirender; OpenReels & gongnyang punya 2 pola teruji | **Preset baru: `fadeCross`, `zoomWipe`** |
| G5 caption per kata | `wordPop` ada (pop 160 ms 0.9→1.04→1, redup 0.3) — tapi pop "keras"; referensi punya 2 alternatif lebih halus + karaoke wipe | **Preset baru: `wordPopSoft`, `wordKaraoke`** |
| G9 shine CTA | `lightSweep` sudah ada (112°, 9%, 1500 ms, power1.inOut, 1×/scene) ≈ kartu `light-sweep` + magicui | **Cukup tuning param** (spread 90–112°, lebar 8–10%, 1200–1500 ms) — tanpa preset baru |
| G1 latar hidup | `bgDrift` (rencana Fase 5 §4.1) **belum ada** di `IMPLEMENTED_PRESETS`; referensi: ken-burns & parallax | **Selesaikan `bgDrift` + preset baru `kenBurns`, `parallax`** |
| countUp (G6) | sudah ada (1650 ms quadOut); tambahan dari referensi: delay 0,3 s + label unit muncul setelah angka mendarat | tuning param opsional |
| highlight aksen (G4) | `underlineDraw`/`highlightSweep` sudah direncanakan; referensi menambah opsi "kata aktif 110% + warna" ala minimal | cukup; tanpa preset baru |

### 3.2 Usulan preset baru (konsep; implementasi = Fase 2)

Semua tetap fungsi murni `(frame, fps, cue)`, hanya transform/opacity/
`clip-path: inset`, tanpa `Math.random()/Date.now()`. Enum `MotionPreset`,
`config/motion-presets.json` (dengan `conceptSource` + `licenseNote`), dan
`STORYBOARD_RENDERER_VERSION` naik per langkah.

| # | Preset | Signature | Parameter default (rentang) | Easing | Sumber konsep + lisensi | Celah |
|---|---|---|---|---|---|---|
| 1 | `fadeCross` | di level renderer: `crossfadePose(framesIntoTransition, durFrames) → {frontOpacity, backOpacity}` | mulai 350 ms sebelum akhir beat; overlap 800 ms (500–1200) | linear | gongnyang `crossfade` (MIT); OpenReels crossfade 18f (MIT) | G2 |
| 2 | `zoomWipe` | `zoomWipePose(f, durFrames) → {frontScale, backReveal, backScale}` | durasi 650 ms (500–1000); depan scale 1→1,4 (≤1,6); belakang `clip-path: inset(0 100% 0 0)`→`inset(0)`, scale 1,4→1 | `cubicInOut` ≡ easeInOutCubic `(0.65,0,0.35,1)` | gongnyang `zoom-wipe` (MIT; sumber gl-transitions/editly MIT) | G2 |
| 3 | `wordPopSoft` | seperti `wordPop` tapi style: `wordPopStyleSoft(frame, fps, startMs) → {opacity, scale}` | dur 220 ms (160–280); scale 0.96→1.03→1.0; kata belum diucapkan opacity 0.45 | cubicOut (out) lalu settle; tanpa overshoot | content-machine `wordAnimationMs 110–120, intensitas 0.55–0.65` + panduan spring claude-shorts (damping 10–15 = overshoot kecil) (MIT) | G5 |
| 4 | `wordKaraoke` | `karaokeFill(frame, startMs, endMs) → fill 0..1` per kata; render = lapisan teks aksen dengan `clip-path: inset(0 X% 0 0)` | fill mengikuti `word.start→word.end`; transisi tepi 150 ms (80–200); kata belum diucapkan opacity 0.4 | power1.out di tepi; progres linear | OpenReels `KaraokeSweep` + gongnyang `karaoke-caption` + content-machine preset `karaoke` (redup 0.6) (semua MIT) | G5 |
| 5 | `kenBurns` | `kenBurnsPose(frame, fps, beatDurFrames) → {scale, dx, dy}` | scale 1→1.12 (1.05–1.18); dx −28 px, dy −18 px (10–40); durasi = beat (min 1.8 s) | linear | gongnyang `ken-burns` (MIT); OpenReels zoom `0.15×intensity` (MIT) | G1 |
| 6 | `parallax` | `parallaxPose(frame, beatDurFrames, depth) → {dx}` | travel 240 px (160–300) × depth (0.2–1.4; lapisan 0.3/0.6/1.2); maks 3 lapis | linear | gongnyang `parallax` (MIT) | G1 |
| 7 | `bgDrift` | sesuai `docs/motion-selection.md` §2 #1 | driftPct ≤10%; scale 1.00→1.04 | linear | rencana lama + `ken-burns` versi lembut | G1 |
| – | `lightSweep` tuning | — | tambah param `spreadDeg` (90–112, default 112), `widthPct` (8–10), `durationMs` (1200–1500); tetap **1×/scene** | power1.inOut | magicui ShimmerButton (MIT) — ambil nilai, bukan loop | G9 |

**Aturan lint baru G11-extension**: `zoomWipe` ≤1 per video dan hanya antar-beat;
`kenBurns`/`parallax` hanya pada layer background/hero (bukan kartu);
`wordKaraoke` dan `wordPop*` tidak boleh bersama-sama aktif (pilih satu per video);
maksimum 4 preset masuk berbeda per video (aturan lama tetap).

**Catatan arsitektur transisi**: `fadeCross`/`zoomWipe` membutuhkan overlap dua
scene di renderer (Remotion: overlay akhir scene A + awal scene B; FFmpeg
fallback: `xfade`). Alternatif termurah: render transisi hanya sebagai efek pada
scene keluar (fade/zoom-out + wipe) tanpa memuat scene berikutnya. Keputusan
diperlukan — lihat §7 R4.

---

## 4. Desain `visualIntent` (schema + katalog)

### 4.1 Prinsip

- LLM **hanya memilih dari daftar tertutup** (metafora, emosi) + menyalin angka +
  kata kunci dari script. Ia tidak pernah menyebut path file, URL, atau nama aset
  bebas. Program yang memilih aset (resolver, §5).
- Hasil pilihan **disimpan di storyboard** (`resolvedVisual`) sebelum LOCKED →
  render 100% deterministik, tidak pernah me-resolve ulang.
- Aset hero hanya dari vendor berlisensi (§2.10) yang sudah di-index + divendor
  dengan file LICENSE.

### 4.2 Skema (usulan, Zod, strict)

```ts
// core/storyboard/visual-intent.ts (Fase 2)
export const Emosi = z.enum(["positif", "negatif", "urgent", "tenang", "percaya"]);

export const VisualIntentSchema = z.object({
  metafora: z.enum(METAPHOR_IDS),            // 45 id tertutup (§4.3)
  hero: IdAsset.optional(),                  // WAJIB salah satu kandidat metafora — dicek lint
  angka: z.object({
    value: z.number(),
    display: z.string().max(8),              // "35%", "2x", "Rp50rb"
  }).strict().optional(),                    // wajib diucapkan di VO (reuse voiceMentionsNumber)
  emosi: Emosi.optional(),
  kataKunci: z.array(z.string().max(24)).max(3).default([]), // kata dari script beat ini
  at: TokenRef.optional(),                   // cue token kata kunci
}).strict();

// Hasil resolver — disimpan di StoryboardSchema (sejajar `concept`):
export const ResolvedVisualSchema = z.object({
  source: z.enum(["kurasi", "tagSearch", "tipografi"]),
  assetId: z.string().max(60).optional(),    // "fe:rocket_3d" | "ph:rocket-launch-bold" | ...
  layoutPattern: z.enum(["heroCenter", "heroRightCard", "heroLeftCard",
                          "heroBackdrop", "heroStamp", "heroBadge", "heroRow", "typographic"]),
  alasan: z.string().max(120).optional(),    // jejak keputusan untuk review
}).strict();
```

Elemen render baru `type: "hero"` (PlacedShape + `assetId`, `fit: contain`,
ukuran akhir di `resolved` seperti elemen lain). `screen-demo` tetap pola
terpisah untuk screenshot UI nyata; hero = objek metaforis (emoji 3D / ikon).

### 4.3 Katalog metafora awal (45 entri — UMKM & iklan digital)

Konvensi aset: `fe:<snake>_3d` = fluentui-emoji 3D PNG; `ph:<name>-bold` =
phosphor bold SVG. Setiap metafora wajib punya ≥1 hero **ikon** (SVG, aman
dirender besar) — emoji 3D hanya jika ukuran hero ≤±320 px (lihat §7 R1).
Layout: `heroCenter`, `heroRightCard`, `heroLeftCard`, `heroBackdrop`,
`heroStamp` (di atas kartu, miring), `heroBadge` (kecil di dekat heading),
`heroRow` (mengikuti step-strip), `typographic`.

| id | Label | Pemicu (kata kunci VO) | Emosi | Hero #1 (ikon) | Hero #2 (emoji 3D) | Layout |
|---|---|---|---|---|---|---|
| tumbuh | pertumbuhan | omzet, naik, tumbuh, bertambah | positif | ph:trend-up-bold | fe:seedling_3d | heroCenter |
| roket | melesat | scaling, ekspansi, melesat, ekspor | positif | ph:rocket-launch-bold | fe:rocket_3d | heroCenter |
| neraca | untung-rugi | untung, rugi, seimbang, bandingkan | tenang | ph:scales-bold | fe:balance-scale_3d | heroCenter |
| dompet | biaya | biaya, modal, hemat, anggaran | tenang | ph:wallet-bold | fe:wallet_3d | heroRightCard |
| uangTerbang | bocor | bocor, boros, habis, terbuang | negatif | ph:money-bold | fe:money-with-wings_3d | heroCenter |
| celengan | tabungan | nabung, tabungan, sisihkan | positif | ph:piggy-bank-bold | fe:piggy-bank_3d | heroRightCard |
| magnet | tarik pelanggan | tarik, datang, antre, minat | positif | ph:magnet-bold | fe:magnet_3d | heroCenter |
| target | tepat sasaran | sasaran, tepat, akurat, segmen | percaya | ph:crosshair-bold | fe:bullseye_3d | heroCenter |
| lampuIde | ide | ide, strategi, solusi, trik | tenang | ph:lightbulb-bold | fe:light-bulb_3d | heroRightCard |
| keranjang | belanja | beli, checkout, order, keranjang | tenang | ph:shopping-cart-bold | fe:shopping-baskets_3d | heroRightCard |
| toko | toko online | toko, jualan, buka, etalase | positif | ph:storefront-bold | fe:department-store_3d | heroCenter |
| paket | stok/kirim | stok, kirim, produk, paket | tenang | ph:package-bold | fe:package_3d | heroRightCard |
| alarm | telat/cepat | telat, cepat, deadline, mepet | urgent | ph:alarm-bold | fe:alarm-clock_3d | heroCenter |
| obrolan | chat/CS | chat, balas, tanya, cs | tenang | ph:chat-circle-text-bold | fe:speech-balloon_3d | heroRightCard |
| megafon | promosi | iklan, promosi, campaign, sebar | percaya | ph:megaphone-bold | fe:megaphone_3d | heroCenter |
| sirene | krisis | krisis, darurat, bahaya, masalah | urgent | ph:siren-bold | fe:police-car-light_3d | heroStamp |
| racikan | resep | resep, formula, cara, bahan | tenang | ph:flask-bold | fe:test-tube_3d | heroRightCard |
| tangga | bertahap | tahap, langkah, bertahap, progres | tenang | ph:steps-bold | fe:ladder_3d | heroRow |
| peta | jangkauan | jangkauan, pasar, lokasi, wilayah | tenang | ph:map-trifold-bold | fe:round-pushpin_3d | heroRightCard |
| kunci | kunci | kunci, rahasia, akses, solusi | percaya | ph:key-bold | fe:key_3d | heroCenter |
| corong | funnel | funnel, seleksi, saring, alur | tenang | ph:funnel-bold | tabler:outline/filter | heroRow |
| gunung | tantangan | sulit, tantangan, puncak, berat | negatif | ph:mountains-bold | fe:mountain_3d | heroBackdrop |
| badai | gejolak | turun, anjlok, goyah, krisis | negatif | ph:cloud-lightning-bold | fe:cloud-with-lightning_3d | heroStamp |
| pelangi | harapan | membaik, sembuh, harapan, cerah | positif | ph:rainbow-cloud-bold | fe:rainbow_3d | heroCenter |
| bintang | rating | rating, review, bintang, unggul | percaya | ph:star-fill | fe:star_3d | heroStamp |
| jempol | disetujui | setuju, disetujui, rekomendasi, boleh | positif | ph:thumbs-up-bold | fe:thumbs-up_3d | heroStamp |
| jabatTangan | mitra | mitra, kolaborasi, kerja sama, sepakat | percaya | ph:handshake-bold | fe:handshake_3d | heroCenter |
| rodaGigi | otomatis | otomatis, sistem, proses, mesin | tenang | ph:gear-bold | fe:gear_3d | heroRightCard |
| robot | AI | ai, robot, bot, otomasi | tenang | ph:robot-bold | fe:robot_3d | heroCenter |
| ponsel | mobile | ponsel, hp, aplikasi, scroll | tenang | ph:device-mobile-bold | fe:mobile-phone_3d | heroRightCard |
| amplop | email | email, kirim, follow up, sapaan | tenang | ph:envelope-simple-bold | fe:e-mail_3d | heroRightCard |
| lonceng | notifikasi | notifikasi, pengingat, kabar, siaga | urgent | ph:bell-ringing-bold | fe:bell_3d | heroCenter |
| kalender | konsisten | jadwal, rutin, konsisten, mingguan | percaya | ph:calendar-check-bold | fe:calendar_3d | heroRightCard |
| jamPasir | waktu terbuang | lama, menunggu, terbuang, molor | negatif | ph:hourglass-medium-bold | fe:hourglass-done_3d | heroCenter |
| api | viral | viral, trending, ramai, panas | urgent | ph:fire-bold | fe:fire_3d | heroCenter |
| bolaKristal | prediksi | prediksi, ramal, tren, akan | tenang | ph:eye-bold | fe:crystal-ball_3d | heroRightCard |
| teleskop | riset | riset, teliti, temuan, cek | tenang | ph:binoculars-bold | fe:telescope_3d | heroRightCard |
| koin | ROI | untung, roi, keuntungan, harga | positif | ph:coins-bold | fe:coin_3d | typographic (angka) |
| papanSkor | metrik | metrik, kpi, skor, angka | tenang | ph:clipboard-text-bold | fe:clipboard_3d | typographic (angka) |
| trofi | menang | menang, juara, capai, berhasil | positif | ph:trophy-bold | fe:trophy_3d | heroCenter |
| kompas | arah | arah, posisi, strategi, fokus | tenang | ph:compass-bold | fe:compass_3d | heroRightCard |
| kupon | promo | diskon, promo, gratis, penawaran | positif | ph:ticket-percent-bold | fe:label_3d | heroCenter |
| emberBocor | churn | hilang, churn, kabur, tinggalin | negatif | ph:drop-half-bold | fe:potable-water_3d | heroCenter |
| jangkar | stabil | stabil, aman, andal, tepercaya | percaya | ph:anchor-bold | fe:anchor_3d | heroCenter |
| percikan | peluang | peluang, potensi, awal, mulai | positif | ph:sparkle-bold | fe:sparkles_3d | heroCenter |

Aturan katalog: setiap entri punya `heroes[]` (1–2), `triggers[]`, `emosi`,
`layout` — disimpan sebagai data (`config/visual-metaphors.json`), enum
`METAPHOR_IDS` dibangkitkan dari katalog (pola sama dengan `motion-presets.json`).
Katalog adalah SUMBER kata kunci Indonesia (menggantikan emojibase `id` — §2.9).

---

## 5. Resolver aset — urutan fallback

Deterministik pada langkah produksi (bukan saat render); hasil disimpan
(`resolvedVisual`) → LOCKED → render hanya membaca.

```
resolveVisual(beat) :
  1. KURASI  — skor overlap kata(beat.vo, metafora.triggers)  [heuristik sama dgn rankAssetsForBeat]
     skor ≥ 1  → hero = kandidat #1 (atau #2 bila #1 tak ada di vendor)
                → source="kurasi", layoutPattern dari katalog
  2. TAG SEARCH + LLM — bila skor 0:
     kandidat = 5 aset top dari indeks tag (fe/ph/lucide/tabler) by overlap kata kunci beat
     LLM (production agent) memilih 1 dari 5 id — schema: z.enum(kandidat) → id lain = invalid
     valid → source="tagSearch"        gagal 3× → turun ke 3
  3. TIPOGRAFI — tanpa aset:
     bila beat punya angka → slot countUp besar; selain itu kata kunci display besar
     → source="tipografi", layoutPattern="typographic"
  simpan {source, assetId, layoutPattern, alasan} → resolvedVisual (stabil di-cache & LOCKED)
```

- Fallback 2 boleh dipanggil hanya pada tahap GENERATING (bukan repair) agar
  determinisme antar-render terjaga; hasil pertama yang valid dipakai permanen.
- `alasan` = string pendek deterministik (mis. `"cocok: 'iklan'→megafon"`) —
  untuk quality review & audit, bukan prosa LLM.
- Vendor: skrip satu kali menyalin file aset terpilih ke `assets/visual/<id>/`
  **beserta file LICENSE sumbernya** (aturan keras #3) + manifest
  `assets/visual/manifest.json` (id → file, sumber, lisensi, tag, ukuran).
  Lint menolak assetId yang tidak ada di manifest.

---

## 6. Usulan aturan quality review baru (visual ↔ script)

Gerbang deterministik dulu (lint/pipeline), LLM judge kemudian:

| Aturan | Cek | Aksi bila gagal |
|---|---|---|
| `VISUAL_MISMATCH` | tag aset hero ∩ kata VO beat = 0 (heuristik overlap kata §5) | wajib-`tagSearch` → repair; `kurasi` → warning + masuk scene_reviews |
| `HERO_BUKAN_KANDIDAT` | `hero` ∉ `heroes[]` metafora | fail validasi (tak pernah sampai review) |
| `EMOSI_BERTENTANGAN` | emosi urgent/negatif tapi hero bertanda positif (mis. pelangi) | ganti ke kandidat lain → kalau tak ada, tipografi |
| `HERO_GANDA` | >1 elemen hero per beat | lint fail |
| `HERO_TANPA_LISENSI` | assetId tidak di manifest lisensi | lint fail |
| `ANGKA_TIDAK_DI_VO` | `intent.angka` tidak diucapkan VO beat (reuse `voiceMentionsNumber`) | fail (aturan lama diperluas) |
| `TIPOGRAFI_KOSONG` | source=tipografi tapi beat tanpa angka & tanpa kata kunci ≥4 huruf | pilih ulang fallback |
| (LLM) `VISUAL_SEMANTIK` | Review Agent menerima ringkasan `metafora → aset (source, alasan)` + VO; menilai "apakah visual menjelaskan kalimat" | `scene_reviews[].action = "repair"` seperti mekanisme lama |

Semua aturan baru masuk `video/qa/timeline-lint.ts` (gaya `DEAD_AIR`,
`TEXT_OVERLAP` yang sudah ada) + laporan `GET /videos/:id/report`.

---

## 7. Risiko & keputusan yang saya butuhkan (BERHENTI DI SINI)

| # | Risiko / pertanyaan | Opsi | Rekomendasi |
|---|---|---|---|
| R1 | Emoji 3D hanya **PNG 256×256** — hero besar (>320 px) akan lembut | (a) hero besar = ikon SVG, emoji 3D hanya ≤320 px / stiker; (b) terima lembut | **(a)** |
| R2 | emojibase **tanpa locale `id`** | (a) katalog metafora kurasi sebagai sumber keyword ID (dikelola manual); (b) ambil CLDR `id` dari cldr-json | **(a)** — katalog §4.3 sudah jadi sumbernya |
| R3 | Gaya emoji 3D (berwarna, glossy) vs style bible flat Vikey | (a) campur terkendali (hero saja); (b) ikon saja dulu | **(a)** dengan lint `HERO_GANDA` + batas 1 hero/beat |
| R4 | Transisi antar scene butuh **overlap dua scene** di renderer (Remotion & FFmpeg fallback) | (a) efek pada scene keluar saja (murah, tanpa overlap); (b) overlap penuh ala gongnyang/OpenReels | **(a) dulu** (`fadeOutZoom` + wipe) → (b) bila hasil kurang |
| R5 | `wordKaraoke` butuh `endMs` per kata; aligner `heuristic-trimmed` proporsional → sweep bisa patah | default `wordKaraoke` hanya bila `WORD_ALIGNER=whisper`; selain itu `wordPopSoft` | ya, aturan pemilihan di program (bukan LLM) |
| R6 | magicui shimmer = loop infinite; aturan Vikey lightSweep 1×/scene | pertahankan 1×/scene | **pertahankan** |
| R7 | Ukuran vendor aset | (a) vendor per-katalog (~100 file) + manifest; (b) full fluentui (besar) | **(a)** |
| R8 | easings.net GPL-3.0 | hanya nilai bezier (fakta), tulis ulang fungsi | sudah jadi kebijakan; catat di ATTRIBUTION |
| R9 | Dua repo "awesome-ai-motion" | docs lama menulis gongnyang (MIT, katalog kartu) — **benar**; guanmo-ai = galeri kasus, medianya dilarang | pakai gongnyang sebagai kartu; guanmo hanya inspirasi |
| R10 | Enum metafora baru = kontrak LLM baru (prompt + schema + mock + test) | tambah bertahap; retry 3× sudah ada | mulai 45 entri; evaluasi tingkat kegagalan validasi |
| R11 | `kenBurns` scale 1,12 vs `driftPct` ≤10% (moodboard "bergeser 2%") | kenBurns hanya layer hero/dekor, latar tetap `bgDrift` | **ya** |
| R12 | lucide ISC + subset MIT Feather | simpan KEDUA notice di vendor LICENSE | wajib |
| R13 | `visualIntent` + elemen `hero` = perubahan `StoryboardSchema` (v2.0 → v2.1) | bump schema + `STORYBOARD_RENDERER_VERSION` + golden baru | ya, satu langkah terakhir di Fase 2 |

## 8. Gerbang Fase 1

- ✔ 14 repo di-clone read-only di luar repo; lisensi dibaca sendiri dari file LICENSE.
- ✔ Tidak ada kode eksternal yang disalin ke Vikey (hanya nilai parameter + kosakata nama).
- ✔ Celah dipetakan ke preset/usulan konkret dengan parameter & lisensi (§3).
- ✔ visualIntent + katalog 45 metafora + resolver 3 tingkat + aturan review baru (§4–§6).
- ⏸ **Menunggu persetujuan** atas §7 (minimal R1, R2, R4, R7, R10) sebelum Fase 2.
