# whisper-transcriber

Generate sentence-level timestamp metadata from video/audio files, for use with **sentence-player**.

## Requirements

- Python 3.9+
- [ffmpeg](https://ffmpeg.org/) installed and in `$PATH`

## Install

```bash
pip install -r requirements.txt
```

> On Apple Silicon Mac, faster-whisper runs on CPU with `int8` quantization. For GPU acceleration, install the CUDA version of torch.

## Usage

```bash
# Basic (auto-detect language, model=small)
python transcribe.py video.mp4

# Specify language and model
python transcribe.py lecture.mp4 --model base --language en

# Custom output path
python transcribe.py video.mp4 --output metadata.json
```

## Output Format

```json
{
  "version": "1.0",
  "source": "video.mp4",
  "duration": 3600.0,
  "language": "en",
  "language_probability": 0.9987,
  "model": "small",
  "segments": [
    { "id": 0, "start": 0.0,  "end": 4.5, "text": "Hello, welcome to this video." },
    { "id": 1, "start": 4.5,  "end": 9.2, "text": "Today we will talk about..." }
  ]
}
```

The output file is saved as `<input_file>.sentences.json` by default, in the same directory as the video.

## Model Size Guide

| Model    | Speed   | VRAM  | Quality     | Recommended for |
|----------|---------|-------|-------------|-----------------|
| `tiny`   | ~32x    | ~1GB  | ★★☆☆☆       | Quick tests     |
| `base`   | ~16x    | ~1GB  | ★★★☆☆       | English podcasts |
| `small`  | ~6x     | ~2GB  | ★★★★☆       | **Default**     |
| `medium` | ~2x     | ~5GB  | ★★★★★       | Accented speech |
| `large-v3`| ~1x   | ~10GB | ★★★★★       | Best quality    |

"Speed" = how many times faster than real-time on a modern CPU.
