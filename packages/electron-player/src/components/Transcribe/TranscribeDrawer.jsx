import { basename } from '../../lib/format';
import { getElectronAPI } from '../../lib/electron';

export default function TranscribeDrawer({ transcribe }) {
  const {
    open,
    hide,
    filePath,
    setFile,
    clearFile,
    modelsDir,
    availableModels,
    modelsError,
    openModelsDir,
    clearModelsDir,
    model,
    setModel,
    isTranscribing,
    progressVisible,
    resultVisible,
    status,
    percent,
    preview,
    previewError,
    elapsed,
    resultMeta,
    resultPath,
    start,
    cancel,
    goPlay,
  } = transcribe;

  const onDropZoneClick = async (e) => {
    if (e.target.closest('.file-clear')) return;
    const path = await getElectronAPI().transcribe.openFile();
    if (path) setFile(path);
  };

  const canStart = Boolean(filePath && modelsDir && model && !isTranscribing);

  return (
    <div
      id="transcribe-drawer"
      className={`drawer-container${open ? ' open' : ''}`}
      onClick={(e) => {
        if (e.target.id === 'transcribe-drawer') hide();
      }}
    >
      <div className="drawer-card">
        <div className="drawer-header">
          <span className="drawer-title">⚙ 转录视频</span>
          <button className="drawer-close" title="收起" onClick={hide}>✕</button>
        </div>

        <div className="process-container">
          <div
            id="drop-zone"
            className={`drop-zone${filePath ? ' has-file' : ''}`}
            onClick={onDropZoneClick}
            onDragOver={(e) => {
              e.preventDefault();
              e.currentTarget.classList.add('drag-over');
            }}
            onDragLeave={(e) => e.currentTarget.classList.remove('drag-over')}
            onDrop={(e) => {
              e.preventDefault();
              e.currentTarget.classList.remove('drag-over');
              const file = e.dataTransfer.files?.[0];
              if (file?.path) setFile(file.path);
            }}
          >
            <div className="drop-icon">🎬</div>
            <div className="drop-text">
              <span className="drop-title">拖入视频文件</span>
              <span className="drop-hint">支持 mp4/mkv/mov 等格式</span>
            </div>
            {filePath && (
              <div id="file-badge" className="file-badge">
                <span id="file-name">{basename(filePath)}</span>
                <span
                  className="file-clear"
                  title="清除"
                  onClick={(e) => {
                    e.stopPropagation();
                    clearFile();
                  }}
                >
                  ✕
                </span>
              </div>
            )}
          </div>

          <div className="settings-column">
            <div className="setting-group">
              <label>视频处理文件夹</label>
              <div className="models-dir-row">
                <button
                  type="button"
                  className="btn-secondary models-dir-btn"
                  onClick={openModelsDir}
                  disabled={isTranscribing}
                >
                  {modelsDir ? '重新选择文件夹' : '加载模型文件夹'}
                </button>
                {modelsDir && (
                  <button
                    type="button"
                    className="btn-text models-dir-clear"
                    title="清除"
                    onClick={clearModelsDir}
                    disabled={isTranscribing}
                  >
                    清除
                  </button>
                )}
              </div>
              {modelsDir ? (
                <div className="models-dir-path" title={modelsDir}>{modelsDir}</div>
              ) : (
                <div className="models-dir-hint">
                  选择含 <code>tiny</code> / <code>small</code> 等模型子目录的文件夹
                </div>
              )}
              {modelsError && <div className="models-dir-error">{modelsError}</div>}
            </div>

            <div className="setting-group">
              <label htmlFor="model-select">Whisper 模型</label>
              <select
                id="model-select"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                disabled={!availableModels.length || isTranscribing}
              >
                {!availableModels.length ? (
                  <option value="">先加载模型文件夹</option>
                ) : (
                  availableModels.map((m) => (
                    <option key={m.id} value={m.id}>{m.label}</option>
                  ))
                )}
              </select>
            </div>

            <div className="action-column">
              {!isTranscribing ? (
                <button
                  id="btn-start-transcribe"
                  className="btn-primary btn-block"
                  disabled={!canStart}
                  onClick={start}
                >
                  开始转录
                </button>
              ) : (
                <button id="btn-cancel-transcribe" className="btn-secondary btn-block" onClick={cancel}>
                  取消
                </button>
              )}
            </div>
          </div>

          {progressVisible && (
            <div id="progress-section" className="progress-card">
              <div className="progress-header">
                <span className="progress-status">{status}</span>
                <span className="elapsed-badge">{elapsed}</span>
              </div>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${percent}%` }} />
              </div>
              <div className="progress-footer">
                <span className="progress-pct">{Math.round(percent)}%</span>
                <span
                  className="segment-preview"
                  style={previewError ? { color: 'var(--error-color)' } : undefined}
                >
                  {preview}
                </span>
              </div>
            </div>
          )}

          {resultVisible && (
            <div id="result-section" className="result-card">
              <div className="result-icon">✅</div>
              <div className="result-body">
                <div className="result-title">转录完成</div>
                <div className="result-meta">{resultMeta}</div>
                <div className="result-path" title={resultPath}>{resultPath}</div>
              </div>
              <button className="btn-accent btn-block" onClick={goPlay}>去播放 →</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
