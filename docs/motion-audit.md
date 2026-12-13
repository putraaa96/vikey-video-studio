# Motion audit (Fase 5 — preset gerak)

Tahap 1 dari rencana motion-presets. **Tidak mengubah kode.** Tanggal: 2026-10-11.
Acuan eksternal: `gongnyang/awesome-ai-motion` v0.1.0 (637 kartu, 128 punya klip
`render: "done"`). Diambil dari `index.json` + `ATTRIBUTIONS.md`, disimpan di luar
repo Vikey (folder temp sesi). Repo itu **bukan** dependensi.

## 1. Inventaris gerak Vikey (storyboard v2)

Sumber kebenaran: enum `MotionPreset` di `core/storyboard/schema.ts`; implementasi
di `remotion/src/storyboard/motion.ts`; pemakaian di `core/storyboard/patterns.ts`.

| Preset | Diimplementasi (`motion.ts`) | Dipakai pola (`patterns.ts`) | Catatan |
|---|---|---|---|
| none, fade | ya | fade ×4 | |
| slideFromBottom/Left/Right | ya | slideFromBottom (heading), slideFromRight (bubble keluar) | Left belum dipakai pola |
| tiltSettle | ya | card (semua pola) | Dipakai di hampir semua kartu → monoton |
| popIn | ya | bubble masuk, stiker, tombol CTA | |
| stampHit | ya | stempel `ok` | |
| drawLine | ya (konektor menggambar sendiri) | konektor | |
| pulse / press | ya (aksi) | tombol chat, CTA | |
| shake | ya (aksi) | compare "Hasil AI" (fixture) | |
| alignLock | ya | fixture golden beat 8 | Tidak dibangun oleh `patterns.ts` |
| glow | **hanya visible**, tanpa efek | – | Enum ada, perilaku kosong |

Gerak lain di luar preset:
- Transisi scene (template lama): `SceneTransition.tsx` (`fade`/`slide`/`wipe`, wipe = `clipPath: inset`). **Tidak dipakai** scene storyboard.
- Antar scene storyboard: potongan keras (concat FFmpeg).

## 2. Aturan keras yang berlaku

1. **Larang efek runtime yang mahal; animasi bentuk pada ikon kecil BOLEH** — §4.3 PROMPT-v2.
   *Dilonggarkan 2026-10-13 atas keputusan pemilik proyek.* Alasan asli §4.3 adalah waktu
   render (hambatan utama), bukan gaya; ringkasan lama "hanya transform/opacity" terlalu sempit
   dan membatasi gerak interaktif.
   - **Dilarang** (mahal/tidak deterministik): blur, `filter` (termasuk filter SVG), `backdropFilter`,
     bayangan besar/berlapis, canvas, WebGL/shader, partikel, `Math.random()`/`Date.now()`.
   - **Boleh**: `transform`, `opacity`, `clip-path: inset`, **dan animasi path/bentuk SVG pada ikon
     kecil** (mis. Lottie lewat `@remotion/lottie`), selama digerakkan murni dari frame.
   - **Syarat membuka jalur Lottie/path**: (a) lisensi aset diverifikasi per file; (b) waktu render
     satu scene dengan ikon animasi diukur (`scripts/bench-remotion.ts`) dan batas ukuran/jumlah
     ikon per beat ditetapkan dari angka itu; (c) lulus tes determinisme.
   - Preset katalog (`config/motion-presets.json`) tetap hanya transform/opacity/clip-path; jalur
     path/Lottie dipakai untuk **aset ikon**, bukan preset masuk elemen.
2. **LLM tidak menulis preset, koordinat, easing, durasi.** Preset dipilih program di `buildPattern`.
3. **Deterministik:** fungsi murni `(frame, fps, cue)`; tanpa `Math.random()`/`Date.now()`; `elementPose` sudah memenuhi ini (lulus `test-determinism.ts`).
4. **Tidak ada reflow:** komponen membaca `resolved`; gerak hanya pada pembungkus.
5. **Cache:** setiap perubahan tampilan preset wajib menaikkan `STORYBOARD_RENDERER_VERSION`.

## 3. Celah (bernomor)

| # | Celah | Bukti | Dampak |
|---|---|---|---|
| G1 | `background.driftPct` ada di schema tapi **tidak dirender** | `schema.ts:314`; tak ada pembaca di `remotion/src` | Latar statis, video terasa datar; spesifikasi moodboard menyebut "bergeser 2% pelan" |
| G2 | `transitionOut` ada di schema, **tidak dirender**; antar scene potong keras | `schema.ts:317`; tak ada pembaca | Sambungan antar beat kasar |
| G3 | Judul masuk selalu `slideFromBottom` sebagai blok | `patterns.ts` heading | Kurang ritme; tidak ada gerak per kata |
| G4 | Kata beraksen berwarna tapi tanpa gerak sorot | `accentText` statis | Penekanan hanya warna |
| G5 | Caption statis sepanjang beat | `StoryboardCaption` | `wordTimings` ada (karaoke bisa), tidak dipakai |
| G6 | Tidak ada preset angka (count-up); tak ada slot angka di pola | – | Beat yang menyebut jumlah/persen tak punya peragaan |
| G7 | `tiltSettle` hampir semua kartu | `patterns.ts` | Irama seragam antar pola |
| G8 | Tak ada preset "reveal terarah" (mask/wipe) untuk kartu/chat | – | Chat window selalu tilt, tak ada pembukaan isi |
| G9 | Tombol CTA hanya `popIn` + `pulse` | `patterns.ts` cta | Tak ada "kilau" penutup |
| G10 | `glow` tanpa implementasi; `alignLock` tak dipakai pola | `motion.ts` | Enum menjanjikan lebih dari yang ada |
| G11 | Lint tidak memeriksa preset (hanya enum Zod) dan tak ada batas keragaman | `lint.ts` | Tak ada jaminan irama per video |

## 4. Risiko lisensi (ringkas)

Karya asli repo acuan MIT dan **tidak ada kode pihak ketiga di `effects/`**, tetapi
kartu mengutip sumber konsep berlisensi campur (lihat `ATTRIBUTIONS.md`):

- Dapat dipakai sebagai **konsep/parameter**: Apache-2.0, MIT, BSD, "own", "개념 인용".
- **Hindari menjadikan sumber kode**: react-bits (MIT + Commons Clause), 3b1b (CC-BY-NC-SA), particlesGL (berbayar), Hover (komersial berbayar), animate.css (Hippocratic), Remotion License (custom, mis. `word-pop-caption`).
- **GSAP**: snippet kartu berbasis GSAP Standard License. **Tidak disalin**; kita
  menulis ulang sebagai fungsi `interpolate` Remotion dari parameter angka.

Kebijakan: implementasi sendiri dari nilai parameter (durasi, jarak, easing); catat
`conceptSource` + `licenseNote` per preset di katalog; jangan menyalin snippet.

## 5. Gerbang Tahap 1

Daftar celah G1–G11 bernomor di atas; tidak ada kode yang diubah. → lanjut
`docs/motion-selection.md`.
