const { app, BrowserWindow, ipcMain, dialog, protocol } = require('electron');
const path = require('path');
const fs = require('fs');
const { Readable } = require('stream');
const { spawn } = require('child_process');

// Privileged custom scheme for local video. Path goes in ?p= so /Users/...
// is never misparsed as a URL host.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      bypassCSP: true,
      corsEnabled: true,
    },
  },
]);

let mainWindow;
let transcribeProcess = null;  // Currently running transcription child process

const MIME_BY_EXT = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.mov': 'video/quicktime',
  '.avi': 'video/x-msvideo',
  '.flv': 'video/x-flv',
  '.wmv': 'video/x-ms-wmv',
};

/** Build a playable media:// URL for an absolute filesystem path. */
function toPlayableUrl(absolutePath) {
  const href = new URL('media://local/');
  href.searchParams.set('p', String(absolutePath || ''));
  return href.href;
}

/** Resolve absolute path from media://local/?p=... */
function playableUrlToPath(requestUrl) {
  try {
    const u = new URL(requestUrl);
    const p = u.searchParams.get('p');
    if (p) return p;
  } catch {
    // fall through
  }
  let raw = String(requestUrl || '').replace(/^media:/i, '').replace(/^\/+/, '');
  try {
    raw = decodeURIComponent(raw);
  } catch {
    // keep raw
  }
  if (/^[A-Za-z]:[\\/]/.test(raw)) return path.normalize(raw);
  return path.normalize(`/${raw}`);
}

function mimeFor(filePath) {
  return MIME_BY_EXT[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

/** Serve a local file with HTTP Range support (required for video seeking). */
function serveLocalFile(filePath, request) {
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const mime = mimeFor(filePath);
  const range = request.headers.get('Range') || request.headers.get('range');

  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    let start = m && m[1] !== '' ? parseInt(m[1], 10) : 0;
    let end = m && m[2] !== '' ? parseInt(m[2], 10) : fileSize - 1;
    if (Number.isNaN(start) || start < 0) start = 0;
    if (Number.isNaN(end) || end >= fileSize) end = fileSize - 1;
    if (start > end) {
      return new Response(null, {
        status: 416,
        headers: {
          'Content-Range': `bytes */${fileSize}`,
        },
      });
    }
    const chunkSize = end - start + 1;
    const nodeStream = fs.createReadStream(filePath, { start, end });
    return new Response(Readable.toWeb(nodeStream), {
      status: 206,
      headers: {
        'Content-Type': mime,
        'Content-Length': String(chunkSize),
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
      },
    });
  }

  const nodeStream = fs.createReadStream(filePath);
  return new Response(Readable.toWeb(nodeStream), {
    status: 200,
    headers: {
      'Content-Type': mime,
      'Content-Length': String(fileSize),
      'Accept-Ranges': 'bytes',
    },
  });
}

function readVideoPayload(videoPath) {
  if (!videoPath || !fs.existsSync(videoPath)) return null;
  const metaPath = `${videoPath}.sentences.json`;
  let metadata = null;
  if (fs.existsSync(metaPath)) {
    try {
      metadata = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
    } catch (e) {
      console.error('[main] Failed to parse metadata:', e);
    }
  }
  return {
    videoPath,
    metadata,
    metaPath,
    fileUrl: toPlayableUrl(videoPath),
  };
}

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
      webSecurity: false,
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

app.whenReady().then(() => {
  protocol.handle('media', (request) => {
    try {
      const filePath = playableUrlToPath(request.url);
      if (!filePath || !fs.existsSync(filePath)) {
        console.error('[main] media missing:', filePath, 'from', request.url);
        return new Response('Not Found', { status: 404 });
      }
      return serveLocalFile(filePath, request);
    } catch (err) {
      console.error('[main] media protocol error:', err);
      return new Response('Internal Error', { status: 500 });
    }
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

const MODEL_MARKERS = [
  'model.bin',
  'model.safetensors',
  'config.json',
  'tokenizer.json',
  'vocabulary.txt',
  'vocabulary.json',
];

const MODEL_LABELS = {
  tiny: 'Tiny — 极快，精度低',
  base: 'Base',
  small: 'Small — 推荐',
  medium: 'Medium — 慢，精度高',
  'large-v2': 'Large v2',
  'large-v3': 'Large v3 — 最精准',
  large: 'Large',
};

function looksLikeModelDir(dirPath) {
  if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) return false;
  return MODEL_MARKERS.some((name) => fs.existsSync(path.join(dirPath, name)));
}

/** Scan a processing folder for models/<size>/ (or size/ directly). */
function scanModelsInDir(rootDir) {
  if (!rootDir || !fs.existsSync(rootDir)) {
    return { dir: rootDir || null, models: [], error: '文件夹不存在' };
  }

  const collect = (base) => {
    if (!fs.existsSync(base) || !fs.statSync(base).isDirectory()) return [];
    return fs
      .readdirSync(base, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .filter((d) => looksLikeModelDir(path.join(base, d.name)))
      .map((d) => ({
        id: d.name,
        label: MODEL_LABELS[d.name] || d.name,
        path: path.join(base, d.name),
      }))
      .sort((a, b) => a.id.localeCompare(b.id));
  };

  let models = collect(rootDir);
  let resolvedDir = rootDir;
  if (!models.length) {
    const nested = path.join(rootDir, 'models');
    models = collect(nested);
    if (models.length) resolvedDir = nested;
  }

  if (!models.length) {
    return {
      dir: rootDir,
      models: [],
      error: '未找到可用模型（需要含 model.bin / config.json 等的子目录）',
    };
  }

  return { dir: resolvedDir, models, error: null };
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

function getTranscriberCmd(videoPath, model, localModelsDir) {
  const binName = process.platform === 'win32' ? 'transcribe.exe' : 'transcribe';
  const packagedBin = path.join(process.resourcesPath, 'transcribe', binName);
  const downloadRoot = getModelCacheDir();
  const modelsDir = localModelsDir || getLocalModelsDir();
  // Offline-first: still pass a mirror endpoint in case local model is incomplete.
  const hfEndpoint = 'https://hf-mirror.com';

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

  args.push('--download-root', downloadRoot);
  args.push('--hf-endpoint', hfEndpoint);
  if (modelsDir) args.push('--local-models-dir', modelsDir);
  return { cmd, args, downloadRoot, hfEndpoint, localModelsDir: modelsDir };
}

// ─── IPC: Start transcription ─────────────────────────────────────────────────
// Spawns the Python transcriber and streams JSON Lines progress to renderer.
// Returns { ok: true } immediately; progress arrives via 'transcribe:progress' events.
ipcMain.handle('transcribe:start', async (event, { videoPath, model, localModelsDir }) => {
  if (transcribeProcess) {
    return { ok: false, error: '已有转录任务正在运行' };
  }

  if (!localModelsDir) {
    return { ok: false, error: '请先加载视频处理文件夹（模型目录）' };
  }

  const resolved = getTranscriberCmd(videoPath, model, localModelsDir);
  if (resolved.error) {
    return { ok: false, error: resolved.error };
  }

  const { cmd, args, downloadRoot, hfEndpoint, localModelsDir: modelsDir } = resolved;
  console.log('[main] Spawning transcriber:', cmd, ...args);
  console.log('[main] Model cache:', downloadRoot, 'HF endpoint:', hfEndpoint);
  console.log('[main] Local models dir:', modelsDir || '(none)');

  fs.mkdirSync(downloadRoot, { recursive: true });

  const child = spawn(cmd, args, {
    env: {
      ...process.env,
      HF_ENDPOINT: hfEndpoint,
      HF_HOME: downloadRoot,
      HUGGINGFACE_HUB_CACHE: path.join(downloadRoot, 'hub'),
    },
    // onedir PyInstaller binary resolves libs relative to its own folder
    cwd: path.dirname(cmd),
  });
  transcribeProcess = child;

  let stdoutBuffer = '';
  let finished = false;

  const releaseIfCurrent = () => {
    if (transcribeProcess === child) transcribeProcess = null;
  };

  const markFinished = (msg) => {
    if (finished) return;
    finished = true;
    releaseIfCurrent();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('transcribe:progress', msg);
    }
  };

  child.stdout.on('data', (data) => {
    stdoutBuffer += data.toString();
    // Split on newlines; keep any incomplete final chunk in the buffer
    const lines = stdoutBuffer.split('\n');
    stdoutBuffer = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const msg = JSON.parse(line);
        // Release the lock as soon as we get a terminal event so the queue
        // can start the next job without waiting for process exit.
        if (msg?.type === 'done' || msg?.type === 'error') {
          markFinished(msg);
        } else if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('transcribe:progress', msg);
        }
      } catch (_) {
        // Non-JSON line — ignore (e.g. model download progress bars)
      }
    }
  });

  child.stderr.on('data', (data) => {
    // Model loading, HuggingFace warnings, etc. — just log, don't forward to UI
    console.error('[transcriber]', data.toString().trimEnd());
  });

  child.on('error', (err) => {
    console.error('[main] Transcriber process error:', err);
    let message = err.message;
    if (err.code === 'ENOENT') {
      message = app.isPackaged
        ? '无法启动转录组件，安装包可能不完整，请重新安装。'
        : `无法启动转录进程: ${cmd}`;
    }
    markFinished({ type: 'error', message });
  });

  child.on('close', (code, signal) => {
    releaseIfCurrent();
    if (finished) return;
    if (signal) {
      // Killed intentionally (user cancelled) — not an error
      console.log(`[main] Transcriber cancelled (signal: ${signal})`);
      markFinished({ type: 'error', message: '转录已取消' });
      return;
    }
    if (code !== 0) {
      markFinished({
        type: 'error',
        message: `转录进程异常退出 (code ${code})`,
      });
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

// ─── IPC: Pick / scan local Whisper models folder ────────────────────────────
ipcMain.handle('dialog:openModelsDir', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
  if (win && !win.isDestroyed()) {
    win.focus();
  }
  const result = await dialog.showOpenDialog(win || undefined, {
    title: '选择视频处理文件夹（含模型）',
    properties: ['openDirectory'],
    message: '请选择含 tiny / small 等模型子目录的文件夹',
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return scanModelsInDir(result.filePaths[0]);
});

ipcMain.handle('transcribe:scanModelsDir', async (_event, dirPath) => {
  return scanModelsInDir(dirPath);
});

// ─── IPC: Load video by path — no dialog (used by "Go Play" button) ───────────
ipcMain.handle('file:loadVideo', async (_event, videoPath) => {
  return readVideoPayload(videoPath);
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
  return readVideoPayload(result.filePaths[0]);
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
