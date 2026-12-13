# Menyalakan Vikey Video Studio: Docker Desktop -> compose up -> tunggu API siap -> buka browser.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$url = "http://127.0.0.1:8080"

function Step($m) { Write-Host "`n>> $m" -ForegroundColor Cyan }
function Fail($m) { Write-Host "`nGAGAL: $m" -ForegroundColor Red; Read-Host "Tekan Enter untuk menutup"; exit 1 }

function Docker-Ready { docker info *> $null; return ($LASTEXITCODE -eq 0) }

Step "Memeriksa Docker"
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Fail "Docker belum terpasang." }
if (-not (Docker-Ready)) {
  $exe = "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe"
  if (-not (Test-Path $exe)) { Fail "Docker Desktop tidak ditemukan di $exe. Jalankan manual lalu coba lagi." }
  Write-Host "Docker belum jalan, menyalakan Docker Desktop (bisa 1-2 menit)..."
  Start-Process $exe
  $deadline = (Get-Date).AddMinutes(4)
  while (-not (Docker-Ready)) {
    if ((Get-Date) -gt $deadline) { Fail "Docker tidak siap dalam 4 menit." }
    Start-Sleep -Seconds 3
  }
}

Step "Menyalakan layanan (tanpa build ulang)"
docker compose up -d --no-build
if ($LASTEXITCODE -ne 0) { Fail "docker compose gagal. Jika image belum ada, jalankan 'npm run deploy' sekali." }

Step "Menunggu API siap"
$deadline = (Get-Date).AddMinutes(3)
$ok = $false
while ((Get-Date) -lt $deadline) {
  try { $r = Invoke-WebRequest "$url/health" -UseBasicParsing -TimeoutSec 3; if ($r.StatusCode -eq 200) { $ok = $true; break } } catch {}
  Start-Sleep -Seconds 2
}
if (-not $ok) { Fail "API tidak menjawab di $url/health. Lihat log: docker compose logs api" }

Step "Siap. Membuka $url"
Start-Process $url
Start-Sleep -Seconds 2
