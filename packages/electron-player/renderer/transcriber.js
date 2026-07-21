'use strict';

/**
 * transcriber.js — Process Tab UI
 *
 * Handles file selection (drag & drop or dialog), model/language settings,
 * real-time transcription progress display, and the "Go Play" shortcut.
 */

// ─── State ────────────────────────────────────────────────────────────────────
let currentFilePath = null;
let isTranscribing  = false;
let elapsedTimer    = null;
let startTime       = null;

// ─── DOM refs ─────────────────────────────────────────────────────────────────
const transcribeDrawer = document.getElementById('transcribe-drawer');
const btnShowTranscribe = document.getElementById('btn-show-transcribe');
const btnCloseDrawer = document.getElementById('btn-close-drawer');

const dropZone        = document.getElementById('drop-zone');
const fileBadge       = document.getElementById('file-badge');
const fileNameEl      = document.getElementById('file-name');
const fileClear       = document.getElementById('file-clear');
const modelSelect     = document.getElementById('model-select');
const langSelect      = document.getElementById('lang-select');
const modelSourceSelect = document.getElementById('model-source-select');
const btnStart        = document.getElementById('btn-start-transcribe');
const btnCancel       = document.getElementById('btn-cancel-transcribe');

const progressSection = document.getElementById('progress-section');
const progressStatus  = document.getElementById('progress-status');
const progressBar     = document.getElementById('transcribe-progress-bar');
const progressPct     = document.getElementById('progress-pct');
const segPreview      = document.getElementById('segment-preview');
const elapsedEl       = document.getElementById('elapsed-time');

const resultSection   = document.getElementById('result-section');
const resultMeta      = document.getElementById('result-meta');
const resultPath      = document.getElementById('result-path');
const btnGoPlay       = document.getElementById('btn-go-play');

// Request desktop notification permission on startup
if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
  Notification.requestPermission();
}

// ─── Drawer toggle helpers ─────────────────────────────────────────────────────
function showDrawer() {
  transcribeDrawer.classList.add('open');
}

function hideDrawer() {
  // Directly close the drawer. Transcription continues in the background!
  transcribeDrawer.classList.remove('open');
}



// ─── File helpers ─────────────────────────────────────────────────────────────
function basename(filePath) {
  return filePath.split('/').pop().split('\\').pop();
}

function setFile(filePath) {
  if (!filePath) return;
  currentFilePath = filePath;
  fileNameEl.textContent = basename(filePath);
  fileBadge.classList.remove('d-none');
  dropZone.classList.add('has-file');
  btnStart.disabled = false;
  // Reset cards
  progressSection.classList.add('d-none');
  resultSection.classList.add('d-none');
  progressBar.style.width = '0%';
  progressPct.textContent = '0%';
  segPreview.style.color = '';
}

function clearFile() {
  currentFilePath = null;
  fileBadge.classList.add('d-none');
  dropZone.classList.remove('has-file');
  btnStart.disabled = true;
  progressSection.classList.add('d-none');
  resultSection.classList.add('d-none');
}

// ─── File selection: click to open dialog ────────────────────────────────────
dropZone.addEventListener('click', async (e) => {
  // Don't open dialog when clicking the clear button
  if (fileClear.contains(e.target)) return;
  const filePath = await window.electronAPI.transcribe.openFile();
  if (filePath) setFile(filePath);
});

fileClear.addEventListener('click', (e) => {
  e.stopPropagation();
  clearFile();
});

// ─── File selection: drag & drop ─────────────────────────────────────────────
dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropZone.classList.add('drag-over');
});
dropZone.addEventListener('dragleave', () => {
  dropZone.classList.remove('drag-over');
});
dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (file) setFile(file.path);
});

// ─── Elapsed timer ────────────────────────────────────────────────────────────
function startElapsedTimer() {
  startTime = Date.now();
  elapsedTimer = setInterval(() => {
    const secs = Math.floor((Date.now() - startTime) / 1000);
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    elapsedEl.textContent = `${m}:${String(s).padStart(2, '0')}`;
  }, 1000);
}

function stopElapsedTimer() {
  clearInterval(elapsedTimer);
  elapsedTimer = null;
}

// ─── Transcription: start ─────────────────────────────────────────────────────
async function startTranscription() {
  if (!currentFilePath || isTranscribing) return;
  isTranscribing = true;
  btnShowTranscribe.classList.add('is-transcribing');

  // Show progress card, hide result card
  progressSection.classList.remove('d-none');
  resultSection.classList.add('d-none');
  btnStart.classList.add('d-none');
  btnCancel.classList.remove('d-none');

  progressStatus.textContent = '加载模型中…';
  progressBar.style.width = '0%';
  progressPct.textContent = '0%';
  segPreview.textContent = '正在初始化…';
  segPreview.style.color = '';
  elapsedEl.textContent = '0:00';

  startElapsedTimer();

  // Subscribe to progress events from main process
  window.electronAPI.transcribe.onProgress(handleProgress);

  const result = await window.electronAPI.transcribe.start({
    videoPath: currentFilePath,
    model:     modelSelect.value,
    language:  langSelect.value || null,
    modelSource: modelSourceSelect ? modelSourceSelect.value : 'mirror',
  });

  if (!result.ok) {
    onTranscribeError(result.error || '无法启动转录进程');
  }
}

// ─── Transcription: progress handler ─────────────────────────────────────────
function handleProgress(msg) {
  switch (msg.type) {
    case 'start':
      progressStatus.textContent = '准备中…';
      segPreview.textContent = '正在启动转录引擎…';
      break;

    case 'status':
      progressStatus.textContent = '加载模型中…';
      if (msg.message) segPreview.textContent = msg.message;
      break;

    case 'segment':
      progressStatus.textContent = '转录中…';
      progressBar.style.width = `${msg.percent}%`;
      progressPct.textContent = `${Math.round(msg.percent)}%`;
      if (msg.segment && msg.segment.text) {
        segPreview.textContent = msg.segment.text;
      }
      break;

    case 'done':
      onTranscribeDone(msg);
      break;

    case 'error':
      onTranscribeError(msg.message);
      break;
  }
}

// ─── Transcription: done ──────────────────────────────────────────────────────
function onTranscribeDone(msg) {
  stopElapsedTimer();
  isTranscribing = false;
  btnShowTranscribe.classList.remove('is-transcribing');
  window.electronAPI.transcribe.offProgress();

  progressBar.style.width = '100%';
  progressPct.textContent = '100%';
  progressStatus.textContent = '完成';
  btnCancel.classList.add('d-none');
  btnStart.classList.remove('d-none');

  // Send native desktop notification if drawer is closed
  if (!transcribeDrawer.classList.contains('open') && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    const n = new Notification('转录完成', {
      body: `视频《${basename(currentFilePath)}》已转录完成。点击播放。`,
    });
    n.onclick = () => {
      showDrawer();
      window.focus && window.focus();
    };
  }

  // Show result card
  resultSection.classList.remove('d-none');

  const segCount = msg.total_segments ?? '?';
  const lang     = msg.language ? ` · ${msg.language}` : '';
  let elapsed    = '';
  if (msg.elapsed != null) {
    const m = Math.floor(msg.elapsed / 60);
    const s = Math.round(msg.elapsed % 60);
    elapsed = ` · 用时 ${m > 0 ? `${m}m ` : ''}${s}s`;
  }
  resultMeta.textContent = `${segCount} 个句子${lang}${elapsed}`;
  resultPath.textContent = msg.output_path ? basename(msg.output_path) : '';
  resultPath.title       = msg.output_path || '';

  // Store for "Go Play" button
  resultSection.dataset.videoPath = currentFilePath;
}

// ─── Transcription: error ─────────────────────────────────────────────────────
function onTranscribeError(errorMsg) {
  stopElapsedTimer();
  isTranscribing = false;
  btnShowTranscribe.classList.remove('is-transcribing');
  window.electronAPI.transcribe.offProgress();

  progressStatus.textContent = '出错了';
  segPreview.textContent = `错误：${errorMsg}`;
  segPreview.style.color = 'var(--error-color)';
  btnCancel.classList.add('d-none');
  btnStart.classList.remove('d-none');
}

// ─── Button: cancel ───────────────────────────────────────────────────────────
btnCancel.addEventListener('click', async () => {
  if (!isTranscribing) return;
  await window.electronAPI.transcribe.cancel();
  stopElapsedTimer();
  isTranscribing = false;
  btnShowTranscribe.classList.remove('is-transcribing');
  window.electronAPI.transcribe.offProgress();
  btnCancel.classList.add('d-none');
  btnStart.classList.remove('d-none');
  progressStatus.textContent = '已取消';
  segPreview.textContent = '转录已取消';
});

// ─── Button: start ────────────────────────────────────────────────────────────
btnStart.addEventListener('click', startTranscription);

// ─── Button: go play ──────────────────────────────────────────────────────────
btnGoPlay.addEventListener('click', async () => {
  const videoPath = resultSection.dataset.videoPath;
  if (!videoPath) return;
  hideDrawer();
  if (window.loadVideoFromPath) {
    await window.loadVideoFromPath(videoPath);
  }
});

// ─── Drawer Event Listeners ──────────────────────────────────────────────────
btnShowTranscribe.addEventListener('click', () => {
  if (transcribeDrawer.classList.contains('open')) {
    hideDrawer();
  } else {
    showDrawer();
  }
});

btnCloseDrawer.addEventListener('click', hideDrawer);

// Auto-close drawer when clicking the video area
document.getElementById('video-container').addEventListener('click', () => {
  if (transcribeDrawer.classList.contains('open')) {
    hideDrawer();
  }
});

// ─── Keyboard Shortcut: T to toggle drawer ────────────────────────────────────
document.addEventListener('keydown', (e) => {
  // Ignore if typing in inputs/selects
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;

  if (e.code === 'KeyT') {
    e.preventDefault();
    if (transcribeDrawer.classList.contains('open')) {
      hideDrawer();
    } else {
      showDrawer();
    }
  }
});

