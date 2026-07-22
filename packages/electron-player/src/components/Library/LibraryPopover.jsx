import { useEffect, useRef } from 'react';
import { formatModelLabel } from '../../lib/libraryStore';

export default function LibraryPopover({
  open,
  playlist,
  currentVideoPath,
  currentModel,
  onClose,
  onPlay,
  onRemovePlaylist,
  toggleButtonSelector = '[data-tip="播放列表 (P)"]',
}) {
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDocClick = (e) => {
      if (rootRef.current?.contains(e.target)) return;
      if (e.target.closest?.(toggleButtonSelector)) return;
      onClose();
    };
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, [open, onClose, toggleButtonSelector]);

  return (
    <div
      id="library-popover"
      className={`library-popover${open ? ' open' : ''}`}
      aria-hidden={open ? 'false' : 'true'}
      ref={rootRef}
    >
      <div className="library-card">
        <div id="library-playlist" className="library-pane active" role="list">
          {!playlist.length ? (
            <div className="library-empty">还没有视频。<br />打开视频后会自动加入列表。</div>
          ) : (
            playlist.map((item) => {
              const isActive =
                item.videoPath === currentVideoPath
                && (item.model || null) === (currentModel || null);
              const badgeLabel = item.hasMeta
                ? (item.model ? formatModelLabel(item.model) : '有字幕')
                : '无字幕';
              return (
                <div
                  key={item.id}
                  className={`library-item${isActive ? ' active' : ''}`}
                  onClick={() => onPlay(item)}
                >
                  <div className="library-item-body">
                    <div className="library-item-title" title={item.videoPath}>{item.name}</div>
                    <div className="library-item-meta">
                      <span className={`library-badge${item.hasMeta ? ' on' : ''}`}>
                        {badgeLabel}
                      </span>
                    </div>
                  </div>
                  <button
                    className="library-item-remove"
                    title="从列表移除"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemovePlaylist(item.id);
                    }}
                  >
                    ×
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
