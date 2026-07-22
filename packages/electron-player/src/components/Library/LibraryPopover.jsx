import { useEffect, useRef } from 'react';
import { formatHistoryMeta } from '../../lib/libraryStore';

export default function LibraryPopover({
  open,
  tab,
  setTab,
  playlist,
  history,
  currentVideoPath,
  onClose,
  onPlay,
  onRemovePlaylist,
  onRemoveHistory,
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
        <div className="library-header">
          <div className="library-tabs" role="tablist">
            <button
              className={`library-tab${tab === 'playlist' ? ' active' : ''}`}
              role="tab"
              aria-selected={tab === 'playlist'}
              onClick={() => setTab('playlist')}
            >
              播放列表
            </button>
            <button
              className={`library-tab${tab === 'history' ? ' active' : ''}`}
              role="tab"
              aria-selected={tab === 'history'}
              onClick={() => setTab('history')}
            >
              转录记录
            </button>
          </div>
          <button className="drawer-close" title="关闭" onClick={onClose}>✕</button>
        </div>

        <div
          id="library-playlist"
          className={`library-pane${tab === 'playlist' ? ' active' : ''}`}
          role="tabpanel"
        >
          {!playlist.length ? (
            <div className="library-empty">还没有视频。<br />打开视频后会自动加入列表。</div>
          ) : (
            playlist.map((item) => (
              <div
                key={item.id}
                className={`library-item${item.videoPath === currentVideoPath ? ' active' : ''}`}
                onClick={() => onPlay(item.videoPath)}
              >
                <div className="library-item-body">
                  <div className="library-item-title" title={item.videoPath}>{item.name}</div>
                  <div className="library-item-meta">
                    <span className={`library-badge${item.hasMeta ? ' on' : ''}`}>
                      {item.hasMeta ? '有字幕' : '无字幕'}
                    </span>
                  </div>
                </div>
                <button
                  className="library-item-remove"
                  title="移除"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemovePlaylist(item.id);
                  }}
                >
                  ×
                </button>
              </div>
            ))
          )}
        </div>

        <div
          id="library-history"
          className={`library-pane${tab === 'history' ? ' active' : ''}`}
          role="tabpanel"
        >
          {!history.length ? (
            <div className="library-empty">还没有转录记录。<br />完成转录后会出现在这里。</div>
          ) : (
            history.map((item) => (
              <div
                key={item.id}
                className={`library-item${item.videoPath === currentVideoPath ? ' active' : ''}`}
                onClick={() => onPlay(item.videoPath)}
              >
                <div className="library-item-body">
                  <div className="library-item-title" title={item.videoPath}>{item.name}</div>
                  <div className="library-item-meta">{formatHistoryMeta(item)}</div>
                </div>
                <button
                  className="library-item-remove"
                  title="删除"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveHistory(item.id);
                  }}
                >
                  ×
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
