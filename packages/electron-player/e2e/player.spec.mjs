import { test, expect } from '@playwright/test';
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

test('transcribes a video (mocked Whisper) and writes sentences sidecar', async () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-e2e-tx-'));
  const videoCopy = path.join(workDir, 'clip.mp4');
  fs.copyFileSync(sampleVideo, videoCopy);
  const outMeta = `${videoCopy}.sentences.json`;
  if (fs.existsSync(outMeta)) fs.unlinkSync(outMeta);

  const session = await launchApp({ videoPath: videoCopy, modelsDir });
  const { page } = session;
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
    expect(fs.existsSync(outMeta)).toBe(true);

    const meta = JSON.parse(fs.readFileSync(outMeta, 'utf-8'));
    expect(meta.segments?.length).toBeGreaterThanOrEqual(3);

    await page.click('.task-item.status-done .task-link:text("播放")');
    await page.waitForFunction(() => {
      const v = document.querySelector('#video');
      return v && v.readyState >= 2 && Number.isFinite(v.duration) && v.duration > 0;
    }, null, { timeout: 20_000 });

    await expect(page.locator('.sentence-item')).toHaveCount(meta.segments.length);
    await expect(page.locator('#meta-badge')).toHaveText(`${meta.segments.length} 句`);
  } finally {
    await session.close();
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('jumps to next/previous sentence', async () => {
  if (!fs.existsSync(sampleMeta)) {
    throw new Error(`Missing ${sampleMeta}; run pnpm prepare:e2e`);
  }

  const session = await launchApp();
  const { page } = session;
  try {
    await openFixtureVideo(page);
    await page.evaluate(() => {
      const v = document.querySelector('#video');
      if (v) {
        v.pause();
        v.currentTime = 0;
      }
    });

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

    await expect(page.locator('#seg-counter')).toHaveText('2 / 3');

    // Click third sentence in the list; wait until seek lands inside that sentence
    // (timeupdate uses findSegmentAt — if seek stops short of start, active flips back).
    await page.click('[data-seg-idx="2"]');
    await expect
      .poll(async () => (await videoState(page))?.currentTime ?? -1, { timeout: 10_000 })
      .toBeGreaterThanOrEqual(8.0);
    await expect(page.locator('.sentence-item.active')).toHaveAttribute('data-seg-idx', '2');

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
