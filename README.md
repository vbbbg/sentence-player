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
| [`electron-player`](packages/electron-player/README.md) | Electron + React video player with sentence navigation |

## Quick Start

```bash
# Install Electron player dependencies
pnpm install

# Run player
pnpm player:dev

# Package desktop app (bundles Whisper binary; customers need no Python)
pnpm build:mac    # on macOS
pnpm build:linux  # on Linux
pnpm build:win    # on Windows (see below)
```

> First package build compiles the Whisper CLI via PyInstaller (one-time, large download). Output: `packages/electron-player/dist/`.

> **Windows installs must be built on Windows.** PyInstaller cannot cross-compile. Running `pnpm build:win` on a Mac packages a macOS `transcribe` binary; the Windows app expects `resources/transcribe/transcribe.exe` and fails transcription with errors like `找不到转录程序: …\transcribe.exe`.

### Build Windows installer (on a Windows machine)

```powershell
pnpm install
pnpm --dir packages/whisper-transcriber run download:models:small
pnpm --dir packages/whisper-transcriber run build:bin:win   # → dist/transcribe/transcribe.exe
pnpm --filter electron-player run build:renderer
pnpm --filter electron-player run assert:bin:win
pnpm --filter electron-player exec electron-builder --win
# Or simply (same machine): pnpm build:win
```

Verify: open the installed app, start a transcription, and check the main-process log for  
`Spawning transcriber: …\resources\transcribe\transcribe.exe` and a local models dir under `…\resources\models`.

> 国内用户：先下载模型到本地再打包/使用：
> `cd packages/whisper-transcriber && bash ./download-models.sh small`
> 应用会优先从 `models/<size>/` 本地加载。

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
| `M` | Mute / Unmute |
| `F` | Toggle fullscreen |
| `O` | Open video file |
| `P` | Playlist / history |
| `T` | Transcribe drawer |
