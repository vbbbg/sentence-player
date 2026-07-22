import { formatModelLabel } from '../../lib/libraryStore';

import ProgressBar from './ProgressBar';

export default function ControlsBar({
  player,
  libraryOpen,
  onToggleLibrary,
  onToggleTranscribe,
  isTranscribing,
}) {
  const {
    openVideo,
    isPlaying,
    progressPct,
    currentTime,
    duration,
    segments,
    thumbJump,
    draggingRef,
    seekToRatio,
    prevSentence,
    nextSentence,
    togglePlay,
    toggleFullscreen,
    segLabel,
    metaLabel,
    metaLoaded,
    currentModel,
    availableTranscripts,
    switchTranscript,
  } = player;

  const showTranscriptSwitch = availableTranscripts.length > 0;
  const sortedTranscripts = [...availableTranscripts].sort((a, b) => {
    if (a.model === 'small' && b.model !== 'small') return -1;
    if (b.model === 'small' && a.model !== 'small') return 1;
    return String(a.model).localeCompare(String(b.model));
  });
  const selectValue = sortedTranscripts.some((t) => t.model === currentModel)
    ? currentModel
    : (sortedTranscripts[0]?.model || '');

  return (
    <div id="controls">
      <ProgressBar
        progressPct={progressPct}
        currentTime={currentTime}
        duration={duration}
        segments={segments}
        thumbJump={thumbJump}
        draggingRef={draggingRef}
        seekToRatio={seekToRatio}
      />

      <div id="btn-row">
        <div id="left-controls">
          <button className="ctrl-btn sm accent" data-tip="打开视频 (O)" onClick={openVideo} aria-label="打开视频">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
            </svg>
          </button>
          <button
            className={`ctrl-btn sm${libraryOpen ? ' active' : ''}`}
            data-tip="播放列表 (P)"
            onClick={(e) => {
              e.stopPropagation();
              onToggleLibrary();
            }}
            aria-label="播放列表"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="8" y1="6" x2="21" y2="6" />
              <line x1="8" y1="12" x2="21" y2="12" />
              <line x1="8" y1="18" x2="21" y2="18" />
              <line x1="3" y1="6" x2="3.01" y2="6" />
              <line x1="3" y1="12" x2="3.01" y2="12" />
              <line x1="3" y1="18" x2="3.01" y2="18" />
            </svg>
          </button>
          <button
            className={`ctrl-btn sm${isTranscribing ? ' is-transcribing' : ''}`}
            id="btn-show-transcribe"
            data-tip="转录视频 (T)"
            onClick={onToggleTranscribe}
            aria-label="转录视频"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" y1="19" x2="12" y2="23" />
              <line x1="8" y1="23" x2="16" y2="23" />
            </svg>
          </button>
        </div>

        <div id="center-controls">
          <button className="ctrl-btn md" data-tip="上一句 (←)" onClick={prevSentence}>⏮</button>
          <button className="ctrl-btn lg" data-tip="播放/暂停 (Space)" onClick={togglePlay}>
            {isPlaying ? '⏸' : '▶'}
          </button>
          <button className="ctrl-btn md" data-tip="下一句 (→)" onClick={nextSentence}>⏭</button>
        </div>

        <div id="right-controls">
          <span id="seg-counter">{segLabel}</span>
          {showTranscriptSwitch ? (
            <select
              id="transcript-model-select"
              className="transcript-model-select"
              aria-label="切换字幕"
              title="切换字幕"
              value={selectValue}
              disabled={sortedTranscripts.length < 2}
              onChange={(e) => {
                const model = e.target.value;
                if (!model || model === currentModel) return;
                void switchTranscript({ model });
              }}
            >
              {sortedTranscripts.map((t) => (
                <option key={t.metaPath || t.model} value={t.model}>
                  {formatModelLabel(t.model)}
                </option>
              ))}
            </select>
          ) : null}
          <span id="meta-badge" className={metaLoaded ? 'loaded' : ''}>{metaLabel}</span>
          <button className="ctrl-btn sm" data-tip="全屏 (F)" onClick={toggleFullscreen}>⛶</button>
        </div>
      </div>
    </div>
  );
}
