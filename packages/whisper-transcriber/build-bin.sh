#!/usr/bin/env bash
# Build a self-contained transcribe binary for bundling into the Electron app.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

PYTHON="${PYTHON:-python3}"
VENV="$ROOT/.venv-build"

echo "==> Creating build venv ($VENV)"
"$PYTHON" -m venv "$VENV"
# shellcheck disable=SC1091
source "$VENV/bin/activate"

echo "==> Installing build dependencies"
pip install -U pip wheel
# CPU-only path: faster-whisper does not need torch; keep the binary smaller.
pip install "faster-whisper>=1.0.0" "pyinstaller>=6.0.0"

echo "==> Running PyInstaller"
rm -rf build dist/transcribe
pyinstaller --noconfirm --clean transcribe.spec

BIN="$ROOT/dist/transcribe/transcribe"
if [[ ! -x "$BIN" ]]; then
  echo "ERROR: expected binary not found: $BIN" >&2
  exit 1
fi

echo "==> OK: $BIN"
du -sh "$ROOT/dist/transcribe"
