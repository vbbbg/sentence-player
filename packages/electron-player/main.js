const { app, BrowserWindow, ipcMain, dialog, protocol } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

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

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  if (process.argv.includes('--dev')) {
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  }
}

// ─── Custom protocol: media:// → maps to local files ─────────────────────────
// This lets the renderer safely request local media via media://absolute/path
app.whenReady().then(() => {
  protocol.registerFileProtocol('media', (request, callback) => {
    const filePath = decodeURIComponent(request.url.replace('media://', ''));
    callback({ path: filePath });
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
function getTranscriberCmd(videoPath, model, language) {
  let cmd, args;

  if (app.isPackaged) {
    // Production: PyInstaller binary bundled alongside app resources
    cmd = path.join(process.resourcesPath, 'transcribe', 'transcribe');
    args = [videoPath, '--model', model, '--progress'];
  } else {
    // Development: use the venv python, falling back to system python3
    const venvPython = path.join(
      __dirname, '..', 'whisper-transcriber', '.venv', 'bin', 'python3'
    );
    const script = path.join(__dirname, '..', 'whisper-transcriber', 'transcribe.py');
    cmd = fs.existsSync(venvPython) ? venvPython : 'python3';
    args = [script, videoPath, '--model', model, '--progress'];
  }

  if (language) args.push('--language', language);
  return { cmd, args };
}

// ─── IPC: Start transcription ─────────────────────────────────────────────────
// Spawns the Python transcriber and streams JSON Lines progress to renderer.
// Returns { ok: true } immediately; progress arrives via 'transcribe:progress' events.
ipcMain.handle('transcribe:start', async (event, { videoPath, model, language }) => {
  if (transcribeProcess) {
    return { ok: false, error: '已有转录任务正在运行' };
  }

  const { cmd, args } = getTranscriberCmd(videoPath, model, language);
  console.log('[main] Spawning transcriber:', cmd, ...args);

  transcribeProcess = spawn(cmd, args, { env: { ...process.env } });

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
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('transcribe:progress', {
        type: 'error',
        message: err.message,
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
