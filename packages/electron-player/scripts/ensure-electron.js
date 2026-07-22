/**
 * Ensure Electron's binary exists and is not quarantined by macOS Gatekeeper.
 * Gatekeeper may trash unsigned Electron.app downloaded via npm (ENOENT afterward).
 *
 * IMPORTANT: Do NOT run `xattr -cr` unconditionally. Clearing attrs on every
 * test/dev start makes the *next* Electron launch flaky on recent macOS
 * (preload/contextBridge often fails to expose APIs on that first run).
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const electronDir = path.dirname(require.resolve('electron/package.json'));
const pathFile = path.join(electronDir, 'path.txt');
const installJs = path.join(electronDir, 'install.js');
const distDir = path.join(electronDir, 'dist');

function binaryPath() {
  if (!fs.existsSync(pathFile)) return null;
  return path.join(distDir, fs.readFileSync(pathFile, 'utf8').trim());
}

function hasQuarantine(target) {
  if (process.platform !== 'darwin' || !fs.existsSync(target)) return false;
  const result = spawnSync('xattr', ['-p', 'com.apple.quarantine', target], {
    encoding: 'utf8',
  });
  return (result.status ?? 1) === 0;
}

function clearQuarantineIfNeeded() {
  if (process.platform !== 'darwin' || !fs.existsSync(distDir)) return;

  const bin = binaryPath();
  const targets = [distDir, bin, path.join(distDir, 'Electron.app')].filter(Boolean);
  const needsClear = targets.some((t) => hasQuarantine(t));
  if (!needsClear) return;

  console.log('[ensure-electron] Clearing com.apple.quarantine from Electron…');
  spawnSync('xattr', ['-dr', 'com.apple.quarantine', distDir], { stdio: 'ignore' });
}

let bin = binaryPath();
if (!bin || !fs.existsSync(bin)) {
  console.log('[ensure-electron] Electron binary missing — running install.js…');
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const result = spawnSync(process.execPath, [installJs], {
    cwd: electronDir,
    stdio: 'inherit',
    env,
  });
  if ((result.status ?? 1) !== 0) process.exit(result.status ?? 1);
  bin = binaryPath();
}

clearQuarantineIfNeeded();

if (!bin || !fs.existsSync(bin)) {
  console.error('[ensure-electron] Electron binary still missing after install.');
  process.exit(1);
}
