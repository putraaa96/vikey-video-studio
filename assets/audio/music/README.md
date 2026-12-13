# Perpustakaan musik

Letakkan 3–5 lagu instrumental (≥ 90 detik, mood berbeda) di folder ini, lalu daftarkan:

```bash
npx tsx scripts/add-music-track.ts --file calm-pulse-01.mp3 --id calm-pulse-01 \
  --title "Calm Pulse" --mood calm --bpm 92 \
  --license-source "Pixabay" --license-url "https://pixabay.com/music/..." \
  --license-type "Pixabay Content License" --attribution-required false
```

Skrip menghitung durasi, loudness, dan sha256, lalu menulis `library.json`.
Cek lisensi PER FILE saat mengunduh (syarat berubah-ubah) dan simpan id trek + bukti
lisensinya (`--proof-file`). "Bebas royalti" tidak selalu bebas klaim Content ID.
File audio tidak ikut git (lihat .gitignore); `library.json` ikut.
