<#
.SYNOPSIS
    Starts ONLY the RetroGuard Virtual Arduino Simulator connected to the Render Cloud Backend.
.DESCRIPTION
    Uses `.env.cloud` (kept separate from local `.env`) so your localhost development setup
    remains intact. Prompts securely for DEVICE_INGEST_KEY if missing or when -ResetKey is passed.
#>
param(
    [switch]$ResetKey
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendPython = Join-Path $Root "backend\venv\Scripts\python.exe"
$CloudEnvPath = Join-Path $Root ".env.cloud"
$CloudExamplePath = Join-Path $Root ".env.cloud.example"

Write-Host "=========================================================" -ForegroundColor Cyan
Write-Host "  RETROGUARD - Virtual Arduino Cloud Simulator Launcher" -ForegroundColor Green
Write-Host "  Target: https://retroguard-backend.onrender.com" -ForegroundColor Gray
Write-Host "=========================================================" -ForegroundColor Cyan

if (-not (Test-Path $BackendPython)) {
    Write-Host "[ERROR] Python virtual environment not found at: $BackendPython" -ForegroundColor Red
    exit 1
}

if (-not (Test-Path $CloudEnvPath)) {
    if (Test-Path $CloudExamplePath) {
        Copy-Item $CloudExamplePath $CloudEnvPath
    } else {
        Write-Host "[ERROR] Missing .env.cloud.example template." -ForegroundColor Red
        exit 1
    }
}

$lines = Get-Content $CloudEnvPath
$keyLine = $lines | Where-Object { $_ -match "^\s*DEVICE_INGEST_KEY=" } | Select-Object -First 1
$currentVal = if ($keyLine) { ($keyLine -split "=", 2)[1].Trim() } else { "" }

if ($ResetKey -or [string]::IsNullOrWhiteSpace($currentVal) -or $currentVal -eq "PASTE_YOUR_PRODUCTION_DEVICE_INGEST_KEY_HERE") {
    Write-Host ""
    Write-Host "Enter your production DEVICE_INGEST_KEY from Render (input is hidden):" -ForegroundColor Yellow
    $secureKey = Read-Host -AsSecureString
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
    try {
        $plainKey = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr).Trim()
    } finally {
        [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }

    if ([string]::IsNullOrWhiteSpace($plainKey)) {
        Write-Host "[ERROR] DEVICE_INGEST_KEY cannot be empty." -ForegroundColor Red
        exit 1
    }

    $updated = @()
    $replaced = $false
    foreach ($ln in $lines) {
        if ($ln -match "^\s*DEVICE_INGEST_KEY=") {
            $updated += "DEVICE_INGEST_KEY=$plainKey"
            $replaced = $true
        } else {
            $updated += $ln
        }
    }
    if (-not $replaced) {
        $updated += "DEVICE_INGEST_KEY=$plainKey"
    }
    [System.IO.File]::WriteAllLines($CloudEnvPath, $updated, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host "[OK] Saved DEVICE_INGEST_KEY privately into gitignored .env.cloud." -ForegroundColor Green
}

$existing = Get-CimInstance Win32_Process -Filter "Name='python.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -match "simulator\.virtual_arduino" -and $_.CommandLine -match "\.env\.cloud" }
if ($existing) {
    Write-Host "[WARN] A cloud Virtual Arduino instance is already running (PID $($existing.ProcessId))." -ForegroundColor Yellow
    Write-Host "Stop it first before starting another instance to avoid duplicate cloud telemetry." -ForegroundColor Yellow
    exit 1
}

Write-Host "[START] Connecting Virtual Arduino to Render cloud backend (Press Ctrl+C to stop)..." -ForegroundColor Green
Set-Location $Root
$env:PYTHONPATH = $Root
& $BackendPython -m simulator.virtual_arduino --env-file .env.cloud
