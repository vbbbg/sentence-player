import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const packageRoot = path.resolve(__dirname, '../..');
export const fixturesDir = path.join(__dirname, '..', 'fixtures');
export const sampleVideo = path.join(fixturesDir, 'sample.mp4');
export const sampleMeta = path.join(fixturesDir, 'sample.mp4.sentences.json');
export const modelsDir = path.join(fixturesDir, 'models');

function resolveElectronBinary() {
  const electronPath = require('electron');
  if (typeof electronPath !== 'string') {
    throw new Error('Could not resolve Electron binary path');
  }
  return electronPath;
}

function buildEnv(overrides = {}) {
  const userData = overrides.userData
    || fs.mkdtempSync(path.join(os.tmpdir(), 'sp-e2e-'));
  const env = { ...process.env, ...overrides.env };
  // Cursor/IDE shells often set this; it breaks real Electron windows.
  delete env.ELECTRON_RUN_AS_NODE;

  env.SP_E2E = '1';
  env.SP_E2E_USER_DATA = userData;
  env.SP_E2E_VIDEO = overrides.videoPath || sampleVideo;
  env.SP_E2E_MODELS_DIR = overrides.modelsDir || modelsDir;
  env.SP_E2E_MOCK_TRANSCRIBE = overrides.mockTranscribe === false ? '0' : '1';
  return { env, userData };
}

async function launchOnce(overrides = {}) {
  if (!fs.existsSync(sampleVideo)) {
    throw new Error(`Missing fixture video: ${sampleVideo}. Run: pnpm prepare:e2e`);
  }

  const { env, userData } = buildEnv(overrides);
  const retainUserData = !!overrides.retainUserData;
  const app = await electron.launch({
    executablePath: resolveElectronBinary(),
    args: [packageRoot, '--e2e'],
    cwd: packageRoot,
    env,
    timeout: 60_000,
  });

  const page = await app.firstWindow({ timeout: 60_000 });
  await page.waitForLoadState('domcontentloaded');
  await page.waitForSelector('#app', { timeout: 30_000 });

  const ready = await page
    .waitForFunction(() => !!(window.electronAPI && window.electronAPI.loadVideoByPath), null, {
      timeout: 8_000,
    })
    .then(() => true)
    .catch(() => false);

  if (!ready) {
    const diag = await page.evaluate(() => ({
      url: location.href,
      hasAPI: typeof window.electronAPI,
      title: document.title,
    })).catch(() => ({}));
    await app.close().catch(() => {});
    if (!retainUserData) {
      fs.rmSync(userData, { recursive: true, force: true });
    }
    const err = new Error(
      `electronAPI missing after launch (url=${diag.url}, hasAPI=${diag.hasAPI}). `
      + 'Often caused by macOS Gatekeeper after clearing Electron xattrs — retrying once.',
    );
    err.retriable = true;
    throw err;
  }

  return {
    app,
    page,
    userData,
    async close({ deleteUserData } = {}) {
      await app.close().catch(() => {});
      const shouldDelete = deleteUserData ?? !retainUserData;
      if (shouldDelete) {
        fs.rmSync(userData, { recursive: true, force: true });
      }
    },
  };
}

/**
 * Launch Electron with SP_E2E mocks (dialogs + fake transcription).
 * Loads the built renderer (no Vite). Retries once if preload fails to bind.
 *
 * @param {{ userData?: string, retainUserData?: boolean, videoPath?: string, modelsDir?: string, mockTranscribe?: boolean, env?: Record<string,string> }} [overrides]
 */
export async function launchApp(overrides = {}) {
  try {
    return await launchOnce(overrides);
  } catch (err) {
    if (!err?.retriable) throw err;
    console.warn('[e2e]', err.message);
    return launchOnce(overrides);
  }
}

/** Open fixture video through the UI (SP_E2E mocks the file dialog). */
export async function openFixtureVideo(page) {
  await page.click('[aria-label="打开视频"]');
  await page.waitForFunction(() => {
    const v = document.querySelector('#video');
    return v && v.readyState >= 2 && Number.isFinite(v.duration) && v.duration > 0;
  }, null, { timeout: 20_000 });
}

export async function videoState(page) {
  return page.evaluate(() => {
    const v = document.querySelector('#video');
    if (!v) return null;
    return {
      paused: v.paused,
      currentTime: v.currentTime,
      duration: v.duration,
      readyState: v.readyState,
      src: v.currentSrc || v.src,
    };
  });
}

export async function waitForPlayback(page, { minTime = 0.2 } = {}) {
  await page.waitForFunction(
    (min) => {
      const v = document.querySelector('#video');
      return v && !v.paused && v.currentTime >= min;
    },
    minTime,
    { timeout: 15_000 },
  );
}
