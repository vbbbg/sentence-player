/**
 * sentence-player — renderer/player.js
 *
 * Core sentence-navigation logic.
 * No external dependencies required (Plyr loaded from node_modules via CDN fallback path).
 *
 * Navigation rules:
 *   NEXT  → jump to next segment's start
 *   PREV  → if currentTime > segment.start + PREV_THRESHOLD  → jump to segment.start
 *            if currentTime ≤ segment.start + PREV_THRESHOLD → jump to previous segment.start
 */

'use strict';

// ─── Constants ───────────────────────────────────────────────────────────────
const PREV_THRESHOLD = 1.5;   // seconds: treat "already at start" if within this
const SEEK_EXTRA     = 0.05;  // small offset to land clearly inside next segment

// ─── State ────────────────────────────────────────────────────────────────────
let segments     = [];         // [{id, start, end, text}, ...]
let currentSegIdx = -1;        // index of the segment containing currentTime
let subtitleVisible = true;
let isMuted      = false;
let isDragging   = false;      // user dragging progress bar

// ─── DOM refs ─────────────────────────────────────────────────────────────────
const video         = document.getElementById('video');
const emptyState    = document.getElementById('empty-state');
const subtitleEl    = document.getElementById('subtitle-overlay');
const progressFill  = document.getElementById('progress-fill');
const progressThumb = document.getElementById('progress-thumb');
const segTicksEl    = document.getElementById('segment-ticks');
const timeDisplay   = document.getElementById('time-display');
const segCounter    = document.getElementById('seg-counter');
const metaBadge     = document.getElementById('meta-badge');

const btnPlay      = document.getElementById('btn-play');
const btnPrevSeg   = document.getElementById('btn-prev-seg');
const btnNextSeg   = document.getElementById('btn-next-seg');
const btnBack5     = document.getElementById('btn-back5');
const btnFwd5      = document.getElementById('btn-fwd5');
const btnMute      = document.getElementById('btn-mute');
const btnSubtitle  = document.getElementById('btn-subtitle');
const btnFullscreen= document.getElementById('btn-fullscreen');
const btnOpenFile  = document.getElementById('btn-open-file');
const btnOpenMeta  = document.getElementById('btn-open-meta');
const volumeSlider = document.getElementById('volume-slider');
const progressWrap = document.getElementById('progress-bar-wrap');

// ─── Utility: format time ─────────────────────────────────────────────────────
function fmtTime(s) {
  if (!isFinite(s)) return '0:00';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  if (h > 0) return `${h}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
  return `${m}:${String(sec).padStart(2,'0')}`;
}

// ─── Segment lookup ───────────────────────────────────────────────────────────
/**
 * Binary search: find the segment index whose [start, end) contains `time`.
 * Returns -1 if no segment covers `time` (e.g. silence gap).
 * Falls back to the last segment whose start ≤ time.
 */
function findSegmentAt(time) {
  if (!segments.length) return -1;
  let lo = 0, hi = segments.length - 1, best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const seg = segments[mid];
    if (seg.start <= time) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  // Validate: if time is past the end of the best segment AND there's a gap,
  // still return `best` so the user has a reference for PREV navigation.
  return best;
}

// ─── Navigate to segment ──────────────────────────────────────────────────────
function jumpToSegment(idx, flash = true) {
  if (!segments.length) return;
  idx = Math.max(0, Math.min(segments.length - 1, idx));
  const seg = segments[idx];
  video.currentTime = seg.start + SEEK_EXTRA;
  currentSegIdx = idx;
  updateSubtitle(seg);
  updateSegCounter();
  if (flash) {
    progressThumb.classList.remove('jump');
    // Force reflow to restart animation
    void progressThumb.offsetWidth;
    progressThumb.classList.add('jump');
    progressThumb.addEventListener('animationend', () => {
      progressThumb.classList.remove('jump');
    }, { once: true });
  }
}

// ─── Previous / Next ──────────────────────────────────────────────────────────
function prevSentence() {
  if (!segments.length) { video.currentTime = Math.max(0, video.currentTime - 5); return; }
  const idx = findSegmentAt(video.currentTime);
  if (idx < 0) return;
  const seg = segments[idx];
  if (video.currentTime > seg.start + PREV_THRESHOLD) {
    // Still within this segment → go to its start
    jumpToSegment(idx);
  } else {
    // Already at/near the segment start → go to previous segment
    jumpToSegment(idx - 1);
  }
}

function nextSentence() {
  if (!segments.length) { video.currentTime = Math.min(video.duration || 0, video.currentTime + 5); return; }
  const idx = findSegmentAt(video.currentTime);
  if (idx < 0) return;
  jumpToSegment(idx + 1);
}

// ─── Metadata loading ─────────────────────────────────────────────────────────
function loadMetadata(meta) {
  if (!meta || !Array.isArray(meta.segments) || meta.segments.length === 0) {
    segments = [];
    metaBadge.textContent = 'No metadata';
    metaBadge.classList.remove('loaded');
    segTicksEl.innerHTML = '';
    segCounter.textContent = '— / —';
    return;
  }

  segments = meta.segments;
  metaBadge.textContent = `${segments.length} sentences`;
  metaBadge.classList.add('loaded');
  renderSegmentTicks();
  updateSegCounter();
  console.log(`[player] Loaded ${segments.length} segments, lang=${meta.language}`);
}

// ─── Render tick marks on the progress bar ───────────────────────────────────
function renderSegmentTicks() {
  segTicksEl.innerHTML = '';
  const duration = video.duration;
  if (!duration || !segments.length) return;

  const frag = document.createDocumentFragment();
  segments.forEach(seg => {
    const pct = (seg.start / duration) * 100;
    const tick = document.createElement('div');
    tick.className = 'seg-tick';
    tick.style.left = `${pct}%`;
    tick.title = fmtTime(seg.start) + ': ' + seg.text.slice(0, 60);
    frag.appendChild(tick);
  });
  segTicksEl.appendChild(frag);
}

// ─── Subtitle overlay ─────────────────────────────────────────────────────────
function updateSubtitle(seg) {
  if (!seg) {
    subtitleEl.textContent = '';
    subtitleEl.classList.add('hidden');
    return;
  }
  subtitleEl.textContent = seg.text;
  subtitleEl.classList.remove('hidden', 'no-meta');
  if (!subtitleVisible) subtitleEl.classList.add('hidden');
}

function setSubtitleVisibility(show) {
  subtitleVisible = show;
  if (show) {
    subtitleEl.classList.remove('hidden');
    btnSubtitle.classList.add('active');
  } else {
    subtitleEl.classList.add('hidden');
    btnSubtitle.classList.remove('active');
  }
}

// ─── Progress bar ─────────────────────────────────────────────────────────────
function updateProgress() {
  const duration = video.duration || 0;
  const current  = video.currentTime || 0;
  const pct = duration ? (current / duration) * 100 : 0;
  progressFill.style.width  = `${pct}%`;
  progressThumb.style.left  = `${pct}%`;
  timeDisplay.textContent   = `${fmtTime(current)} / ${fmtTime(duration)}`;
}

function updateSegCounter() {
  if (!segments.length) { segCounter.textContent = '— / —'; return; }
  const idx = findSegmentAt(video.currentTime);
  segCounter.textContent = idx >= 0 ? `${idx + 1} / ${segments.length}` : `— / ${segments.length}`;
}

// ─── Progress bar — seek on click / drag ─────────────────────────────────────
function seekFromEvent(e) {
  const rect = progressWrap.getBoundingClientRect();
  const pct  = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
  video.currentTime = pct * (video.duration || 0);
}

progressWrap.addEventListener('mousedown', e => {
  isDragging = true;
  seekFromEvent(e);
});
document.addEventListener('mousemove', e => {
  if (isDragging) seekFromEvent(e);
});
document.addEventListener('mouseup', () => { isDragging = false; });

// ─── Video event listeners ────────────────────────────────────────────────────
video.addEventListener('timeupdate', () => {
  if (isDragging) return;
  updateProgress();

  if (!segments.length) return;
  const idx = findSegmentAt(video.currentTime);
  if (idx !== currentSegIdx) {
    currentSegIdx = idx;
    updateSubtitle(idx >= 0 ? segments[idx] : null);
    updateSegCounter();
  }
});

video.addEventListener('loadedmetadata', () => {
  updateProgress();
  renderSegmentTicks();           // re-render ticks now that duration is known
  emptyState.classList.add('hidden');
});

video.addEventListener('play',  () => { btnPlay.textContent = '⏸'; });
video.addEventListener('pause', () => { btnPlay.textContent = '▶'; });

video.addEventListener('ended', () => {
  btnPlay.textContent = '▶';
  subtitleEl.textContent = '';
  subtitleEl.classList.add('hidden');
});

// ─── Button actions ───────────────────────────────────────────────────────────
btnPlay.addEventListener('click', () => {
  if (video.paused) video.play(); else video.pause();
});

btnPrevSeg.addEventListener('click', prevSentence);
btnNextSeg.addEventListener('click', nextSentence);

btnBack5.addEventListener('click', () => {
  video.currentTime = Math.max(0, video.currentTime - 5);
});
btnFwd5.addEventListener('click', () => {
  video.currentTime = Math.min(video.duration || 0, video.currentTime + 5);
});

btnMute.addEventListener('click', () => {
  isMuted = !isMuted;
  video.muted = isMuted;
  btnMute.textContent = isMuted ? '🔇' : '🔊';
  btnMute.classList.toggle('active', isMuted);
});

volumeSlider.addEventListener('input', () => {
  video.volume = volumeSlider.value;
  if (video.volume === 0) {
    btnMute.textContent = '🔇';
  } else {
    isMuted = false;
    video.muted = false;
    btnMute.textContent = '🔊';
    btnMute.classList.remove('active');
  }
});

btnSubtitle.addEventListener('click', () => {
  setSubtitleVisibility(!subtitleVisible);
});
// Default: subtitle ON
setSubtitleVisibility(true);

btnFullscreen.addEventListener('click', () => {
  if (!document.fullscreenElement) {
    document.getElementById('video-container').requestFullscreen();
    btnFullscreen.textContent = '⛶';
  } else {
    document.exitFullscreen();
    btnFullscreen.textContent = '⛶';
  }
});

// ─── Open video via IPC ───────────────────────────────────────────────────────
async function openVideo() {
  const result = await window.electronAPI.openVideo();
  if (!result) return;

  const { videoPath, metadata } = result;
  video.src = window.electronAPI.toMediaUrl(videoPath);
  video.load();

  // Auto-load metadata if found alongside video
  if (metadata) {
    loadMetadata(metadata);
    console.log(`[player] Auto-loaded metadata: ${result.metaPath}`);
  } else {
    loadMetadata(null);
    // Hint in subtitle area
    subtitleEl.textContent = '未找到字幕文件 — 请在“处理”标签页转录视频，或手动加载';
    subtitleEl.classList.remove('hidden');
    subtitleEl.classList.add('no-meta');
  }
}

// ─── Open metadata manually ───────────────────────────────────────────────────
async function openMeta() {
  const meta = await window.electronAPI.openMeta();
  if (!meta) return;
  loadMetadata(meta);
}

btnOpenFile.addEventListener('click', openVideo);
btnOpenMeta.addEventListener('click', openMeta);

// ─── Keyboard shortcuts ───────────────────────────────────────────────────────
document.addEventListener('keydown', e => {
  // Ignore if user is typing in an input
  if (e.target.tagName === 'INPUT') return;

  switch (e.code) {
    case 'Space':
      e.preventDefault();
      if (video.paused) video.play(); else video.pause();
      break;
    case 'ArrowLeft':
    case 'KeyJ':
      e.preventDefault();
      prevSentence();
      break;
    case 'ArrowRight':
    case 'KeyL':
      e.preventDefault();
      nextSentence();
      break;
    case 'ArrowUp':
      e.preventDefault();
      video.volume = Math.min(1, video.volume + 0.05);
      volumeSlider.value = video.volume;
      break;
    case 'ArrowDown':
      e.preventDefault();
      video.volume = Math.max(0, video.volume - 0.05);
      volumeSlider.value = video.volume;
      break;
    case 'KeyM':
      btnMute.click();
      break;
    case 'KeyS':
      btnSubtitle.click();
      break;
    case 'KeyF':
      btnFullscreen.click();
      break;
    case 'KeyO':
      openVideo();
      break;
  }
});

// ─── Load video by path (called by Process tab's "Go Play" button) ────────────
window.loadVideoFromPath = async function(videoPath) {
  const result = await window.electronAPI.loadVideoByPath(videoPath);
  if (!result) return;

  video.src = window.electronAPI.toMediaUrl(result.videoPath);
  video.load();

  if (result.metadata) {
    loadMetadata(result.metadata);
    console.log('[player] Auto-loaded metadata via Go Play');
  } else {
    loadMetadata(null);
    subtitleEl.textContent = '字幕文件生成中，请稍等片刻后重新加载…';
    subtitleEl.classList.remove('hidden');
    subtitleEl.classList.add('no-meta');
  }
};

