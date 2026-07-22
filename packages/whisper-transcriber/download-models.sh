#!/usr/bin/env bash
# Download faster-whisper models into ./models/<size>/ for offline local loading.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

if [[ -x "$ROOT/.venv-build/bin/python3" ]]; then
  PYTHON="$ROOT/.venv-build/bin/python3"
elif [[ -x "$ROOT/.venv/bin/python3" ]]; then
  PYTHON="$ROOT/.venv/bin/python3"
else
  PYTHON="${PYTHON:-python3}"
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
