import { test, expect } from '@playwright/test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  launchApp,
  openFixtureVideo,
  videoState,
  waitForPlayback,
  sampleVideo,
  sampleMeta,
  modelsDir,
} from './helpers/launch.mjs';

test.describe.configure({ mode: 'serial' });

test('plays a local video', async () => {
  const session = await launchApp();
  const { page } = session;
  try {
    await openFixtureVideo(page);
    await waitForPlayback(page, { minTime: 0.15 });

    const before = await videoState(page);
    expect(before?.paused).toBe(false);
    expect(before?.duration).toBeGreaterThan(1);

    await page.waitForTimeout(400);
    const after = await videoState(page);
    expect(after.currentTime).toBeGreaterThan(before.currentTime);
  } finally {
    await session.close();
  }
});

test('transcribes a video (mocked Whisper) into app transcript cache', async () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-e2e-tx-'));
  const videoCopy = path.join(workDir, 'clip.mp4');
  fs.copyFileSync(sampleVideo, videoCopy);
  const legacySidecar = `${videoCopy}.sentences.json`;
  if (fs.existsSync(legacySidecar)) fs.unlinkSync(legacySidecar);

  const session = await launchApp({ videoPath: videoCopy, modelsDir });
  const { page, userData } = session;
  try {
    await page.click('#btn-show-transcribe');
    await expect(page.locator('#transcribe-drawer')).toHaveClass(/open/);

    await page.click('#drop-zone');
    await expect(page.locator('#drop-zone')).toHaveClass(/has-file/);

    // Built-in Small is available without picking a folder; optional merge still works.
    await expect(page.locator('#model-select')).not.toBeDisabled({ timeout: 10_000 });
    await expect(page.locator('#model-select option[value="small"]')).toHaveCount(1);

    await expect(page.locator('#btn-start-transcribe')).toBeEnabled();
    await page.click('#btn-start-transcribe');

    await expect(page.locator('.task-item.status-done')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.task-item.status-done .task-item-status')).toHaveText('完成');
    await expect(page.locator('.task-item.status-done .task-item-sub')).toContainText('个句子');

    // Transcript lives under Electron userData, not beside the video.
    expect(fs.existsSync(legacySidecar)).toBe(false);
    const cacheRoot = path.join(userData, 'transcript-cache');
    expect(fs.existsSync(cacheRoot)).toBe(true);
    const cachedFiles = fs.readdirSync(cacheRoot, { recursive: true })
      .filter((name) => String(name).endsWith('.sentences.json'));
    expect(cachedFiles.length).toBeGreaterThanOrEqual(1);
    const outMeta = path.join(cacheRoot, cachedFiles[0]);
    expect(outMeta.endsWith('small.sentences.json')).toBe(true);

    const meta = JSON.parse(fs.readFileSync(outMeta, 'utf-8'));
    expect(meta.segments?.length).toBeGreaterThanOrEqual(3);
    expect(meta.model).toBe('small');

    await page.click('.task-item.status-done .task-link:text("播放")');
    await page.waitForFunction(() => {
      const v = document.querySelector('#video');
      return v && v.readyState >= 2 && Number.isFinite(v.duration) && v.duration > 0;
    }, null, { timeout: 20_000 });

    await expect(page.locator('.sentence-item')).toHaveCount(meta.segments.length);
    await expect(page.locator('#meta-badge')).toHaveText(`${meta.segments.length} 句`);

    // Playlist row shows model label (not just 有字幕).
    await page.click('[data-tip="播放列表 (P)"]');
    await expect(page.locator('#library-popover')).toHaveClass(/open/);
    await expect(page.locator('.library-badge.on').first()).toContainText('small');
    await page.keyboard.press('Escape');

    // Same video+model again → reuse cache (still no sidecar next to video).
    await page.click('#btn-show-transcribe');
    await page.click('#drop-zone');
    await expect(page.locator('#btn-start-transcribe')).toBeEnabled();
    await page.click('#btn-start-transcribe');
    await expect(page.locator('.task-item.status-done .task-item-status').first()).toHaveText('已复用', {
      timeout: 15_000,
    });
    await expect(page.locator('.task-item.status-done .task-item-sub').first()).toContainText('复用缓存');
    expect(fs.existsSync(legacySidecar)).toBe(false);
    expect(cachedFiles.length).toBe(
      fs.readdirSync(cacheRoot, { recursive: true })
        .filter((name) => String(name).endsWith('.sentences.json')).length,
    );
  } finally {
    await session.close();
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('keeps transcript cache after playlist remove and allows model switch', async () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-e2e-switch-'));
  const videoCopy = path.join(workDir, 'clip.mp4');
  fs.copyFileSync(sampleVideo, videoCopy);
  const legacySidecar = `${videoCopy}.sentences.json`;
  if (fs.existsSync(legacySidecar)) fs.unlinkSync(legacySidecar);

  const session = await launchApp({ videoPath: videoCopy, modelsDir });
  const { page, userData } = session;
  try {
    await page.click('#btn-show-transcribe');
    await page.click('#drop-zone');
    await expect(page.locator('#btn-start-transcribe')).toBeEnabled({ timeout: 10_000 });
    await page.click('#btn-start-transcribe');
    await expect(page.locator('.task-item.status-done')).toBeVisible({ timeout: 15_000 });

    const cacheRoot = path.join(userData, 'transcript-cache');
    const canonicalVideo = fs.realpathSync(videoCopy);
    const hash = crypto.createHash('sha1').update(canonicalVideo).digest('hex');
    const videoCacheDir = path.join(cacheRoot, hash);
    expect(fs.existsSync(path.join(videoCacheDir, 'small.sentences.json'))).toBe(true);

    // Plant a second model cache so the player can switch without re-transcribing.
    const altMeta = {
      version: '1.0',
      source: 'clip.mp4',
      video_path: videoCopy,
      duration: 30,
      language: 'en',
      model: 'base',
      segments: [
        { id: 0, start: 0.5, end: 2.0, text: 'alt one' },
        { id: 1, start: 2.5, end: 4.0, text: 'alt two' },
      ],
    };
    fs.writeFileSync(
      path.join(videoCacheDir, 'base.sentences.json'),
      JSON.stringify(altMeta, null, 2),
      'utf-8',
    );

    await page.click('.task-item.status-done .task-link:text("播放")');
    await page.waitForFunction(() => {
      const v = document.querySelector('#video');
      return v && v.readyState >= 2 && Number.isFinite(v.duration) && v.duration > 0;
    }, null, { timeout: 20_000 });

    const modelSelect = page.locator('#transcript-model-select');
    await expect(modelSelect).toBeVisible();
    await expect(modelSelect.locator('option')).toHaveCount(2);
    await expect(modelSelect).toHaveValue('small');

    await modelSelect.selectOption('base');
    await expect(page.locator('.sentence-item')).toHaveCount(2);
    await expect(page.locator('#meta-badge')).toHaveText('2 句');
    await expect(modelSelect).toHaveValue('base');

    // Removing a playlist row must not delete caches.
    await page.click('[data-tip="播放列表 (P)"]');
    await expect(page.locator('#library-popover')).toHaveClass(/open/);
    const beforeCached = fs.readdirSync(videoCacheDir)
      .filter((name) => name.endsWith('.sentences.json'));
    expect(beforeCached.sort()).toEqual(['base.sentences.json', 'small.sentences.json']);

    await page.locator('.library-item').filter({ hasText: 'base' }).locator('.library-item-remove').click();
    await expect(page.locator('.library-item').filter({ hasText: 'base' })).toHaveCount(0);

    expect(
      fs.readdirSync(videoCacheDir).filter((name) => name.endsWith('.sentences.json')).sort(),
    ).toEqual(['base.sentences.json', 'small.sentences.json']);

    // Auto-match still finds caches after reopen (no explicit model).
    await page.keyboard.press('Escape');
    await page.click('[aria-label="打开视频"]');
    await page.waitForFunction(() => {
      const v = document.querySelector('#video');
      return v && v.readyState >= 2 && Number.isFinite(v.duration) && v.duration > 0;
    }, null, { timeout: 20_000 });
    await expect(page.locator('.sentence-item')).toHaveCount(3); // prefers small
    await expect(page.locator('#transcript-model-select')).toHaveValue('small');
    await page.locator('#transcript-model-select').selectOption('base');
    await expect(page.locator('.sentence-item')).toHaveCount(2);
  } finally {
    await session.close();
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('persists transcript-cache and playlist across quit/relaunch', async () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-e2e-persist-'));
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-e2e-ud-'));
  const videoCopy = path.join(workDir, 'clip.mp4');
  fs.copyFileSync(sampleVideo, videoCopy);

  let session = await launchApp({
    videoPath: videoCopy,
    modelsDir,
    userData,
    retainUserData: true,
  });
  try {
    const { page } = session;

    const paths = await page.evaluate(async () => window.electronAPI.getPaths());
    expect(paths.userData).toBe(userData);
    expect(String(paths.transcriptCache)).toContain('transcript-cache');
    expect(path.normalize(paths.transcriptCache)).toBe(
      path.normalize(path.join(userData, 'transcript-cache')),
    );

    await page.click('#btn-show-transcribe');
    await page.click('#drop-zone');
    await expect(page.locator('#btn-start-transcribe')).toBeEnabled({ timeout: 10_000 });
    await page.click('#btn-start-transcribe');
    await expect(page.locator('.task-item.status-done')).toBeVisible({ timeout: 15_000 });

    const cacheRoot = path.join(userData, 'transcript-cache');
    const cachedFiles = fs.readdirSync(cacheRoot, { recursive: true })
      .filter((name) => String(name).endsWith('.sentences.json'));
    expect(cachedFiles.length).toBeGreaterThanOrEqual(1);

    const playlistFile = path.join(userData, 'app-state', 'playlist.json');
    expect(fs.existsSync(playlistFile)).toBe(true);
    const playlist = JSON.parse(fs.readFileSync(playlistFile, 'utf-8'));
    expect(Array.isArray(playlist)).toBe(true);
    expect(playlist.length).toBeGreaterThanOrEqual(1);

    // Quit without wiping userData — simulates "安装后关闭".
    await session.close({ deleteUserData: false });
    session = null;

    expect(fs.existsSync(path.join(cacheRoot, cachedFiles[0]))).toBe(true);
    expect(fs.existsSync(playlistFile)).toBe(true);

    session = await launchApp({
      videoPath: videoCopy,
      modelsDir,
      userData,
      retainUserData: true,
    });

    // Disk cache still used (reuse, no second write).
    await session.page.click('#btn-show-transcribe');
    await session.page.click('#drop-zone');
    await expect(session.page.locator('#btn-start-transcribe')).toBeEnabled({ timeout: 10_000 });
    await session.page.click('#btn-start-transcribe');
    await expect(
      session.page.locator('.task-item.status-done .task-item-status').first(),
    ).toHaveText('已复用', { timeout: 15_000 });

    // Playlist must survive quit/relaunch via userData/app-state (not only localStorage).
    const playlistAfter = JSON.parse(
      fs.readFileSync(path.join(userData, 'app-state', 'playlist.json'), 'utf-8'),
    );
    expect(playlistAfter.some((row) => String(row.name).includes('clip.mp4'))).toBe(true);
    expect(playlistAfter.some((row) => row.model === 'small' && row.hasMeta)).toBe(true);

    const fromApi = await session.page.evaluate(() => window.electronAPI.appState.get('playlist'));
    expect(Array.isArray(fromApi)).toBe(true);
    expect(fromApi.some((row) => String(row.name).includes('clip.mp4'))).toBe(true);
  } finally {
    if (session) await session.close({ deleteUserData: true });
    else fs.rmSync(userData, { recursive: true, force: true });
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('jumps to next/previous sentence', async () => {
  if (!fs.existsSync(sampleMeta)) {
    throw new Error(`Missing ${sampleMeta}; run pnpm prepare:e2e`);
  }

  const session = await launchApp();
  const { page } = session;
  const pauseAt = async (t) => {
    await page.evaluate((time) => {
      const v = document.querySelector('#video');
      if (!v) return;
      v.pause();
      v.currentTime = time;
    }, t);
  };

  try {
    await openFixtureVideo(page);
    // Autoplay after load can race the first pause; settle twice.
    await pauseAt(0);
    await page.waitForTimeout(120);
    await pauseAt(0);

    await expect(page.locator('.sentence-item')).toHaveCount(3);
    await expect(page.locator('#meta-badge')).toHaveClass(/loaded/);
    await expect(page.locator('#meta-badge')).toHaveText('3 句');

    // Before first segment → next jumps to sentence 0.
    await page.click('[data-tip="下一句 (→)"]');
    await expect(page.locator('.sentence-item.active')).toHaveAttribute('data-seg-idx', '0', {
      timeout: 10_000,
    });
    await expect
      .poll(async () => (await videoState(page))?.currentTime ?? -1)
      .toBeGreaterThanOrEqual(1.0);
    await expect
      .poll(async () => (await videoState(page))?.currentTime ?? -1)
      .toBeLessThan(1.6);
    await pauseAt(1.05);

    await page.click('[data-tip="下一句 (→)"]');
    await expect(page.locator('.sentence-item.active')).toHaveAttribute('data-seg-idx', '1', {
      timeout: 10_000,
    });
    await expect
      .poll(async () => (await videoState(page))?.currentTime ?? -1)
      .toBeGreaterThanOrEqual(4.0);
    await expect
      .poll(async () => (await videoState(page))?.currentTime ?? -1)
      .toBeLessThan(4.6);
    await pauseAt(4.05);

    await expect(page.locator('#seg-counter')).toHaveText('2 / 3');

    // Click third sentence in the list; wait until seek lands inside that sentence
    // (timeupdate uses findSegmentAt — if seek stops short of start, active flips back).
    await page.click('[data-seg-idx="2"]');
    await expect
      .poll(async () => (await videoState(page))?.currentTime ?? -1, { timeout: 10_000 })
      .toBeGreaterThanOrEqual(8.0);
    await expect(page.locator('.sentence-item.active')).toHaveAttribute('data-seg-idx', '2');

    // Hold at sentence start so playback can't drift past PREV_THRESHOLD.
    await pauseAt(8.05);
    await expect
      .poll(async () => (await videoState(page))?.currentTime ?? -1, { timeout: 5_000 })
      .toBeGreaterThanOrEqual(8.0);
    await expect
      .poll(async () => (await videoState(page))?.currentTime ?? -1, { timeout: 5_000 })
      .toBeLessThan(8.6);

    // At sentence start (+SEEK_EXTRA), prev goes to the previous sentence.
    await page.click('[data-tip="上一句 (←)"]');
    await expect(page.locator('.sentence-item.active')).toHaveAttribute('data-seg-idx', '1', {
      timeout: 10_000,
    });
    await expect
      .poll(async () => (await videoState(page))?.currentTime ?? -1)
      .toBeGreaterThanOrEqual(4.0);
    await expect
      .poll(async () => (await videoState(page))?.currentTime ?? -1)
      .toBeLessThan(4.6);
  } finally {
    await session.close();
  }
});
