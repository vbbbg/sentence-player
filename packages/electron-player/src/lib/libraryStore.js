import { basename, fmtElapsed, fmtWhen } from './format';

const KEYS = {
  playlist: 'sp.playlist',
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

export function getPlaylist() {
  return readStore(KEYS.playlist);
}

export function getHistory() {
  return readStore(KEYS.history);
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

export function addHistory({ videoPath, outputPath, language, segments, model, elapsed }) {
  if (!videoPath) return { playlist: getPlaylist(), history: getHistory() };
  const history = getHistory().filter((x) => x.videoPath !== videoPath);
  history.unshift({
    id: uid(),
    videoPath,
    name: basename(videoPath),
    outputPath: outputPath || `${videoPath}.sentences.json`,
    language: language || '',
    segments: segments ?? null,
    model: model || '',
    elapsed: elapsed ?? null,
    finishedAt: Date.now(),
  });
  writeStore(KEYS.history, history.slice(0, 100));

  const pl = getPlaylist();
  const existing = pl.find((x) => x.videoPath === videoPath);
  let playlist;
  if (existing) {
    existing.hasMeta = true;
    writeStore(KEYS.playlist, pl);
    playlist = pl;
  } else {
    playlist = upsertPlaylistItem({ videoPath, hasMeta: true, metaPath: outputPath });
  }
  return { playlist, history: history.slice(0, 100) };
}

export function removeHistoryItem(id) {
  const next = getHistory().filter((x) => x.id !== id);
  writeStore(KEYS.history, next);
  return next;
}

export function formatHistoryMeta(item) {
  const bits = [];
  if (item.language) bits.push(item.language);
  if (item.segments != null) bits.push(`${item.segments} 句`);
  if (item.elapsed != null) bits.push(fmtElapsed(item.elapsed));
  if (item.finishedAt) bits.push(fmtWhen(item.finishedAt));
  return bits.join(' · ');
}
