# Patch media + voice Vikey

Patch ini dipasang pada folder Vikey yang **sudah berjalan**. Ia tidak menimpa
`docker-compose.yml`, migrasi Prisma, database, ataupun API key. Dua file kode
diganti setelah hash file asal cocok; file lama dicadangkan otomatis.

## Perubahan

- FFmpeg memakai foto atau video per adegan. Prioritas: isi folder `media/`,
  kemudian URL aset dari pencarian Pexels/Pixabay atau placeholder gambar.
  Jika media tidak dapat diunduh atau dibaca, adegan memakai latar warna dan
  mencatat peringatannya pada log worker.
- Voice over `local` menggunakan eSpeak NG untuk menghasilkan WAV yang
  terdengar tanpa API key. Suaranya sintetis, berguna untuk menguji alur.
  `VOICE_PROVIDER=elevenlabs` tetap didukung jika nanti tersedia API key.
- Durasi setiap adegan dipertahankan saat audio lebih pendek dari videonya.
  Video lokal diputar ulang sampai durasi adegan terpenuhi, foto ditahan
  sepanjang adegan.
- Provider voice yang dipilih secara eksplisit akan menghasilkan error bila
  gagal, sehingga job tidak diam-diam menjadi video bisu.

## Pemasangan di Windows

1. Ekstrak ZIP **di dalam** `vikey-video-studio-v1-full`.
   Akan muncul folder `vikey-media-patch` di samping `Dockerfile`.
2. Buka PowerShell di folder utama Vikey, lalu jalankan:

   ```powershell
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File ".\vikey-media-patch\apply.ps1"
   ```

3. Untuk visual yang kamu pilih sendiri, taruh file `.jpg`, `.png`, `.webp`,
   `.mp4`, `.mov`, atau `.webm` dalam folder `media`. Beri nama
   `01-hook.mp4`, `02-penjelasan.jpg`, dan seterusnya. Urutan nama file
   menentukan urutan adegan; bila file lebih sedikit dari adegan, file akan
   dipakai berulang. Simpan file sebelum build agar masuk ke image Docker.
4. Jalankan:

   ```powershell
   docker compose up -d --build
   ```

   Build pertama menginstal eSpeak NG dan mungkin lebih lama. Selanjutnya,
   setiap kali kamu menambah atau mengganti file di `media`, jalankan
   `docker compose up -d --build` lagi.

## Satu kali uji

```powershell
$body = '{"title":"3 Kesalahan Digital Marketing yang Membakar Budget","audience":"marketer pemula","duration":"auto"}'
$job = Invoke-RestMethod -Uri "http://localhost:8080/videos" -Method POST -ContentType "application/json" -Body $body
Write-Host "Job ID: $($job.id)"
Start-Sleep -Seconds 30
Invoke-RestMethod -Uri "http://localhost:8080/videos/$($job.id)/status" | Format-List
```

Jika status masih `RENDERING`, ulangi hanya baris status. Untuk melihat
penyebab kegagalan, jalankan `docker compose logs agent-worker --tail=100`.
Job lama tidak perlu dijalankan ulang; buat satu job baru setelah build.

## Batasan yang masih ada

- eSpeak NG terdengar seperti suara komputer. Untuk suara yang alami, pilih
  `VOICE_PROVIDER=elevenlabs` dan isi `ELEVENLABS_API_KEY` di file env yang
  dipakai Compose, lalu jalankan `docker compose up -d --force-recreate`.
- Jika `media/` kosong, gambar placeholder dari internet mungkin tidak
  berhubungan dengan isi naskah. Sumber aset yang relevan memerlukan media
  yang kamu sediakan atau API key Pexels/Pixabay.
- Agen naskah masih memakai `USE_MOCK_PROVIDERS=true`. Agar isi naskah
  mengikuti topik secara cerdas, perlu provider AI yang aktif dan konfigurasi
  model valid. Patch ini hanya memperbaiki media dan audio hasil render.
- ZIP ini adalah **patch**, bukan pengganti seluruh folder proyek. Jangan
  mengekstraknya dengan menimpa file proyek secara manual.

## Pemulihan

Pemasang mencetak lokasi folder `vikey-backup-YYYYMMDD-HHmmss`. File
`video/renderer/index.ts`, `video/voice-engine/index.ts`, `Dockerfile`,
dan file env yang ada sebelum pemasangan tersimpan di situ. Jika perlu
mengembalikan versi sebelumnya, salin file cadangan ke lokasi semula dan
jalankan `docker compose up -d --build`.
