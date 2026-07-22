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
    isMuted,
    volume,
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
    seekBy,
    toggleMute,
    changeVolume,
    toggleFullscreen,
    segLabel,
    metaLabel,
    metaLoaded,
  } = player;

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
          <div className="ctrl-divider" />
          <div id="volume-row">
            <button className={`ctrl-btn sm${isMuted ? ' active' : ''}`} data-tip="静音 (M)" onClick={toggleMute}>
              {isMuted || volume === 0 ? '🔇' : '🔊'}
            </button>
            <input
              type="range"
              id="volume-slider"
              min="0"
              max="1"
              step="0.02"
              value={volume}
              onChange={(e) => changeVolume(e.target.value)}
            />
          </div>
        </div>

        <div id="center-controls">
          <button className="ctrl-btn md" data-tip="上一句 (←)" onClick={prevSentence}>⏮</button>
          <button className="ctrl-btn sm" data-tip="后退 5s" onClick={() => seekBy(-5)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z" />
              <text x="12" y="16" textAnchor="middle" fontSize="6" fontFamily="Inter,sans-serif" fill="currentColor">5</text>
            </svg>
          </button>
          <button className="ctrl-btn lg" data-tip="播放/暂停 (Space)" onClick={togglePlay}>
            {isPlaying ? '⏸' : '▶'}
          </button>
          <button className="ctrl-btn sm" data-tip="前进 5s" onClick={() => seekBy(5)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 5V1l5 5-5 5V7c-3.31 0-6 2.69-6 6s2.69 6 6 6 6-2.69 6-6h2c0 4.42-3.58 8-8 8s-8-3.58-8-8 3.58-8 8-8z" />
              <text x="12" y="16" textAnchor="middle" fontSize="6" fontFamily="Inter,sans-serif" fill="currentColor">5</text>
            </svg>
          </button>
          <button className="ctrl-btn md" data-tip="下一句 (→)" onClick={nextSentence}>⏭</button>
        </div>

        <div id="right-controls">
          <span id="seg-counter">{segLabel}</span>
          <span id="meta-badge" className={metaLoaded ? 'loaded' : ''}>{metaLabel}</span>
          <button className="ctrl-btn sm" data-tip="全屏 (F)" onClick={toggleFullscreen}>⛶</button>
        </div>
      </div>
    </div>
  );
}
