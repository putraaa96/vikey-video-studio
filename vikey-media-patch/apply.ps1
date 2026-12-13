param([string]$ProjectPath = ".")

$ErrorActionPreference = "Stop"
$root = (Resolve-Path $ProjectPath).Path
$patchRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$targets = @(
    @{ Relative = "video/renderer/index.ts"; Hash = "469C817AE7A35F55C8CBCA3CDDD05068F9EA4C6501491F19D665299871B9EA35" },
    @{ Relative = "video/voice-engine/index.ts"; Hash = "1E65F38F6DBD300CB8A41943494D9A49460FA964D515F0CAF717EF30B8706297" }
)

if (-not (Test-Path (Join-Path $root "package.json"))) {
    throw "Jalankan dari folder utama Vikey, tempat package.json berada."
}

# Complete the safety checks before modifying any project file.
foreach ($item in $targets) {
    $dest = Join-Path $root $item.Relative
    $source = Join-Path $patchRoot (Join-Path "files" $item.Relative)
    if (-not (Test-Path $dest) -or -not (Test-Path $source)) {
        throw "File tidak ditemukan: $($item.Relative)"
    }
    if ((Get-FileHash -Algorithm SHA256 $dest).Hash -ne $item.Hash) {
        throw "File $($item.Relative) sudah berbeda dari ZIP awal. Pemasangan dihentikan agar perubahanmu tidak tertimpa."
    }
}

$dockerPath = Join-Path $root "Dockerfile"
$dockerText = [IO.File]::ReadAllText($dockerPath)
if ($dockerText -notmatch "espeak-ng" -and -not $dockerText.Contains("ffmpeg ca-certificates")) {
    throw "Baris instalasi FFmpeg di Dockerfile berbeda. Pemasangan dihentikan."
}

$backup = Join-Path $root ("vikey-backup-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
New-Item -ItemType Directory -Path $backup | Out-Null
$backupFiles = @("Dockerfile", "docker-compose.yml", ".env", ".env.local")
$backupFiles += $targets | ForEach-Object { $_.Relative }
foreach ($relative in $backupFiles) {
    $original = Join-Path $root $relative
    if (Test-Path $original) {
        $copyTo = Join-Path $backup $relative
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $copyTo) | Out-Null
        Copy-Item $original $copyTo
    }
}

foreach ($item in $targets) {
    Copy-Item (Join-Path $patchRoot (Join-Path "files" $item.Relative)) (Join-Path $root $item.Relative)
}

if ($dockerText -notmatch "espeak-ng") {
    $dockerText = $dockerText.Replace("ffmpeg ca-certificates", "ffmpeg ca-certificates espeak-ng")
    [IO.File]::WriteAllText($dockerPath, $dockerText, [System.Text.UTF8Encoding]::new($false))
}

foreach ($name in @(".env", ".env.local")) {
    $file = Join-Path $root $name
    if (-not (Test-Path $file)) { continue }
    $content = [IO.File]::ReadAllText($file)
    if ($content -match "(?m)^VOICE_PROVIDER\s*=") {
        $content = [regex]::Replace($content, "(?m)^VOICE_PROVIDER\s*=.*$", "VOICE_PROVIDER=local")
    } else {
        $content += [Environment]::NewLine + "VOICE_PROVIDER=local" + [Environment]::NewLine
    }
    if ($content -notmatch "(?m)^LOCAL_TTS_VOICE\s*=") {
        $content += "LOCAL_TTS_VOICE=en-us" + [Environment]::NewLine
    }
    [IO.File]::WriteAllText($file, $content, [System.Text.UTF8Encoding]::new($false))
}

New-Item -ItemType Directory -Force -Path (Join-Path $root "media") | Out-Null
Write-Host "Patch terpasang. Cadangan: $backup"
Write-Host "Tambahkan foto/video ke folder media (nama 01, 02, dst.) lalu jalankan:"
Write-Host "docker compose up -d --build"
