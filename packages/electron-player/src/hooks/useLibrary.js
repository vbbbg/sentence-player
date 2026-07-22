import { useCallback, useEffect, useState } from 'react';
import * as libraryStore from '../lib/libraryStore';

export function useLibrary({ currentVideoPath, loadVideoFromPath, onOpenChange } = {}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('playlist');
  const [playlist, setPlaylist] = useState(() => libraryStore.getPlaylist());
  const [history, setHistory] = useState(() => libraryStore.getHistory());

  const refresh = useCallback(() => {
    setPlaylist(libraryStore.getPlaylist());
    setHistory(libraryStore.getHistory());
  }, []);

  const show = useCallback(() => {
    onOpenChange?.(true);
    setOpen(true);
    refresh();
  }, [onOpenChange, refresh]);

  const hide = useCallback(() => {
    setOpen(false);
    onOpenChange?.(false);
  }, [onOpenChange]);

  const toggle = useCallback(() => {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        onOpenChange?.(true);
        refresh();
      } else {
        onOpenChange?.(false);
      }
      return next;
    });
  }, [onOpenChange, refresh]);

  const playItem = useCallback(async (videoPath) => {
    hide();
    if (loadVideoFromPath) await loadVideoFromPath(videoPath);
  }, [hide, loadVideoFromPath]);

  const removePlaylistItem = useCallback((id) => {
    setPlaylist(libraryStore.removePlaylistItem(id));
  }, []);

  const removeHistoryItem = useCallback((id) => {
    setHistory(libraryStore.removeHistoryItem(id));
  }, []);

  const recordHistory = useCallback((payload) => {
    const { playlist: pl, history: hi } = libraryStore.addHistory(payload);
    setPlaylist(pl);
    setHistory(hi);
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
      if (e.code === 'KeyP') {
        e.preventDefault();
        toggle();
      }
      if (e.code === 'Escape' && open) hide();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [hide, open, toggle]);

  return {
    open,
    tab,
    setTab,
    playlist,
    history,
    currentVideoPath,
    show,
    hide,
    toggle,
    refresh,
    playItem,
    removePlaylistItem,
    removeHistoryItem,
    recordHistory,
  };
}
