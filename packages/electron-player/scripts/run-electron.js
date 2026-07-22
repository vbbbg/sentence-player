/**
 * Launch the real Electron app with ELECTRON_RUN_AS_NODE cleared.
 * Cursor/some shells set ELECTRON_RUN_AS_NODE=1, which makes `electron .`
 * run as plain Node (require('electron') returns a path string) and breaks the app.
 */
const { spawn } = require('child_process');

let electronPath = require('electron');
if (typeof electronPath !== 'string') {
  electronPath = process.execPath;
}

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electronPath, process.argv.slice(2), {
  stdio: 'inherit',
  env,
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
