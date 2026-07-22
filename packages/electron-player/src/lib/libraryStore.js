import { basename } from './format';

const KEYS = {
  playlist: 'sp.playlist',
  /** legacy key — cleared once, no longer written */
  history: 'sp.history',
};

function readStore(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const data = JSON.parse(raw);
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function writeStore(key, list) {
  localStorage.setItem(key, JSON.stringify(list));
}

function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

try {
  localStorage.removeItem(KEYS.history);
} catch {
  // ignore
}

export function getPlaylist() {
  return readStore(KEYS.playlist);
}

export function upsertPlaylistItem({ videoPath, hasMeta, metaPath }) {
  if (!videoPath) return getPlaylist();
  const list = getPlaylist().filter((x) => x.videoPath !== videoPath);
  list.unshift({
    id: uid(),
    videoPath,
    name: basename(videoPath),
    metaPath: metaPath || `${videoPath}.sentences.json`,
    hasMeta: !!hasMeta,
    addedAt: Date.now(),
  });
  const next = list.slice(0, 100);
  writeStore(KEYS.playlist, next);
  return next;
}

export function markHasMeta(videoPath) {
  if (!videoPath) return getPlaylist();
  const list = getPlaylist();
  let changed = false;
  for (const item of list) {
    if (item.videoPath === videoPath && !item.hasMeta) {
      item.hasMeta = true;
      changed = true;
    }
  }
  if (changed) writeStore(KEYS.playlist, list);
  return list;
}

export function removePlaylistItem(id) {
  const next = getPlaylist().filter((x) => x.id !== id);
  writeStore(KEYS.playlist, next);
  return next;
}

/** Upsert / mark playlist after a successful transcription. */
export function markTranscribed({ videoPath, outputPath }) {
  if (!videoPath) return getPlaylist();
  const pl = getPlaylist();
  const existing = pl.find((x) => x.videoPath === videoPath);
  if (existing) {
    existing.hasMeta = true;
    if (outputPath) existing.metaPath = outputPath;
    writeStore(KEYS.playlist, pl);
    return pl;
  }
  return upsertPlaylistItem({ videoPath, hasMeta: true, metaPath: outputPath });
}
