<#
.SYNOPSIS
    Starts the complete local RetroGuard IoT stack (Flask Backend, Virtual Arduino Simulator, React Frontend).
.DESCRIPTION
    Checks local dependencies and port availability (5000 and 5173), launches each component in
    its own PowerShell window without modifying system execution policies or killing unrelated processes.
#>

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendPython = Join-Path $Root "backend\venv\Scripts\python.exe"
$FrontendDir = Join-Path $Root "frontend"
$NpmCmd = "C:\Program Files\nodejs\npm.cmd"
$EnvFile = Join-Path $Root ".env"
$EnvExample = Join-Path $Root ".env.example"

Write-Host "===============================================" -ForegroundColor Cyan
Write-Host "  RETROGUARD - Local Full-Stack Launcher" -ForegroundColor Green
Write-Host "  Monitor. Protect. Save. | NIE Mysuru" -ForegroundColor Gray
Write-Host "===============================================" -ForegroundColor Cyan

# 1. Dependency checks
if (-not (Test-Path $BackendPython)) {
    Write-Host "[ERROR] Python virtual environment not found at: $BackendPython" -ForegroundColor Red
    Write-Host "Run: python -m venv backend\venv ; backend\venv\Scripts\pip install -r backend\requirements.txt" -ForegroundColor Yellow
    exit 1
}

if (-not (Test-Path $NpmCmd)) {
    $npmInPath = Get-Command "npm.cmd" -ErrorAction SilentlyContinue
    if ($npmInPath) {
        $NpmCmd = $npmInPath.Source
    } else {
        Write-Host "[ERROR] Node.js / npm.cmd not found. Install Node.js LTS before launching the frontend." -ForegroundColor Red
        exit 1
    }
}

if (-not (Test-Path (Join-Path $FrontendDir "node_modules"))) {
    Write-Host "[ERROR] frontend\node_modules is missing. Run 'npm.cmd install' inside frontend\ first." -ForegroundColor Red
    exit 1
}

if (-not (Test-Path $EnvFile) -and (Test-Path $EnvExample)) {
    Copy-Item $EnvExample $EnvFile
    Write-Host "[INFO] Created local .env from .env.example." -ForegroundColor Yellow
}

# 2. Port availability checks (non-destructive)
function Test-PortInUse([int]$Port) {
    $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    return $null -ne $conn
}

if (Test-PortInUse 5000) {
    Write-Host "[WARN] Port 5000 is already in use. Skipping duplicate Backend launch." -ForegroundColor Yellow
    $startBackend = $false
} else {
    $startBackend = $true
}

if (Test-PortInUse 5173) {
    Write-Host "[WARN] Port 5173 is already in use. Skipping duplicate Frontend launch." -ForegroundColor Yellow
    $startFrontend = $false
} else {
    $startFrontend = $true
}

# 3. Launch processes in clean separate terminal windows
if ($startBackend) {
    Write-Host "[START] Launching Flask Backend on http://127.0.0.1:5000 ..." -ForegroundColor Green
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Root\backend'; & '.\venv\Scripts\python.exe' run.py"
    Start-Sleep -Seconds 2
}

Write-Host "[START] Launching Virtual Arduino Simulator ..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Root'; `$env:PYTHONPATH='$Root'; & '.\backend\venv\Scripts\python.exe' -m simulator.virtual_arduino"

if ($startFrontend) {
    Write-Host "[START] Launching React Frontend on http://localhost:5173/ ..." -ForegroundColor Green
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "`$env:Path='C:\Program Files\nodejs;' + `$env:Path; Set-Location '$FrontendDir'; & '$NpmCmd' run dev"
}

Write-Host ""
Write-Host "RetroGuard is starting!" -ForegroundColor Cyan
Write-Host "  Web App URL : http://localhost:5173/" -ForegroundColor White
Write-Host "  Backend API : http://127.0.0.1:5000/api/v1/health" -ForegroundColor White
Write-Host ""
Write-Host "Safe Shutdown: Press Ctrl+C inside each opened terminal window and close them." -ForegroundColor Gray
