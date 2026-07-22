#!/usr/bin/env python3
"""Download faster-whisper models into ./models/<size>/ for offline use.

Prefers ModelScope (China-friendly). Falls back to Hugging Face mirror + curl.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import urllib.request
from pathlib import Path

ENDPOINT = os.environ.get("HF_ENDPOINT", "https://hf-mirror.com").rstrip("/")

REPO_MAP = {
    "tiny": "Systran/faster-whisper-tiny",
    "base": "Systran/faster-whisper-base",
    "small": "Systran/faster-whisper-small",
    "medium": "Systran/faster-whisper-medium",
    "large-v2": "Systran/faster-whisper-large-v2",
    "large-v3": "Systran/faster-whisper-large-v3",
}


def download_via_modelscope(repo: str, dest: Path) -> bool:
    try:
        from modelscope.hub.snapshot_download import snapshot_download as ms_download
    except ImportError:
        print("Installing modelscope…", flush=True)
        subprocess.check_call([sys.executable, "-m", "pip", "install", "-U", "modelscope"])
        from modelscope.hub.snapshot_download import snapshot_download as ms_download

    print(f"==> ModelScope: {repo} → {dest}", flush=True)
    try:
        path = ms_download(repo, local_dir=str(dest))
        print(f"    ModelScope OK: {path}", flush=True)
        return True
    except Exception as e:
        print(f"    ModelScope failed: {e}", flush=True)
        return False


def download_via_curl(repo: str, dest: Path) -> bool:
    """List files via hf-mirror API, then curl -L each resolve URL."""
    api = f"{ENDPOINT}/api/models/{repo}/tree/main"
    print(f"==> Mirror API: {api}", flush=True)
    try:
        with urllib.request.urlopen(api, timeout=60) as resp:
            entries = json.loads(resp.read().decode("utf-8"))
    except Exception as e:
        print(f"    API failed: {e}", flush=True)
        return False

    files = [e for e in entries if e.get("type") == "file"]
    if not files:
        print("    No files listed", flush=True)
        return False

    dest.mkdir(parents=True, exist_ok=True)
    for entry in files:
        rel = entry["path"]
        out = dest / rel
        out.parent.mkdir(parents=True, exist_ok=True)
        url = f"{ENDPOINT}/{repo}/resolve/main/{rel}"
        size = entry.get("size") or 0
        print(f"    curl {rel} ({size} bytes)", flush=True)
        # Follow redirects to CDN; resume supported
        cmd = [
            "curl", "-fL", "--retry", "5", "--retry-delay", "2",
            "-C", "-",
            "-o", str(out),
            url,
        ]
        try:
            subprocess.check_call(cmd)
        except subprocess.CalledProcessError as e:
            print(f"    curl failed for {rel}: {e}", flush=True)
            return False
    return True


def looks_complete(dest: Path) -> bool:
    return dest.is_dir() and (
        (dest / "model.bin").exists()
        or (dest / "model.safetensors").exists()
    ) and (dest / "config.json").exists()


def main(models: list) -> None:
    root = Path(__file__).resolve().parent
    print(f"HF_ENDPOINT={ENDPOINT}", flush=True)
    for size in models:
        repo = REPO_MAP.get(size)
        if not repo:
            print(f"[skip] unknown model size: {size}", flush=True)
            continue
        dest = root / "models" / size
        if looks_complete(dest):
            print(f"==> Skip {size}: already present at {dest}", flush=True)
            continue
        dest.mkdir(parents=True, exist_ok=True)
        ok = download_via_modelscope(repo, dest)
        if not ok or not looks_complete(dest):
            ok = download_via_curl(repo, dest)
        if not looks_complete(dest):
            raise SystemExit(f"Failed to download a complete model for {size}")
        files = list(dest.iterdir())
        print(f"    OK {size}: {len(files)} entries", flush=True)
    print("\n==> Done. Local models ready under models/", flush=True)


if __name__ == "__main__":
    sizes = sys.argv[1:] or ["tiny", "base", "small"]
    main(sizes)
