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

## Model download (China / offline)

Whisper 模型建议先下载到本地，应用会优先本地加载（无需再走 Hugging Face）：

```bash
cd packages/whisper-transcriber
# 默认走 hf-mirror.com；下载 tiny / base / small
bash ./download-models.sh

# 或只下推荐的 small
bash ./download-models.sh small
```

模型目录：`packages/whisper-transcriber/models/<size>/`。打包时会一并打进安装包。

开发模式请使用 `.venv-build`（运行过一次 `build-bin.sh` 即可），否则会报 `faster-whisper not installed`。

## Packaged binary (`build:bin`)

PyInstaller **cannot cross-compile**. Build the binary on the same OS you package for:

| Host OS | Output | Command |
|---------|--------|---------|
| macOS / Linux | `dist/transcribe/transcribe` | `pnpm run build:bin` |
| Windows | `dist/transcribe/transcribe.exe` + `_internal/` | `pnpm run build:bin` (Git Bash) or `pnpm run build:bin:win` |

Do **not** run `pnpm build:win` on a Mac after a Mac `build:bin` — the installer would ship a Mach-O binary while the Windows app looks for `transcribe.exe`, and transcription fails with path-not-found errors (e.g. `找不到转录程序: …\transcribe.exe`).

## Usage

```bash
# Basic (auto-detect language, model=small)
python transcribe.py video.mp4

# Specify language and model
python transcribe.py lecture.mp4 --model base --language en

# Custom output path
python transcribe.py lecture.mp4 --output metadata.json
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
