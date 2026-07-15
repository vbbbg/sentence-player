#!/usr/bin/env python3
"""
whisper-transcriber: Generate sentence-level timestamp metadata from video/audio files.

Usage:
    python transcribe.py <video_file> [options]

Output:
    <video_file>.sentences.json  — metadata file for sentence-player
"""

import argparse
import json
import os
import sys
import time
from pathlib import Path


def transcribe(
    input_path: str,
    model_size: str = "small",
    language: str | None = None,
    output_path: str | None = None,
    device: str = "auto",
) -> dict:
    """
    Transcribe a video/audio file using faster-whisper and return segment metadata.
    """
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        print("[ERROR] faster-whisper not installed. Run: pip install faster-whisper")
        sys.exit(1)

    input_path = Path(input_path)
    if not input_path.exists():
        print(f"[ERROR] File not found: {input_path}")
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

    print(f"[INFO] Loading Whisper model: {model_size} (device={device}, compute={compute_type})")
    model = WhisperModel(model_size, device=device, compute_type=compute_type)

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
        segments.append({
            "id": i,
            "start": round(seg.start, 3),
            "end": round(seg.end, 3),
            "text": seg.text.strip(),
        })
        # Print progress
        print(f"  [{seg.start:7.2f}s → {seg.end:7.2f}s]  {seg.text.strip()[:80]}")

    elapsed = time.time() - t0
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

    print(f"[INFO] Metadata saved: {output_path}")
    return metadata


def main():
    parser = argparse.ArgumentParser(
        description="Generate sentence-level metadata for sentence-player using Whisper.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Examples:
  python transcribe.py lecture.mp4
  python transcribe.py lecture.mp4 --model small --language en
  python transcribe.py podcast.mp3 --output my_metadata.json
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

    args = parser.parse_args()
    transcribe(
        input_path=args.input,
        model_size=args.model,
        language=args.language,
        output_path=args.output,
        device=args.device,
    )


if __name__ == "__main__":
    main()
