#!/usr/bin/env python3
"""
whisper-transcriber: Generate sentence-level timestamp metadata from video/audio files.

Usage:
    python transcribe.py <video_file> [options]

Output:
    <video_file>.sentences.json  — metadata file for sentence-player

GUI integration:
    Use --progress to emit JSON Lines to stdout for real-time progress tracking.
    {"type":"start","source":"video.mp4"}
    {"type":"status","message":"..."}
    {"type":"segment","index":0,"percent":2.5,"segment":{"id":0,"start":0.0,"end":3.2,"text":"..."}}
    {"type":"done","total_segments":142,"elapsed":183.2,"language":"zh","output_path":"/path/to/video.mp4.sentences.json"}
    {"type":"error","message":"..."}
"""

import argparse
import json
import os
import sys
import time
from pathlib import Path
from typing import Optional

# Default to China-friendly Hugging Face mirror unless caller overrides.
# Must be set before huggingface_hub / faster_whisper network calls.
_DEFAULT_HF_ENDPOINT = "https://hf-mirror.com"

# Size name → Hugging Face repo id used by faster-whisper
_MODEL_REPOS = {
    "tiny": "Systran/faster-whisper-tiny",
    "base": "Systran/faster-whisper-base",
    "small": "Systran/faster-whisper-small",
    "medium": "Systran/faster-whisper-medium",
    "large-v2": "Systran/faster-whisper-large-v2",
    "large-v3": "Systran/faster-whisper-large-v3",
}


def _emit(data: dict) -> None:
    """Write a JSON Line to stdout and flush immediately (for GUI progress mode)."""
    sys.stdout.write(json.dumps(data, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def _configure_hf_endpoint(endpoint: Optional[str]) -> str:
    """Set HF_ENDPOINT for model downloads. Returns the effective endpoint."""
    if endpoint:
        resolved = endpoint.rstrip("/")
    else:
        resolved = os.environ.get("HF_ENDPOINT", _DEFAULT_HF_ENDPOINT).rstrip("/")
    os.environ["HF_ENDPOINT"] = resolved
    return resolved


def _looks_like_model_dir(path: Path) -> bool:
    if not path.is_dir():
        return False
    markers = (
        "model.bin",
        "model.safetensors",
        "config.json",
        "tokenizer.json",
        "vocabulary.txt",
        "vocabulary.json",
    )
    return any((path / name).exists() for name in markers)


def resolve_model_path(
    model_size: str,
    local_models_dir: Optional[str] = None,
    download_root: Optional[str] = None,
) -> tuple:
    """
    Prefer an on-disk model directory for offline use.
    Returns (model_path_or_size, local_files_only).
    """
    candidates = []
    if local_models_dir:
        candidates.append(Path(local_models_dir) / model_size)
    if download_root:
        # Our download-models script layout mirrored under download_root/local/<size>
        candidates.append(Path(download_root) / "local" / model_size)
        candidates.append(Path(download_root) / model_size)

    # Dev / repo default: packages/whisper-transcriber/models/<size>
    script_models = Path(__file__).resolve().parent / "models" / model_size
    candidates.append(script_models)

    for path in candidates:
        if _looks_like_model_dir(path):
            return str(path), True

    return model_size, False


def _is_network_error(exc: BaseException) -> bool:
    text = str(exc).lower()
    needles = (
        "huggingface.co",
        "hf-mirror",
        "connection",
        "timeout",
        "timed out",
        "max retries",
        "name or service not known",
        "nodename nor servname",
        "failed to establish",
        "network is unreachable",
        "proxy",
    )
    return any(n in text for n in needles)


def transcribe(
    input_path: str,
    model_size: str = "small",
    language: Optional[str] = None,
    output_path: Optional[str] = None,
    device: str = "auto",
    progress_mode: bool = False,
    download_root: Optional[str] = None,
    hf_endpoint: Optional[str] = None,
    local_models_dir: Optional[str] = None,
) -> dict:
    """
    Transcribe a video/audio file using faster-whisper and return segment metadata.
    """
    endpoint = _configure_hf_endpoint(hf_endpoint)
    model_ref, local_only = resolve_model_path(
        model_size,
        local_models_dir=local_models_dir,
        download_root=download_root,
    )

    try:
        from faster_whisper import WhisperModel
    except ImportError:
        msg = (
            "faster-whisper not installed. "
            "Dev: use packages/whisper-transcriber/.venv-build "
            "(run build-bin.sh once). Packaged app: reinstall with bundled transcribe binary."
        )
        if progress_mode:
            _emit({"type": "error", "message": msg})
            sys.exit(1)
        print(f"[ERROR] {msg}")
        sys.exit(1)

    input_path = Path(input_path)
    if not input_path.exists():
        msg = f"File not found: {input_path}"
        if progress_mode:
            _emit({"type": "error", "message": msg})
            sys.exit(1)
        print(f"[ERROR] {msg}")
        sys.exit(1)

    # Resolve output path
    if output_path is None:
        output_path = str(input_path) + ".sentences.json"

    # Auto-detect device
    if device == "auto":
        try:
            import torch
            device = "cuda" if torch.cuda.is_available() else "cpu"
        except ImportError:
            device = "cpu"
    compute_type = "float16" if device == "cuda" else "int8"

    if download_root:
        Path(download_root).mkdir(parents=True, exist_ok=True)

    if progress_mode:
        _emit({"type": "start", "source": input_path.name})
        if local_only:
            _emit({
                "type": "status",
                "message": f"从本地加载模型 {model_size}…",
            })
        else:
            _emit({
                "type": "status",
                "message": f"准备模型 {model_size}（本地未找到，将从 {endpoint} 下载）…",
            })
    else:
        print(f"[INFO] HF endpoint: {endpoint}")
        print(f"[INFO] Model: {model_ref} (local_only={local_only})")
        print(f"[INFO] Loading Whisper model: {model_size} (device={device}, compute={compute_type})")

    try:
        model = WhisperModel(
            model_ref,
            device=device,
            compute_type=compute_type,
            download_root=None if local_only else download_root,
            local_files_only=local_only,
        )

        if progress_mode:
            _emit({"type": "status", "message": "模型已就绪，开始识别…"})
        else:
            print(f"[INFO] Transcribing: {input_path.name}")

        t0 = time.time()

        segments_iter, info = model.transcribe(
            str(input_path),
            language=language,
            beam_size=5,
            word_timestamps=False,
            vad_filter=True,          # Voice Activity Detection — skip silence
            vad_parameters=dict(
                min_silence_duration_ms=500,   # Merge segments separated by < 500ms silence
            ),
        )

        # Consume the generator
        segments = []
        for i, seg in enumerate(segments_iter):
            segment_data = {
                "id": i,
                "start": round(seg.start, 3),
                "end": round(seg.end, 3),
                "text": seg.text.strip(),
            }
            segments.append(segment_data)

            if progress_mode:
                # Estimate progress based on position within total duration
                pct = round(min(seg.end / info.duration * 100, 99.9), 1) if info.duration else 0
                _emit({
                    "type": "segment",
                    "index": i,
                    "percent": pct,
                    "segment": segment_data,
                })
            else:
                # Print progress
                print(f"  [{seg.start:7.2f}s → {seg.end:7.2f}s]  {seg.text.strip()[:80]}")

        elapsed = time.time() - t0

        if not progress_mode:
            print(f"\n[INFO] Transcription complete: {len(segments)} segments in {elapsed:.1f}s")
            print(f"[INFO] Detected language: {info.language} (probability: {info.language_probability:.2f})")

        metadata = {
            "version": "1.0",
            "source": input_path.name,
            "duration": round(info.duration, 3),
            "language": info.language,
            "language_probability": round(info.language_probability, 4),
            "model": model_size,
            "segments": segments,
        }

        # Write output
        with open(output_path, "w", encoding="utf-8") as f:
            json.dump(metadata, f, ensure_ascii=False, indent=2)

        if progress_mode:
            _emit({
                "type": "done",
                "total_segments": len(segments),
                "elapsed": round(elapsed, 1),
                "language": info.language,
                "output_path": str(output_path),
            })
        else:
            print(f"[INFO] Metadata saved: {output_path}")

        return metadata

    except Exception as e:
        msg = str(e)
        if _is_network_error(e):
            msg = (
                f"{msg}\n"
                f"模型下载失败。当前源: {endpoint}\n"
                "可切换「模型下载源」为国内镜像（https://hf-mirror.com），"
                "或检查网络后重试（支持断点续传）。"
            )
        if progress_mode:
            _emit({"type": "error", "message": msg})
            sys.exit(1)
        raise


def main():
    parser = argparse.ArgumentParser(
        description="Generate sentence-level metadata for sentence-player using Whisper.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Examples:
  python transcribe.py lecture.mp4
  python transcribe.py lecture.mp4 --model small --language en
  python transcribe.py podcast.mp3 --output my_metadata.json
  python transcribe.py lecture.mp4 --progress   # GUI mode: JSON Lines output
  HF_ENDPOINT=https://hf-mirror.com python transcribe.py lecture.mp4
        """,
    )
    parser.add_argument("input", help="Path to video or audio file")
    parser.add_argument(
        "--model", "-m",
        default="small",
        choices=["tiny", "base", "small", "medium", "large-v2", "large-v3"],
        help="Whisper model size (default: small)",
    )
    parser.add_argument(
        "--language", "-l",
        default=None,
        help="Language code (e.g. en, fr, ja). Auto-detect if not specified.",
    )
    parser.add_argument(
        "--output", "-o",
        default=None,
        help="Output JSON path. Defaults to <input>.sentences.json",
    )
    parser.add_argument(
        "--device", "-d",
        default="auto",
        choices=["auto", "cpu", "cuda"],
        help="Compute device (default: auto)",
    )
    parser.add_argument(
        "--progress",
        action="store_true",
        help="Output progress as JSON Lines to stdout (for GUI integration)",
    )
    parser.add_argument(
        "--download-root",
        default=None,
        help="Directory for Whisper model cache (default: Hugging Face cache)",
    )
    parser.add_argument(
        "--hf-endpoint",
        default=None,
        help="Hugging Face Hub endpoint (default: https://hf-mirror.com)",
    )
    parser.add_argument(
        "--local-models-dir",
        default=None,
        help="Directory containing offline models/<size>/ folders",
    )

    args = parser.parse_args()
    transcribe(
        input_path=args.input,
        model_size=args.model,
        language=args.language,
        output_path=args.output,
        device=args.device,
        progress_mode=args.progress,
        download_root=args.download_root,
        hf_endpoint=args.hf_endpoint,
        local_models_dir=args.local_models_dir,
    )


if __name__ == "__main__":
    main()
