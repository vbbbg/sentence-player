import { useCallback, useEffect, useState } from 'react';
import * as libraryStore from '../lib/libraryStore';

export function useLibrary({ currentVideoPath, currentModel, loadVideoFromPath, onOpenChange } = {}) {
  const [open, setOpen] = useState(false);
  const [playlist, setPlaylist] = useState(() => libraryStore.getPlaylist());

  const refresh = useCallback(() => {
    setPlaylist(libraryStore.getPlaylist());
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

  const playItem = useCallback(async (item) => {
    hide();
    if (!item?.videoPath || !loadVideoFromPath) return;
    await loadVideoFromPath(item.videoPath, {
      model: item.model || undefined,
      metaPath: item.metaPath || undefined,
    });
  }, [hide, loadVideoFromPath]);

  /** Remove playlist row only — transcript cache files are kept. */
  const removePlaylistItem = useCallback((id) => {
    setPlaylist(libraryStore.removePlaylistItem(id));
  }, []);

  /** After transcription: one playlist row per video+model. */
  const markTranscribed = useCallback((payload) => {
    setPlaylist(libraryStore.markTranscribed(payload));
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
    playlist,
    currentVideoPath,
    currentModel,
    show,
    hide,
    toggle,
    refresh,
    playItem,
    removePlaylistItem,
    markTranscribed,
  };
}
