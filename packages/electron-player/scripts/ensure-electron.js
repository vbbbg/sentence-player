/**
 * Ensure Electron's binary exists and is not quarantined by macOS Gatekeeper.
 * Gatekeeper may trash unsigned Electron.app downloaded via npm (ENOENT afterward).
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

function clearQuarantine() {
  if (process.platform !== 'darwin' || !fs.existsSync(distDir)) return;
  spawnSync('xattr', ['-cr', distDir], { stdio: 'ignore' });
}

let bin = binaryPath();
if (!bin || !fs.existsSync(bin)) {
  console.log('[ensure-electron] Electron binary missing — running install.js…');
  const result = spawnSync(process.execPath, [installJs], {
    cwd: electronDir,
    stdio: 'inherit',
    env: process.env,
  });
  if ((result.status ?? 1) !== 0) process.exit(result.status ?? 1);
  bin = binaryPath();
}

clearQuarantine();

if (!bin || !fs.existsSync(bin)) {
  console.error('[ensure-electron] Electron binary still missing after install.');
  process.exit(1);
}
