const { app, BrowserWindow, ipcMain, dialog, protocol } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { Readable } = require('stream');
const { spawn } = require('child_process');

const isE2E = process.env.SP_E2E === '1' || process.argv.includes('--e2e');

/**
 * Stable userData folder name. Must NOT follow Electron's default
 * (package.json `name` vs top-level `productName` vs CFBundleName), which can
 * silently switch folders between unpackaged / packaged / OS builds and look
 * like "cache disappeared after quit".
 *
 * Prefer the product-facing name; migrate from older `electron-player` if needed.
 */
const STABLE_USER_DATA_NAME = 'Sentence Player';
const LEGACY_USER_DATA_NAMES = ['electron-player'];

function dirHasAppData(dir) {
  if (!dir || !fs.existsSync(dir)) return false;
  try {
    return (
      fs.existsSync(path.join(dir, 'transcript-cache'))
      || fs.existsSync(path.join(dir, 'app-state'))
      || fs.existsSync(path.join(dir, 'Local Storage'))
      || fs.existsSync(path.join(dir, 'whisper-models'))
    );
  } catch {
    return false;
  }
}

function configureUserDataPath() {
  // Isolate e2e runs from the developer's real userData (playlist, jobs, models).
  if (isE2E && process.env.SP_E2E_USER_DATA) {
    app.setPath('userData', process.env.SP_E2E_USER_DATA);
    return;
  }

  const appData = app.getPath('appData');
  const target = path.join(appData, STABLE_USER_DATA_NAME);

  for (const legacyName of LEGACY_USER_DATA_NAMES) {
    const legacy = path.join(appData, legacyName);
    if (legacy === target) continue;
    if (!dirHasAppData(legacy)) continue;
    if (dirHasAppData(target)) {
      // Both exist — keep target; leave legacy in place for manual recovery.
      console.warn(
        '[main] Found legacy userData at',
        legacy,
        'but also',
        target,
        '— using the stable path. Legacy left untouched.',
      );
      break;
    }
    try {
      fs.renameSync(legacy, target);
      console.log('[main] Migrated userData:', legacy, '->', target);
    } catch (err) {
      // Folder locked / cross-device: stay on legacy so we never drop data.
      console.warn(
        '[main] Could not migrate userData to stable path, keeping legacy:',
        err.message || err,
      );
      app.setPath('userData', legacy);
      return;
    }
    break;
  }

  app.setPath('userData', target);
}

configureUserDataPath();

function getAppStateDir() {
  return path.join(app.getPath('userData'), 'app-state');
}

function appStatePath(key) {
  const safe = String(key || '').replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!safe) throw new Error('invalid app-state key');
  return path.join(getAppStateDir(), `${safe}.json`);
}

function readAppState(key, fallback = null) {
  const filePath = appStatePath(key);
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch (err) {
    console.error('[main] Failed to read app-state:', key, err.message || err);
    return fallback;
  }
}

function writeAppState(key, value) {
  const filePath = appStatePath(key);
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf-8');
    fs.renameSync(tmp, filePath);
    return { ok: true };
  } catch (err) {
    console.error('[main] Failed to write app-state:', key, err.message || err);
    return { ok: false, error: err.message || String(err) };
  }
}

function logPersistencePaths() {
  const userData = app.getPath('userData');
  const transcriptCache = path.join(userData, 'transcript-cache');
  const appState = getAppStateDir();
  console.log(
    '[main] Persistence:',
    JSON.stringify({
      isPackaged: app.isPackaged,
      appName: app.getName(),
      userData,
      transcriptCache,
      appState,
    }),
  );
}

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
let mockTranscribeCancel = null;

function e2eVideoPath() {
  return process.env.SP_E2E_VIDEO || null;
}

function e2eModelsDir() {
  return process.env.SP_E2E_MODELS_DIR || null;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

/** App-internal transcript cache: userData/transcript-cache/<hash>/<model>.sentences.json */
function getTranscriptCacheRoot() {
  return path.join(app.getPath('userData'), 'transcript-cache');
}

/** Canonical model id for cache filenames (builtin Small → `small`). */
function normalizeModelId(model) {
  const raw = String(model || 'small').trim().toLowerCase();
  return raw.replace(/[^a-z0-9._-]/g, '_') || 'small';
}

/**
 * Path strings that may have been used as cache keys for the same file.
 * Prefer realpath; keep raw/resolve/NFC/NFD so older caches still hit.
 */
function videoPathKeyVariants(videoPath) {
  const raw = String(videoPath || '').trim();
  if (!raw) return [];
  const variants = new Set([raw]);
  try {
    variants.add(path.normalize(raw));
  } catch {
    // ignore
  }
  try {
    variants.add(path.resolve(raw));
  } catch {
    // ignore
  }
  try {
    variants.add(fs.realpathSync(path.resolve(raw)));
  } catch {
    // missing / unreadable — keep resolve/raw only
  }
  try {
    variants.add(raw.normalize('NFC'));
    variants.add(raw.normalize('NFD'));
  } catch {
    // ignore
  }
  return [...variants].filter(Boolean);
}

/** Stable path used for new cache writes (realpath when possible). */
function canonicalizeVideoPath(videoPath) {
  const variants = videoPathKeyVariants(videoPath);
  if (!variants.length) return '';
  // Prefer realpath entry when it exists on disk.
  for (const v of variants) {
    try {
      if (fs.existsSync(v)) return fs.realpathSync(v);
    } catch {
      // continue
    }
  }
  return variants[variants.length - 1] || variants[0];
}

function hashVideoPath(videoPath) {
  return crypto.createHash('sha1').update(String(videoPath || '')).digest('hex');
}

function getTranscriptCachePath(videoPath, model) {
  const safeModel = normalizeModelId(model);
  const key = canonicalizeVideoPath(videoPath) || String(videoPath || '');
  return path.join(getTranscriptCacheRoot(), hashVideoPath(key), `${safeModel}.sentences.json`);
}

function readJsonFile(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch (e) {
    console.error('[main] Failed to parse JSON:', filePath, e);
    return null;
  }
}

function isValidTranscriptCache(metadata) {
  return !!(metadata && Array.isArray(metadata.segments) && metadata.segments.length > 0);
}

/**
 * Find an existing valid cache for video+model across path-string aliases.
 * Returns { outputPath, metadata, model } or null.
 */
function findValidTranscriptCache(videoPath, model) {
  const modelId = normalizeModelId(model);
  const seen = new Set();
  for (const key of videoPathKeyVariants(videoPath)) {
    const candidate = path.join(
      getTranscriptCacheRoot(),
      hashVideoPath(key),
      `${modelId}.sentences.json`,
    );
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    if (!fs.existsSync(candidate)) continue;
    const metadata = readJsonFile(candidate);
    if (isValidTranscriptCache(metadata)) {
      return { outputPath: candidate, metadata, model: modelId };
    }
  }
  return null;
}

function listTranscriptsForVideo(videoPath) {
  const byModel = new Map();
  for (const key of videoPathKeyVariants(videoPath)) {
    const dir = path.join(getTranscriptCacheRoot(), hashVideoPath(key));
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.sentences.json')) continue;
      const metaPath = path.join(dir, name);
      const model = name.replace(/\.sentences\.json$/, '');
      const metadata = readJsonFile(metaPath);
      if (!isValidTranscriptCache(metadata)) continue;
      let mtime = 0;
      try {
        mtime = fs.statSync(metaPath).mtimeMs;
      } catch {
        // ignore
      }
      const prev = byModel.get(model);
      if (!prev || mtime >= prev.mtime) {
        byModel.set(model, { model, metaPath, mtime });
      }
    }
  }
  return Array.from(byModel.values()).sort((a, b) => b.mtime - a.mtime);
}

function pickTranscriptForVideo(videoPath, { model, metaPath } = {}) {
  // Preference: explicit metaPath → explicit model → builtin `small` if cached →
  // newest mtime among remaining caches → legacy sidecar beside the video.
  if (metaPath && fs.existsSync(metaPath)) {
    const metadata = readJsonFile(metaPath);
    return {
      metaPath,
      metadata,
      model: normalizeModelId(model || metadata?.model || '') || model || metadata?.model || null,
    };
  }
  if (model) {
    const hit = findValidTranscriptCache(videoPath, model);
    if (hit) {
      return { metaPath: hit.outputPath, metadata: hit.metadata, model: hit.model };
    }
  }
  const available = listTranscriptsForVideo(videoPath);
  if (available.length) {
    const preferred =
      available.find((a) => a.model === 'small')
      || available[0];
    return {
      metaPath: preferred.metaPath,
      metadata: readJsonFile(preferred.metaPath),
      model: preferred.model,
    };
  }
  // Legacy sidecar next to the video (read-only compatibility).
  for (const key of videoPathKeyVariants(videoPath)) {
    const legacy = `${key}.sentences.json`;
    if (!fs.existsSync(legacy)) continue;
    const metadata = readJsonFile(legacy);
    if (!isValidTranscriptCache(metadata)) continue;
    return {
      metaPath: legacy,
      metadata,
      model: normalizeModelId(metadata?.model || '') || metadata?.model || null,
    };
  }
  return { metaPath: null, metadata: null, model: null };
}

function deleteTranscriptFile(metaPath) {
  if (!metaPath || !fs.existsSync(metaPath)) return { ok: true, deleted: false };
  const root = getTranscriptCacheRoot();
  const resolved = path.resolve(metaPath);
  // Only delete files inside our cache (never wipe user video sidecars via this API).
  if (!resolved.startsWith(path.resolve(root) + path.sep) && resolved !== path.resolve(root)) {
    return { ok: false, error: '只能删除应用缓存中的转录结果' };
  }
  try {
    fs.unlinkSync(resolved);
    const dir = path.dirname(resolved);
    if (fs.existsSync(dir) && fs.readdirSync(dir).length === 0) {
      fs.rmdirSync(dir);
    }
    return { ok: true, deleted: true };
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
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

function readVideoPayload(videoPath, opts = {}) {
  if (!videoPath || !fs.existsSync(videoPath)) return null;
  const picked = pickTranscriptForVideo(videoPath, opts);
  return {
    videoPath,
    metadata: picked.metadata,
    metaPath: picked.metaPath,
    model: picked.model,
    fileUrl: toPlayableUrl(videoPath),
  };
}

function createWindow() {
  // Window chrome icon (Linux/Windows). macOS dock icon comes from the .app bundle.
  const appIconPath = path.join(__dirname, 'build', 'icon.png');

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 500,
    backgroundColor: '#0d0d0f',
    titleBarStyle: 'hiddenInset',    // macOS: traffic lights inside window
    vibrancy: 'under-window',
    icon: fs.existsSync(appIconPath) ? appIconPath : undefined,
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
    if (!isE2E) {
      mainWindow.webContents.openDevTools({ mode: 'detach' });
    }
  } else {
    mainWindow.loadFile(path.join(__dirname, 'renderer-dist', 'index.html'));
  }
}

app.whenReady().then(() => {
  logPersistencePaths();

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
  // Kill any running transcription when app exits.
  // Never delete transcript-cache / app-state / userData on quit.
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

const BUILTIN_MODEL_ID = 'small';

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
  small: 'Small — 内置',
  medium: 'Medium — 慢，精度高',
  'large-v2': 'Large v2',
  'large-v3': 'Large v3 — 最精准',
  large: 'Large',
};

function looksLikeModelDir(dirPath) {
  if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) return false;
  return MODEL_MARKERS.some((name) => fs.existsSync(path.join(dirPath, name)));
}

function collectModelsInBase(base) {
  if (!fs.existsSync(base) || !fs.statSync(base).isDirectory()) return [];
  return fs
    .readdirSync(base, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .filter((d) => looksLikeModelDir(path.join(base, d.name)))
    .map((d) => ({
      id: d.name,
      label: MODEL_LABELS[d.name] || d.name,
      path: path.join(base, d.name),
      root: base,
      builtin: false,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** Built-in Small model (packaged or monorepo). Always preferred over user copies. */
function getBuiltinModels() {
  const root = getLocalModelsDir();
  if (!root) return [];
  const smallPath = path.join(root, BUILTIN_MODEL_ID);
  if (!looksLikeModelDir(smallPath)) return [];
  return [{
    id: BUILTIN_MODEL_ID,
    label: MODEL_LABELS[BUILTIN_MODEL_ID] || BUILTIN_MODEL_ID,
    path: smallPath,
    root,
    builtin: true,
  }];
}

/**
 * Scan a user folder for model subdirs (or nested models/).
 * Does not include built-in merge — use catalogModels().
 */
function scanUserModelsDir(rootDir) {
  if (!rootDir || !fs.existsSync(rootDir)) {
    return { dir: rootDir || null, models: [], error: rootDir ? '文件夹不存在' : null };
  }

  let models = collectModelsInBase(rootDir);
  let resolvedDir = rootDir;
  if (!models.length) {
    const nested = path.join(rootDir, 'models');
    models = collectModelsInBase(nested);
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

/**
 * Catalog = built-in Small (always, if present) ∪ user folder models.
 * Built-in Small wins on id collision. Invalid/missing user folders are dropped
 * so the app still works with built-in only (no error spam).
 */
function catalogModels(userDir) {
  const builtin = getBuiltinModels();
  const byId = new Map();

  if (userDir) {
    const scanned = scanUserModelsDir(userDir);
    if (scanned.error && !scanned.models.length) {
      // Stale or missing extra folder — ignore it; built-in Small is enough.
      if (builtin.length) {
        return { dir: null, models: builtin, error: null, userDir: null };
      }
      return {
        dir: null,
        models: [],
        error: scanned.error || '未找到可用模型',
        userDir: null,
      };
    }
    for (const m of scanned.models) {
      byId.set(m.id, m);
    }
    // Built-in Small always wins over a user-provided small.
    for (const m of builtin) byId.set(m.id, m);
    const models = Array.from(byId.values()).sort((a, b) => a.id.localeCompare(b.id));
    if (!models.length) {
      return {
        dir: null,
        models: [],
        error: '未找到可用模型',
        userDir: null,
      };
    }
    return {
      dir: scanned.dir,
      models,
      error: null,
      userDir: scanned.dir,
    };
  }

  if (!builtin.length) {
    return {
      dir: null,
      models: [],
      error: '未找到内置 Small 模型。开发环境请先下载：pnpm --dir packages/whisper-transcriber download:models:small',
      userDir: null,
    };
  }
  return { dir: null, models: builtin, error: null, userDir: null };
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

function getPackagedTranscribeBin() {
  const binName = process.platform === 'win32' ? 'transcribe.exe' : 'transcribe';
  return path.join(process.resourcesPath, 'transcribe', binName);
}

function getTranscriberCmd(videoPath, model, localModelsDir, outputPath) {
  const packagedBin = getPackagedTranscribeBin();
  const downloadRoot = getModelCacheDir();
  const modelsDir = localModelsDir || getLocalModelsDir();
  // Offline-first: still pass a mirror endpoint in case local model is incomplete.
  const hfEndpoint = 'https://hf-mirror.com';

  let cmd;
  let args;

  if (app.isPackaged) {
    if (!fs.existsSync(packagedBin)) {
      const altUnix = path.join(process.resourcesPath, 'transcribe', 'transcribe');
      const altWin = path.join(process.resourcesPath, 'transcribe', 'transcribe.exe');
      const dir = path.join(process.resourcesPath, 'transcribe');
      let listing = '(目录不存在)';
      try {
        if (fs.existsSync(dir)) listing = fs.readdirSync(dir).slice(0, 12).join(', ') || '(空)';
      } catch {
        listing = '(无法读取)';
      }
      // Common failure: macOS/Linux build:bin shipped into a Windows installer (no .exe).
      if (process.platform === 'win32' && fs.existsSync(altUnix) && !fs.existsSync(altWin)) {
        return {
          error:
            `找不到转录程序: ${packagedBin}（安装包里是 Unix 版 transcribe，不是 transcribe.exe）。`
            + '请在 Windows 本机重新执行 build:bin 后再打包。',
        };
      }
      return {
        error: `找不到转录程序: ${packagedBin}（resources 内容: ${listing}）。请重新安装完整安装包。`,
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
  if (outputPath) args.push('--output', outputPath);
  return { cmd, args, downloadRoot, hfEndpoint, localModelsDir: modelsDir, outputPath };
}

/**
 * Fast fake Whisper for e2e: writes .sentences.json and emits the same progress
 * events as the real transcriber, without downloading models.
 */
function startMockTranscribe({ videoPath, model, localModelsDir }) {
  if (transcribeProcess) {
    return { ok: false, error: '已有转录任务正在运行' };
  }
  if (!videoPath || !fs.existsSync(videoPath)) {
    return { ok: false, error: '视频文件不存在' };
  }
  void localModelsDir;

  const modelId = normalizeModelId(model);
  const canonicalVideoPath = canonicalizeVideoPath(videoPath);
  const outputPath = getTranscriptCachePath(canonicalVideoPath, modelId);

  const send = (msg) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('transcribe:progress', msg);
    }
  };

  const cached = findValidTranscriptCache(videoPath, modelId);
  if (cached) {
    const existing = cached.metadata;
    const reusedPath = cached.outputPath;
    const totalSegments = existing.segments.length;
    return {
      ok: true,
      reused: true,
      outputPath: reusedPath,
      total_segments: totalSegments,
      language: existing.language || 'en',
      model: modelId,
      videoPath: canonicalVideoPath || videoPath,
    };
  }

  let cancelled = false;
  const mockHandle = {
    kill() {
      cancelled = true;
    },
  };
  transcribeProcess = mockHandle;
  mockTranscribeCancel = () => {
    cancelled = true;
  };

  const release = () => {
    if (transcribeProcess === mockHandle) transcribeProcess = null;
    mockTranscribeCancel = null;
  };

  (async () => {
    try {
      send({ type: 'start' });
      await sleep(40);
      if (cancelled) {
        release();
        send({ type: 'error', message: '转录已取消' });
        return;
      }

      send({ type: 'status', message: 'e2e mock: 模型已就绪' });
      await sleep(40);

      const segments = [
        { id: 0, start: 1.0, end: 2.5, text: 'First sentence for e2e.' },
        { id: 1, start: 4.0, end: 5.5, text: 'Second sentence for e2e.' },
        { id: 2, start: 8.0, end: 9.5, text: 'Third sentence for e2e.' },
      ];

      for (let i = 0; i < segments.length; i += 1) {
        if (cancelled) {
          release();
          send({ type: 'error', message: '转录已取消' });
          return;
        }
        send({
          type: 'segment',
          index: i,
          percent: Math.round(((i + 1) / segments.length) * 100),
          segment: segments[i],
        });
        await sleep(40);
      }

      fs.mkdirSync(path.dirname(outputPath), { recursive: true });
      const metadata = {
        version: '1.0',
        source: path.basename(canonicalVideoPath || videoPath),
        video_path: canonicalVideoPath || videoPath,
        duration: 30,
        language: 'en',
        language_probability: 1,
        model: modelId,
        segments,
      };
      fs.writeFileSync(outputPath, JSON.stringify(metadata, null, 2), 'utf-8');
      release();
      send({
        type: 'done',
        total_segments: segments.length,
        elapsed: 0.2,
        language: 'en',
        output_path: outputPath,
        model: modelId,
        video_path: canonicalVideoPath || videoPath,
      });
    } catch (err) {
      release();
      send({ type: 'error', message: err.message || String(err) });
    }
  })();

  return { ok: true, outputPath, videoPath: canonicalVideoPath || videoPath };
}

// ─── IPC: Start transcription ─────────────────────────────────────────────────
// Spawns the Python transcriber and streams JSON Lines progress to renderer.
// Returns { ok: true } immediately; progress arrives via 'transcribe:progress' events.
ipcMain.handle('transcribe:start', async (event, { videoPath, model, localModelsDir }) => {
  if (isE2E && process.env.SP_E2E_MOCK_TRANSCRIBE !== '0') {
    return startMockTranscribe({ videoPath, model, localModelsDir });
  }

  if (transcribeProcess) {
    return { ok: false, error: '已有转录任务正在运行' };
  }

  // Prefer job-provided root (per selected model); fall back to built-in models root.
  const modelsRoot = localModelsDir || getLocalModelsDir();
  if (!modelsRoot) {
    const expected = app.isPackaged
      ? path.join(process.resourcesPath, 'models')
      : path.join(__dirname, '..', 'whisper-transcriber', 'models');
    return {
      ok: false,
      error: `找不到模型目录（内置 Small 未安装）。期望路径: ${expected}`,
    };
  }
  if (!model) {
    return { ok: false, error: '请选择模型' };
  }
  if (!videoPath || !fs.existsSync(videoPath)) {
    return { ok: false, error: '视频文件不存在' };
  }

  const modelId = normalizeModelId(model);
  const canonicalVideoPath = canonicalizeVideoPath(videoPath);
  const outputPath = getTranscriptCachePath(canonicalVideoPath, modelId);

  const cached = findValidTranscriptCache(videoPath, modelId);
  if (cached) {
    const existing = cached.metadata;
    const reusedPath = cached.outputPath;
    const totalSegments = existing.segments.length;
    return {
      ok: true,
      reused: true,
      outputPath: reusedPath,
      total_segments: totalSegments,
      language: existing.language || '',
      model: modelId,
      videoPath: canonicalVideoPath || videoPath,
    };
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  const resolved = getTranscriberCmd(canonicalVideoPath || videoPath, modelId, modelsRoot, outputPath);
  if (resolved.error) {
    return { ok: false, error: resolved.error };
  }

  const { cmd, args, downloadRoot, hfEndpoint, localModelsDir: modelsDir } = resolved;
  console.log('[main] resourcesPath:', process.resourcesPath);
  console.log('[main] Spawning transcriber:', cmd);
  console.log('[main] Args:', args);
  console.log('[main] Model cache:', downloadRoot, 'HF endpoint:', hfEndpoint);
  console.log('[main] Local models dir:', modelsDir || '(none)');
  console.log('[main] Transcript output:', outputPath);

  fs.mkdirSync(downloadRoot, { recursive: true });

  // Pass args as an array (shell: false) so paths with spaces
  // (e.g. C:\Program Files\...) need no extra quoting.
  const child = spawn(cmd, args, {
    env: {
      ...process.env,
      HF_ENDPOINT: hfEndpoint,
      HF_HOME: downloadRoot,
      HUGGINGFACE_HUB_CACHE: path.join(downloadRoot, 'hub'),
    },
    // onedir PyInstaller binary resolves libs relative to its own folder
    cwd: path.dirname(cmd),
    windowsHide: true,
    shell: false,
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
        if (msg?.type === 'done') {
          markFinished({
            ...msg,
            model: msg.model || modelId,
            output_path: msg.output_path || outputPath,
            video_path: canonicalVideoPath || videoPath,
          });
        } else if (msg?.type === 'error') {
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
        ? `找不到转录程序或依赖: ${cmd}（ENOENT）。安装包可能缺少 transcribe.exe / _internal，请在目标系统重新打包。`
        : `找不到转录进程: ${cmd}`;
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

  return { ok: true, outputPath, videoPath: canonicalVideoPath || videoPath };
});

// ─── IPC: Cancel transcription ────────────────────────────────────────────────
ipcMain.handle('transcribe:cancel', () => {
  if (mockTranscribeCancel) {
    mockTranscribeCancel();
    mockTranscribeCancel = null;
  }
  if (transcribeProcess) {
    transcribeProcess.kill('SIGTERM');
    transcribeProcess = null;
  }
});

// ─── IPC: Open video file dialog (Process tab) ───────────────────────────────
ipcMain.handle('dialog:openVideoForProcess', async () => {
  if (isE2E && e2eVideoPath()) {
    const p = e2eVideoPath();
    return canonicalizeVideoPath(p) || p;
  }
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
  return canonicalizeVideoPath(result.filePaths[0]) || result.filePaths[0];
});

// ─── IPC: Pick / scan local Whisper models folder ────────────────────────────
ipcMain.handle('dialog:openModelsDir', async (event) => {
  if (isE2E && e2eModelsDir()) {
    return catalogModels(e2eModelsDir());
  }
  const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
  if (win && !win.isDestroyed()) {
    win.focus();
  }
  const result = await dialog.showOpenDialog(win || undefined, {
    title: '选择额外模型文件夹（将与内置 Small 合并）',
    properties: ['openDirectory'],
    message: '可选：添加 tiny / medium 等模型；内置 Small 始终可用且不可替换',
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return catalogModels(result.filePaths[0]);
});

ipcMain.handle('transcribe:scanModelsDir', async (_event, dirPath) => {
  return catalogModels(dirPath || null);
});

ipcMain.handle('transcribe:listModels', async (_event, dirPath) => {
  return catalogModels(dirPath || null);
});

// ─── IPC: Load video by path — no dialog (used by "Go Play" button) ───────────
ipcMain.handle('file:loadVideo', async (_event, videoPath, opts = {}) => {
  const resolved = videoPath ? (canonicalizeVideoPath(videoPath) || videoPath) : videoPath;
  return readVideoPayload(resolved, opts || {});
});

ipcMain.handle('transcript:delete', async (_event, metaPath) => {
  return deleteTranscriptFile(metaPath);
});

ipcMain.handle('transcript:list', async (_event, videoPath) => {
  if (!videoPath) return [];
  return listTranscriptsForVideo(videoPath);
});

ipcMain.handle('transcript:resolve', async (_event, videoPath, opts = {}) => {
  if (!videoPath) return null;
  return pickTranscriptForVideo(videoPath, opts || {});
});

// ─── IPC: Open video file dialog (Player tab) ────────────────────────────────
ipcMain.handle('dialog:openVideo', async () => {
  if (isE2E && e2eVideoPath()) {
    const p = e2eVideoPath();
    return readVideoPayload(canonicalizeVideoPath(p) || p);
  }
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
  const videoPath = canonicalizeVideoPath(result.filePaths[0]) || result.filePaths[0];
  return readVideoPayload(videoPath);
});

// ─── IPC: Get app version ─────────────────────────────────────────────────────
ipcMain.handle('app:version', () => app.getVersion());

// ─── IPC: Durable app state (playlist / jobs / settings) under userData ───────
// Prefer these over renderer localStorage: file:// origins can differ between
// DMG vs /Applications (or install dir changes), making localStorage look empty.
ipcMain.on('appState:get', (event, key) => {
  try {
    event.returnValue = { ok: true, value: readAppState(key, null) };
  } catch (err) {
    event.returnValue = { ok: false, error: err.message || String(err), value: null };
  }
});

ipcMain.on('appState:set', (event, key, value) => {
  event.returnValue = writeAppState(key, value);
});

ipcMain.handle('app:paths', () => ({
  userData: app.getPath('userData'),
  transcriptCache: getTranscriptCacheRoot(),
  appState: getAppStateDir(),
  isPackaged: app.isPackaged,
  appName: app.getName(),
}));
