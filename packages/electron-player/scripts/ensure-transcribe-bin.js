#!/usr/bin/env node
/**
 * Ensure a native transcribe binary exists for the packaging target.
 * - If a correct binary is already present, reuse it (allows copying a Windows
 *   PE onto a Mac and then running electron-builder --win).
 * - Else, if the host OS matches the target, run build:bin.
 * - Else, fail with a clear cross-compile message (do not silently ship the wrong OS binary).
 *
 * Usage: node ensure-transcribe-bin.js <mac|win|linux>
 */
const { spawnSync } = require('child_process');
const path = require('path');

const target = String(process.argv[2] || '').toLowerCase();
if (!['mac', 'win', 'linux'].includes(target)) {
  console.error('Usage: node ensure-transcribe-bin.js <mac|win|linux>');
  process.exit(2);
}

const assertJs = path.join(__dirname, 'assert-transcribe-bin.js');
const whisperDir = path.join(__dirname, '..', '..', 'whisper-transcriber');

function assertOk() {
  const r = spawnSync(process.execPath, [assertJs, target], { stdio: 'inherit' });
  return r.status === 0;
}

if (assertOk()) {
  process.exit(0);
}

const hostMatches =
  (target === 'mac' && process.platform === 'darwin')
  || (target === 'win' && process.platform === 'win32')
  || (target === 'linux' && process.platform === 'linux');

if (!hostMatches) {
  console.error('');
  console.error(`Cannot build a ${target} transcribe binary on ${process.platform}.`);
  console.error('PyInstaller cannot cross-compile.');
  if (target === 'win') {
    console.error('On a Windows machine:');
    console.error('  pnpm --dir packages/whisper-transcriber run build:bin:win');
    console.error('Then re-run pnpm build:win (or copy dist/transcribe/ here and assert:bin:win).');
  }
  process.exit(1);
}

console.log(`[ensure-transcribe-bin] Building ${target} binary via build:bin…`);
const build = spawnSync(
  process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
  ['run', 'build:bin'],
  { cwd: whisperDir, stdio: 'inherit', shell: process.platform === 'win32' },
);
if (build.status !== 0) {
  process.exit(build.status || 1);
}

if (!assertOk()) {
  process.exit(1);
}
