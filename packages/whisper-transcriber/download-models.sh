#!/usr/bin/env bash
# Download faster-whisper models into ./models/<size>/ for offline local loading.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

if [[ -x "$ROOT/.venv-build/bin/python3" ]]; then
  PYTHON="$ROOT/.venv-build/bin/python3"
elif [[ -x "$ROOT/.venv/bin/python3" ]]; then
  PYTHON="$ROOT/.venv/bin/python3"
elif [[ -f "$ROOT/.venv-build/Scripts/python.exe" ]]; then
  PYTHON="$ROOT/.venv-build/Scripts/python.exe"
elif [[ -f "$ROOT/.venv/Scripts/python.exe" ]]; then
  PYTHON="$ROOT/.venv/Scripts/python.exe"
else
  PYTHON="${PYTHON:-python3}"
  # Native Windows often has `python`, not `python3`
  if ! command -v "$PYTHON" >/dev/null 2>&1 && command -v python >/dev/null 2>&1; then
    PYTHON=python
  fi
fi

MODELS=("tiny" "base" "small")
if [[ $# -gt 0 ]]; then
  MODELS=("$@")
fi

export HF_ENDPOINT="${HF_ENDPOINT:-https://hf-mirror.com}"

echo "==> Using Python: $PYTHON"
echo "==> HF endpoint: $HF_ENDPOINT"
echo "==> Models: ${MODELS[*]}"

"$PYTHON" "$ROOT/download_models.py" "${MODELS[@]}"
