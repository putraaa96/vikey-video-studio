# Mematikan layanan Vikey (data tetap aman di volume).
Set-Location (Split-Path -Parent $PSScriptRoot)
docker compose stop
Write-Host "`nVikey dimatikan. Data tetap tersimpan." -ForegroundColor Green
Start-Sleep -Seconds 2
