import { basename } from './format';

const KEYS = {
  playlist: 'sp.playlist',
  /** legacy key — cleared once, no longer written */
  history: 'sp.history',
};

const APP_STATE_PLAYLIST = 'playlist';

function hasAppState() {
  return typeof window !== 'undefined'
    && window.electronAPI
    && window.electronAPI.appState
    && typeof window.electronAPI.appState.get === 'function';
}

function readLocal(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeLocal(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota / private mode
  }
}

function readStore(key) {
  if (key === KEYS.playlist && hasAppState()) {
    const fromDisk = window.electronAPI.appState.get(APP_STATE_PLAYLIST);
    if (Array.isArray(fromDisk)) return fromDisk;
    // One-time migrate from older localStorage-backed playlists.
    const legacy = readLocal(KEYS.playlist);
    if (Array.isArray(legacy) && legacy.length) {
      window.electronAPI.appState.set(APP_STATE_PLAYLIST, legacy);
      try {
        localStorage.removeItem(KEYS.playlist);
      } catch {
        // ignore
      }
      return legacy;
    }
    return [];
  }

  const data = readLocal(key);
  return Array.isArray(data) ? data : [];
}

function writeStore(key, list) {
  if (key === KEYS.playlist && hasAppState()) {
    window.electronAPI.appState.set(APP_STATE_PLAYLIST, list);
    // Keep a best-effort localStorage mirror for older builds / debugging.
    writeLocal(key, list);
    return;
  }
  writeLocal(key, list);
}

function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

try {
  localStorage.removeItem(KEYS.history);
} catch {
  // ignore
}

/** Migrate old playlist rows (no model) into the new shape once. */
function normalizePlaylist(list) {
  return list.map((item) => ({
    ...item,
    model: item.model || null,
    hasMeta: !!item.hasMeta,
  }));
}

export function getPlaylist() {
  return normalizePlaylist(readStore(KEYS.playlist));
}

function playlistKey(videoPath, model) {
  return `${videoPath}::${model || ''}`;
}

/**
 * Upsert a playlist row. Same video + different model = separate rows.
 * Opening a video without a transcript uses model=null.
 */
export function upsertPlaylistItem({ videoPath, hasMeta, metaPath, model }) {
  if (!videoPath) return getPlaylist();
  const modelKey = model || null;
  const list = getPlaylist().filter(
    (x) => playlistKey(x.videoPath, x.model) !== playlistKey(videoPath, modelKey),
  );
  list.unshift({
    id: uid(),
    videoPath,
    name: basename(videoPath),
    model: modelKey,
    metaPath: metaPath || null,
    hasMeta: !!hasMeta,
    addedAt: Date.now(),
  });
  const next = list.slice(0, 100);
  writeStore(KEYS.playlist, next);
  return next;
}

export function removePlaylistItem(id) {
  const next = getPlaylist().filter((x) => x.id !== id);
  writeStore(KEYS.playlist, next);
  return next;
}

export function findPlaylistItem(id) {
  return getPlaylist().find((x) => x.id === id) || null;
}

/** After transcription: one playlist entry per video+model. */
export function markTranscribed({ videoPath, outputPath, model }) {
  if (!videoPath) return getPlaylist();
  return upsertPlaylistItem({
    videoPath,
    hasMeta: true,
    metaPath: outputPath || null,
    model: model || null,
  });
}

export function formatModelLabel(model) {
  if (!model) return '无字幕';
  return String(model);
}
