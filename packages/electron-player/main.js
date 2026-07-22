const { app, BrowserWindow, ipcMain, dialog, protocol, net } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { spawn } = require('child_process');

// Must be called before app ready (Electron 43+).
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      bypassCSP: true,
    },
  },
]);

let mainWindow;
let transcribeProcess = null;  // Currently running transcription child process

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 500,
    backgroundColor: '#0d0d0f',
    titleBarStyle: 'hiddenInset',    // macOS: traffic lights inside window
    vibrancy: 'under-window',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false,             // Allow loading local file:// videos
    },
  });

  const isDev = process.argv.includes('--dev');
  if (isDev) {
    mainWindow.loadURL('http://127.0.0.1:5173');
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    mainWindow.loadFile(path.join(__dirname, 'renderer-dist', 'index.html'));
  }
}

// ─── Custom protocol: media:// → maps to local files ─────────────────────────
// This lets the renderer safely request local media via media://absolute/path
app.whenReady().then(() => {
  protocol.handle('media', (request) => {
    const raw = request.url.replace(/^media:\/\//, '');
    const filePath = decodeURIComponent(raw);
    return net.fetch(pathToFileURL(filePath).href);
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  // Kill any running transcription when app exits
  if (transcribeProcess) {
    transcribeProcess.kill('SIGTERM');
    transcribeProcess = null;
  }
  if (process.platform !== 'darwin') app.quit();
});

// ─── Helper: resolve transcriber command & args ───────────────────────────────
// Packaged: self-contained PyInstaller binary (no system Python).
// Dev: monorepo venv / system python + transcribe.py.
function getModelCacheDir() {
  return path.join(app.getPath('userData'), 'whisper-models');
}

/** Offline models/<size>/ directories: packaged resources, else monorepo models/ */
function getLocalModelsDir() {
  if (app.isPackaged) {
    const bundled = path.join(process.resourcesPath, 'models');
    if (fs.existsSync(bundled)) return bundled;
  }
  const repoModels = path.join(__dirname, '..', 'whisper-transcriber', 'models');
  if (fs.existsSync(repoModels)) return repoModels;
  // Also accept models copied under userData/whisper-models/local
  const userLocal = path.join(getModelCacheDir(), 'local');
  if (fs.existsSync(userLocal)) return userLocal;
  return null;
}

function resolveHfEndpoint(modelSource) {
  // Default: China mirror. Official Hub is opt-in.
  if (modelSource === 'official') return 'https://huggingface.co';
  return 'https://hf-mirror.com';
}

function resolveDevPython() {
  const base = path.join(__dirname, '..', 'whisper-transcriber');
  const candidates = process.platform === 'win32'
    ? [
        path.join(base, '.venv-build', 'Scripts', 'python.exe'),
        path.join(base, '.venv', 'Scripts', 'python.exe'),
      ]
    : [
        path.join(base, '.venv-build', 'bin', 'python3'),
        path.join(base, '.venv', 'bin', 'python3'),
      ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return process.platform === 'win32' ? 'python' : 'python3';
}

function getTranscriberCmd(videoPath, model, language, modelSource) {
  const binName = process.platform === 'win32' ? 'transcribe.exe' : 'transcribe';
  const packagedBin = path.join(process.resourcesPath, 'transcribe', binName);
  const downloadRoot = getModelCacheDir();
  const localModelsDir = getLocalModelsDir();
  const hfEndpoint = resolveHfEndpoint(modelSource);

  let cmd;
  let args;

  if (app.isPackaged) {
    if (!fs.existsSync(packagedBin)) {
      return {
        error: '应用缺少转录组件，请重新安装完整安装包。',
      };
    }
    cmd = packagedBin;
    args = [videoPath, '--model', model, '--progress'];
  } else {
    const script = path.join(__dirname, '..', 'whisper-transcriber', 'transcribe.py');
    if (!fs.existsSync(script)) {
      return { error: `找不到转录脚本: ${script}` };
    }
    cmd = resolveDevPython();
    args = [script, videoPath, '--model', model, '--progress'];
  }

  if (language) args.push('--language', language);
  args.push('--download-root', downloadRoot);
  args.push('--hf-endpoint', hfEndpoint);
  if (localModelsDir) args.push('--local-models-dir', localModelsDir);
  return { cmd, args, downloadRoot, hfEndpoint, localModelsDir };
}

// ─── IPC: Start transcription ─────────────────────────────────────────────────
// Spawns the Python transcriber and streams JSON Lines progress to renderer.
// Returns { ok: true } immediately; progress arrives via 'transcribe:progress' events.
ipcMain.handle('transcribe:start', async (event, { videoPath, model, language, modelSource }) => {
  if (transcribeProcess) {
    return { ok: false, error: '已有转录任务正在运行' };
  }

  const resolved = getTranscriberCmd(videoPath, model, language, modelSource);
  if (resolved.error) {
    return { ok: false, error: resolved.error };
  }

  const { cmd, args, downloadRoot, hfEndpoint, localModelsDir } = resolved;
  console.log('[main] Spawning transcriber:', cmd, ...args);
  console.log('[main] Model cache:', downloadRoot, 'HF endpoint:', hfEndpoint);
  console.log('[main] Local models dir:', localModelsDir || '(none)');

  fs.mkdirSync(downloadRoot, { recursive: true });

  transcribeProcess = spawn(cmd, args, {
    env: {
      ...process.env,
      HF_ENDPOINT: hfEndpoint,
      HF_HOME: downloadRoot,
      HUGGINGFACE_HUB_CACHE: path.join(downloadRoot, 'hub'),
    },
    // onedir PyInstaller binary resolves libs relative to its own folder
    cwd: path.dirname(cmd),
  });

  let stdoutBuffer = '';

  transcribeProcess.stdout.on('data', (data) => {
    stdoutBuffer += data.toString();
    // Split on newlines; keep any incomplete final chunk in the buffer
    const lines = stdoutBuffer.split('\n');
    stdoutBuffer = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const msg = JSON.parse(line);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('transcribe:progress', msg);
        }
      } catch (_) {
        // Non-JSON line — ignore (e.g. model download progress bars)
      }
    }
  });

  transcribeProcess.stderr.on('data', (data) => {
    // Model loading, HuggingFace warnings, etc. — just log, don't forward to UI
    console.error('[transcriber]', data.toString().trimEnd());
  });

  transcribeProcess.on('error', (err) => {
    console.error('[main] Transcriber process error:', err);
    let message = err.message;
    if (err.code === 'ENOENT') {
      message = app.isPackaged
        ? '无法启动转录组件，安装包可能不完整，请重新安装。'
        : `无法启动转录进程: ${cmd}`;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('transcribe:progress', {
        type: 'error',
        message,
      });
    }
    transcribeProcess = null;
  });

  transcribeProcess.on('close', (code, signal) => {
    transcribeProcess = null;
    if (signal) {
      // Killed intentionally (user cancelled) — not an error
      console.log(`[main] Transcriber cancelled (signal: ${signal})`);
      return;
    }
    if (code !== 0) {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('transcribe:progress', {
          type: 'error',
          message: `转录进程异常退出 (code ${code})`,
        });
      }
    }
  });

  return { ok: true };
});

// ─── IPC: Cancel transcription ────────────────────────────────────────────────
ipcMain.handle('transcribe:cancel', () => {
  if (transcribeProcess) {
    transcribeProcess.kill('SIGTERM');
    transcribeProcess = null;
  }
});

// ─── IPC: Open video file dialog (Process tab) ───────────────────────────────
ipcMain.handle('dialog:openVideoForProcess', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '选择要转录的视频',
    filters: [
      {
        name: '视频文件',
        extensions: ['mp4', 'mkv', 'mov', 'avi', 'webm', 'm4v', 'flv', 'wmv'],
      },
      { name: '所有文件', extensions: ['*'] },
    ],
    properties: ['openFile'],
  });

  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

// ─── IPC: Load video by path — no dialog (used by "Go Play" button) ───────────
ipcMain.handle('file:loadVideo', async (event, videoPath) => {
  if (!fs.existsSync(videoPath)) return null;

  const metaPath = videoPath + '.sentences.json';
  let metadata = null;
  if (fs.existsSync(metaPath)) {
    try {
      const raw = fs.readFileSync(metaPath, 'utf-8');
      metadata = JSON.parse(raw);
    } catch (e) {
      console.error('[main] Failed to parse metadata:', e);
    }
  }
  return { videoPath, metadata, metaPath };
});

// ─── IPC: Open video file dialog (Player tab) ────────────────────────────────
ipcMain.handle('dialog:openVideo', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Open Video File',
    filters: [
      {
        name: 'Video Files',
        extensions: ['mp4', 'mkv', 'mov', 'avi', 'webm', 'm4v', 'flv', 'wmv'],
      },
      { name: 'All Files', extensions: ['*'] },
    ],
    properties: ['openFile'],
  });

  if (result.canceled || result.filePaths.length === 0) return null;

  const videoPath = result.filePaths[0];
  const metaPath = videoPath + '.sentences.json';

  let metadata = null;
  if (fs.existsSync(metaPath)) {
    try {
      const raw = fs.readFileSync(metaPath, 'utf-8');
      metadata = JSON.parse(raw);
    } catch (e) {
      console.error('[main] Failed to parse metadata:', e);
    }
  }

  return { videoPath, metadata, metaPath };
});

// ─── IPC: Open metadata file dialog (manual selection) ───────────────────────
ipcMain.handle('dialog:openMeta', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Open Sentences Metadata (.sentences.json)',
    filters: [
      { name: 'Sentence Metadata', extensions: ['json'] },
      { name: 'All Files', extensions: ['*'] },
    ],
    properties: ['openFile'],
  });

  if (result.canceled || result.filePaths.length === 0) return null;

  try {
    const raw = fs.readFileSync(result.filePaths[0], 'utf-8');
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
});

// ─── IPC: Get app version ─────────────────────────────────────────────────────
ipcMain.handle('app:version', () => app.getVersion());
