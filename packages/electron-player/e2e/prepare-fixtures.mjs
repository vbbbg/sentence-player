#!/usr/bin/env node
/**
 * Ensure e2e fixtures exist: sample.mp4, sidecar sentences JSON, fake Whisper model dir.
 * Downloads a short public sample when sample.mp4 is missing.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import https from 'node:https';
import http from 'node:http';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(__dirname, 'fixtures');
const samplePath = path.join(fixturesDir, 'sample.mp4');
const metaPath = path.join(fixturesDir, 'sample.mp4.sentences.json');
const modelsDir = path.join(fixturesDir, 'models', 'small');
const modelMarker = path.join(modelsDir, 'config.json');

const SAMPLE_URL =
  'https://github.com/intel-iot-devkit/sample-videos/raw/master/car-detection.mp4';

const SEGMENTS = [
  { id: 0, start: 1.0, end: 2.5, text: 'First sentence for e2e.' },
  { id: 1, start: 4.0, end: 5.5, text: 'Second sentence for e2e.' },
  { id: 2, start: 8.0, end: 9.5, text: 'Third sentence for e2e.' },
];

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    const get = url.startsWith('https') ? https.get : http.get;
    const req = get(url, { headers: { 'User-Agent': 'sentence-player-e2e' } }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        file.close();
        fs.unlinkSync(dest);
        download(res.headers.location, dest).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        file.close();
        fs.unlinkSync(dest);
        reject(new Error(`Download failed: ${res.statusCode} ${url}`));
        return;
      }
      res.pipe(file);
      file.on('finish', () => file.close(resolve));
    });
    req.on('error', (err) => {
      try {
        file.close();
        fs.unlinkSync(dest);
      } catch {
        // ignore
      }
      reject(err);
    });
  });
}

fs.mkdirSync(fixturesDir, { recursive: true });
fs.mkdirSync(modelsDir, { recursive: true });

if (!fs.existsSync(samplePath) || fs.statSync(samplePath).size < 10_000) {
  console.log('[e2e] Downloading sample.mp4…');
  await download(SAMPLE_URL, samplePath);
  console.log('[e2e] Saved', samplePath, `(${fs.statSync(samplePath).size} bytes)`);
} else {
  console.log('[e2e] Using existing', samplePath);
}

fs.writeFileSync(
  metaPath,
  JSON.stringify(
    {
      version: '1.0',
      source: 'sample.mp4',
      duration: 30,
      language: 'en',
      language_probability: 1,
      model: 'small',
      segments: SEGMENTS,
    },
    null,
    2,
  ),
);
fs.writeFileSync(modelMarker, JSON.stringify({ model_type: 'whisper' }, null, 2));

console.log('[e2e] Fixtures ready');
console.log('  video:', samplePath);
console.log('  meta: ', metaPath);
console.log('  models:', path.join(fixturesDir, 'models'));
