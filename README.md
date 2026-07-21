# Sentence Player

> A sentence-aware video player powered by OpenAI Whisper.
> Navigate video by spoken sentences — not by time.

## Monorepo Structure

```
sentence-player/
├── packages/
│   ├── whisper-transcriber/   # Python CLI — generates sentence metadata
│   └── electron-player/       # Electron desktop player
├── package.json               # pnpm workspace root
└── pnpm-workspace.yaml
```

## Workflow

```
1. Transcribe a video to generate metadata:
   cd packages/whisper-transcriber
   python transcribe.py your-video.mp4

2. Open the player and load the video + metadata:
   pnpm player
```

## Packages

| Package | Description |
|---------|-------------|
| [`whisper-transcriber`](packages/whisper-transcriber/README.md) | Python CLI using `faster-whisper` to produce `.sentences.json` |
| [`electron-player`](packages/electron-player/README.md) | Electron + Plyr video player with sentence navigation |

## Quick Start

```bash
# Install Electron player dependencies
pnpm install

# Run player
pnpm player:dev

# Package desktop app (bundles Whisper binary; customers need no Python)
pnpm build
```

> First `pnpm build` / `pnpm build:mac` will compile the Whisper CLI via PyInstaller (one-time, large download). Output: `packages/electron-player/dist/`.

> 国内用户：应用默认从 [hf-mirror.com](https://hf-mirror.com) 下载 Whisper 模型；首次使用需联网，之后走本地缓存。

```bash
# Transcribe a video (Python)
cd packages/whisper-transcriber
pip install -r requirements.txt
python transcribe.py /path/to/video.mp4
```


## Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `Space` | Play / Pause |
| `←` | Previous sentence (or start of current) |
| `→` | Next sentence |
| `S` | Toggle subtitle overlay |
| `M` | Mute / Unmute |
| `F` | Toggle fullscreen |
| `O` | Open video file |
