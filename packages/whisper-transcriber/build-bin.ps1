# Build a self-contained Windows transcribe.exe for Electron packaging.
# Must run on Windows with a native Windows Python (PyInstaller cannot cross-compile).
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

$Python = if ($env:PYTHON) { $env:PYTHON } else { "python" }
$Venv = Join-Path $Root ".venv-build"
$VenvPy = Join-Path $Venv "Scripts\python.exe"
$Bin = Join-Path $Root "dist\transcribe\transcribe.exe"

Write-Host "==> Creating build venv ($Venv)"
& $Python -m venv $Venv

Write-Host "==> Installing build dependencies"
& $VenvPy -m pip install -U pip wheel
& $VenvPy -m pip install "faster-whisper>=1.0.0" "pyinstaller>=6.0.0"

Write-Host "==> Running PyInstaller"
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue (Join-Path $Root "build")
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue (Join-Path $Root "dist\transcribe")
& $VenvPy -m PyInstaller --noconfirm --clean transcribe.spec

if (-not (Test-Path $Bin)) {
  Write-Error "expected binary not found: $Bin"
  exit 1
}

Write-Host "==> OK: $Bin"
Get-ChildItem (Join-Path $Root "dist\transcribe") | Format-Table Name, Length
