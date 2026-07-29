#!/usr/bin/env bash
# Build a self-contained transcribe binary for bundling into the Electron app.
# PyInstaller cannot cross-compile: run this on the OS you are packaging for.
#   macOS  → dist/transcribe/transcribe   (Mach-O)
#   Linux  → dist/transcribe/transcribe   (ELF)
#   Windows (Git Bash / MSYS) → dist/transcribe/transcribe.exe (PE)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

uname_s="$(uname -s 2>/dev/null || echo unknown)"
case "$uname_s" in
  MINGW*|MSYS*|CYGWIN*) IS_WIN=1 ;;
  *) IS_WIN=0 ;;
esac

if [[ "$IS_WIN" -eq 1 ]]; then
  PYTHON="${PYTHON:-python}"
  VENV_PY="$ROOT/.venv-build/Scripts/python.exe"
  BIN_NAME="transcribe.exe"
else
  PYTHON="${PYTHON:-python3}"
  VENV_PY="$ROOT/.venv-build/bin/python3"
  BIN_NAME="transcribe"
fi

VENV="$ROOT/.venv-build"

echo "==> Host: $uname_s (win=$IS_WIN)"
echo "==> Creating build venv ($VENV)"
"$PYTHON" -m venv "$VENV"

if [[ "$IS_WIN" -eq 1 ]]; then
  # shellcheck disable=SC1091
  source "$VENV/Scripts/activate"
else
  # shellcheck disable=SC1091
  source "$VENV/bin/activate"
fi

echo "==> Installing build dependencies"
"$VENV_PY" -m pip install -U pip wheel
# CPU-only path: faster-whisper does not need torch; keep the binary smaller.
"$VENV_PY" -m pip install "faster-whisper>=1.0.0" "pyinstaller>=6.0.0"

echo "==> Running PyInstaller"
rm -rf build dist/transcribe
"$VENV_PY" -m PyInstaller --noconfirm --clean transcribe.spec

BIN="$ROOT/dist/transcribe/$BIN_NAME"
if [[ ! -f "$BIN" ]]; then
  echo "ERROR: expected binary not found: $BIN" >&2
  echo "HINT: PyInstaller cannot cross-compile. Build on the target OS." >&2
  echo "      On Windows use Git Bash + native Windows Python, or build-bin.ps1." >&2
  ls -la "$ROOT/dist/transcribe" 2>/dev/null || true
  exit 1
fi

# Soft execute bit check (Windows often lacks +x semantics)
if [[ "$IS_WIN" -eq 0 && ! -x "$BIN" ]]; then
  echo "ERROR: binary is not executable: $BIN" >&2
  exit 1
fi

echo "==> OK: $BIN"
if command -v du >/dev/null 2>&1; then
  du -sh "$ROOT/dist/transcribe" || true
fi
if command -v file >/dev/null 2>&1; then
  file "$BIN" || true
fi
