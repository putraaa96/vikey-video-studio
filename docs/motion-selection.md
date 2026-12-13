# Seleksi preset gerak (Fase 5)

Tahap 2. Input: `docs/motion-audit.md` (celah G1–G11). **Tidak mengubah kode.**
Acuan: kartu `awesome-ai-motion` v0.1.0 — **hanya nilai parameter dan easing**, kode
ditulis ulang sebagai fungsi murni Remotion. Semua kartu terpilih berstatus
`render: "done"` kecuali dicatat.

## 1. Filter seleksi

Preset lolos bila: (a) hanya transform/opacity/`clip-path: inset` (berlaku untuk **preset katalog**;
animasi path/Lottie pada ikon kecil diatur terpisah di `docs/motion-audit.md` §2, dilonggarkan 2026-10-13); (b) deterministik
dari `(frame, cue)`; (c) tidak butuh elemen/pola baru selain slot kecil;
(d) menutup minimal satu celah audit; (e) sumbernya konsep (tanpa salin kode).

**Ditolak** (melanggar §4.3 atau berat): particle-image-reveal (canvas), shader-wipe
(WebGL), blur-reveal (filter), giant-mask-reveal (SVG mask besar), perspective-grid
/ popup-book / portal-reveal (WebGL/CSS 3D kompleks), word-pop-caption sebagai
**kode** (Remotion License), speech-bubble-reveal (CC-BY-NC-SA), card-stack-shuffle
(sumber Commons Clause; status `planned`).

## 2. Preset terpilih (10)

Durasi/easing = nilai default kartu, dikonversi ke ms dan `Easing` Remotion;
dapat disetel lewat `params` bernilai angka.

| # | Preset (id internal) | Kartu acuan | Celah | Pola/tipe target | Parameter default (rentang) | Easing | Lisensi konsep |
|---|---|---|---|---|---|---|---|
| 1 | `bgDrift` | `parallax` (+`ken-burns`) | G1 | latar semua pola | geser 28 px × 18 px / 2,2 dtk → disesuaikan `driftPct` (≤ 10%); `scale` 1,00→1,04 | linear | `parallax`: sumber campuran → konsep saja; `ken-burns`: BSD-2/own |
| 2 | `stagger` | `stagger` | G7 | step-strip, flow-cards, compare-cards (anak) | jeda 60 ms (40–100), durasi 550 ms (350–700), jarak 24 px (16–40) | power3.out → `Easing.out(Easing.cubic)` | Apache-2.0 |
| 3 | `maskReveal` | `mask-reveal` | G3, G8 | heading, kartu `title`, chat window | geser 110% (100–120), durasi 1050 ms (600–1200), start `clip-path: inset(0 0 100% 0)` → `inset(0)` | power3.out | Apache-2.0/konsep |
| 4 | `wordStagger` | `char-stagger` (per **kata**, bukan per huruf) | G3 | heading ≤ 5 kata | jeda 90 ms antar kata, naik 32 px (32–80), durasi 620 ms | power3.out | Apache-2.0 |
| 5 | `underlineDraw` | `underline-draw` | G4 | kata beraksen di heading | durasi 1350 ms (700–1500), tebal 6 px (3–8), `scaleX 0→1` (bukan dashoffset) | linear | konsep (campur MIT/Apache) |
| 6 | `highlightSweep` | `highlight-sweep` | G4 | kata beraksen (alternatif #5, pilih salah satu per video) | durasi 1350 ms, tinggi 66 px (40–75), `scaleX 0→1` | power1.inOut | konsep Apache-2.0 |
| 7 | `countUp` | `count-up` | G6 | slot angka baru di `statement`/`compare` (opsional) | durasi 1650 ms (1000–2000), nilai ≥ 1; tahan akhir ≥ 500 ms | power2.out | konsep campur → tulis ulang |
| 8 | `lightSweep` | `light-sweep` | G9 | tombol CTA, tombol `primary` | sudut 112°, lebar 9% panel, durasi 1500 ms (800–1800), **sekali per scene** | power1.inOut | konsep MIT/unknown → tulis ulang |
| 9 | `perspectiveTilt` | `perspective-tilt` | G7 | kartu hasil/bukti (compare, flow) | `perspective` 1400 px (≥ 900), `rotateX` 55° → hanya **8–14°** (versi ringan untuk kartu) | power2.inOut | konsep Apache/MIT |
| 10 | `wordPop` (caption) | `word-pop-caption` (**konsep saja**) | G5 | caption | pop 160 ms (120–220), scale 0,85→1,08→1 (≤ 1,15), 2–5 kata per halaman | `Easing.back(2)` | Remotion License → **tidak** dipakai kodenya |

Penutup celah yang **bukan** preset (dikerjakan sebagai bagian integrasi):
- **G2 `transitionOut`**: render `fade` 200 ms di akhir scene dari `transitionOut` yang sudah ada; atau `zoom-wipe` (`zoom-wipe`: 650 ms, scale 1→1,4, ≤ 1,6) hanya antar-beat bila diaktifkan.
- **G10**: implementasikan `glow` (opacity bayangan) atau hapus dari enum; pakai `alignLock` di compare-cards.
- **G11**: aturan lint — preset ada di katalog; maksimum 4 preset *masuk* berbeda per video; `lightSweep` ≤ 1 per scene; `countUp` hanya bila ada angka.

## 3. Pemetaan preset → pola (maksimum 2–4 per pola)

Program yang memilih; LLM tidak melihat daftar ini.

| Pola | Judul | Elemen utama | Penekanan | Latar |
|---|---|---|---|---|
| `chat-demo` | `wordStagger` | chat: `maskReveal`; bubble: `slideFromRight`/`popIn` | tombol: `pulse` + `lightSweep` | `bgDrift` |
| `compare-cards` | `maskReveal` | kartu: `stagger` (+`alignLock` bila `link`) | stempel: `stampHit`; kata aksen: `underlineDraw` | `bgDrift` |
| `step-strip` | `wordStagger` | langkah: `stagger`; hasil: `tiltSettle` | konektor `drawLine` | `bgDrift` |
| `flow-cards` | `maskReveal` | node: `stagger` + `drawLine` | `perspectiveTilt` pada node terakhir (opsional) | `bgDrift` |
| `handoff` | `wordStagger` | tip: `popIn`; target: `maskReveal`; sumber: `tiltSettle` | `drawLine` | `bgDrift` |
| `cta` | `maskReveal` | handle: `fade`; tombol: `popIn` | `lightSweep` + `pulse` | `bgDrift` |
| `statement` | `wordStagger` | kartu: `tiltSettle` | `highlightSweep` | `bgDrift` |
| (semua) caption | `wordPop` bila ≥ 3 kata/halaman, selain itu `fade` | | | |

## 4. Urutan implementasi (gerbang per langkah)

1. **`bgDrift` + `transitionOut`** (G1, G2): tanpa preset baru di schema; risiko terendah; gerbang: `test-determinism` + still golden tidak berubah (drift 0 pada frame 0).
2. **Katalog data + skema Zod** (`config/motion-presets.json`, `core/motion/preset-schema.ts`) memuat 10 preset di atas + `conceptSource`/`licenseNote`/`version`; enum `MotionPreset` dibangkitkan dari katalog; gerbang: tes skema.
3. **`stagger`, `maskReveal`, `wordStagger`** di `motion.ts` + ubah `patterns.ts`; gerbang: 10 kasus `test-patterns` + golden 9 beat; naikkan `STORYBOARD_RENDERER_VERSION`.
4. **`underlineDraw`/`highlightSweep`, `lightSweep`, `perspectiveTilt`**; gerbang: golden frame awal/tengah/akhir per preset.
5. **`wordPop` caption** (memakai `wordTimings` scene); gerbang: caption tetap sama dengan seluruh VO (lint).
6. **`countUp`** + slot angka opsional di pola; paling akhir karena menyentuh skema pola.
7. **Lint G11**.

## 5. Gerbang Tahap 2

- Setiap preset punya celah, pola target, parameter, easing, dan catatan lisensi: ✔ (tabel §2).
- Setiap preset lolos cek §4.3 (transform/opacity/`clip-path: inset`): ✔ — kecuali yang ditolak di §1.
- Tidak ada kode eksternal yang disalin: ✔.
- Keputusan yang masih terbuka: (a) `underlineDraw` vs `highlightSweep` sebagai default
  aksen; (b) apakah `transitionOut` antar-beat memakai fade atau `zoom-wipe`; (c) boleh
  tidaknya slot angka `countUp` menambah field di skema pola.
