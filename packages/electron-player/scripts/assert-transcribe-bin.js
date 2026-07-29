#!/usr/bin/env node
/**
 * Ensure whisper-transcriber/dist/transcribe contains a native binary for the
 * electron-builder target. PyInstaller cannot cross-compile — packaging a
 * Mach-O binary into a Windows NSIS installer yields "找不到 …" / ENOENT at runtime.
 *
 * Usage: node assert-transcribe-bin.js <mac|win|linux>
 */
const fs = require('fs');
const path = require('path');

const target = String(process.argv[2] || '').toLowerCase();
if (!['mac', 'win', 'linux'].includes(target)) {
  console.error('Usage: node assert-transcribe-bin.js <mac|win|linux>');
  process.exit(2);
}

const distDir = path.join(__dirname, '..', '..', 'whisper-transcriber', 'dist', 'transcribe');
const binName = target === 'win' ? 'transcribe.exe' : 'transcribe';
const binPath = path.join(distDir, binName);

function readMagic(filePath, n) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(n);
    const read = fs.readSync(fd, buf, 0, n, 0);
    return buf.subarray(0, read);
  } finally {
    fs.closeSync(fd);
  }
}

function detectKind(filePath) {
  const magic = readMagic(filePath, 4);
  if (magic.length >= 2 && magic[0] === 0x4d && magic[1] === 0x5a) return 'pe'; // MZ
  if (magic.length >= 4 && magic[0] === 0x7f && magic.toString('ascii', 1, 4) === 'ELF') return 'elf';
  // Mach-O: fat or thin
  if (magic.length >= 4) {
    const be = magic.readUInt32BE(0);
    const le = magic.readUInt32LE(0);
    const macho = new Set([
      0xfeedface, 0xcefaedfe, 0xfeedfacf, 0xcffaedfe, 0xcafebabe, 0xbebafeca,
    ]);
    if (macho.has(be) || macho.has(le)) return 'macho';
  }
  return 'unknown';
}

const expected = { mac: 'macho', win: 'pe', linux: 'elf' }[target];

if (!fs.existsSync(distDir)) {
  console.error(`ERROR: transcribe dist missing: ${distDir}`);
  console.error('Run: pnpm --dir packages/whisper-transcriber run build:bin');
  console.error(`On the same OS you are packaging for (${target}). PyInstaller cannot cross-compile.`);
  process.exit(1);
}

if (!fs.existsSync(binPath)) {
  const listing = fs.existsSync(distDir)
    ? fs.readdirSync(distDir).join(', ')
    : '(missing)';
  console.error(`ERROR: expected ${binName} for --${target} build, not found at:`);
  console.error(`  ${binPath}`);
  console.error(`  dist contents: ${listing}`);
  if (target === 'win' && fs.existsSync(path.join(distDir, 'transcribe'))) {
    console.error('');
    console.error('Found Unix-named "transcribe" instead of "transcribe.exe".');
    console.error('You likely ran build:bin on macOS/Linux. Rebuild on Windows:');
    console.error('  pnpm --dir packages/whisper-transcriber run build:bin');
    console.error('  # or: powershell -File packages/whisper-transcriber/build-bin.ps1');
  }
  process.exit(1);
}

const kind = detectKind(binPath);
if (kind !== expected) {
  console.error(`ERROR: ${binPath}`);
  console.error(`  is ${kind}, but --${target} packaging requires ${expected}.`);
  console.error('PyInstaller cannot cross-compile. Build the binary on the target OS, then re-run the packager.');
  if (target === 'win') {
    console.error('Windows:');
    console.error('  cd packages/whisper-transcriber');
    console.error('  powershell -File .\\build-bin.ps1');
    console.error('  cd ..\\electron-player');
    console.error('  pnpm build:win');
  }
  process.exit(1);
}

// onedir: _internal (PyInstaller 6+) or sibling DLLs must ship next to the exe
const internalDir = path.join(distDir, '_internal');
if (!fs.existsSync(internalDir)) {
  const siblings = fs.readdirSync(distDir).filter((n) => n !== binName);
  if (!siblings.length) {
    console.error(`ERROR: ${distDir} looks like a bare exe without onedir deps (_internal/).`);
    console.error('Re-run build:bin so COLLECT output (DLLs / _internal) is present.');
    process.exit(1);
  }
}

console.log(`[assert-transcribe-bin] OK ${target}: ${binPath} (${kind})`);
