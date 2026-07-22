import { basename } from '../../lib/format';
import { getElectronAPI } from '../../lib/electron';

function jobSubtitle(job) {
  if (job.status === 'running') {
    const bits = [job.model, job.elapsed];
    if (job.preview) bits.push(job.preview);
    return bits.filter(Boolean).join(' · ');
  }
  if (job.status === 'queued') return `${job.model} · 等待中`;
  if (job.status === 'done') {
    return [job.model, job.resultMeta].filter(Boolean).join(' · ');
  }
  if (job.status === 'error' || job.status === 'cancelled') {
    return [job.model, job.preview || job.statusText].filter(Boolean).join(' · ');
  }
  return job.model;
}

function statusText(job) {
  if (job.status === 'running') return `${Math.round(job.percent)}%`;
  if (job.status === 'queued') return '排队';
  if (job.status === 'done') return job.statusText === '已复用' ? '已复用' : '完成';
  if (job.status === 'error') return '失败';
  if (job.status === 'cancelled') {
    return job.statusText === '已中断' ? '已中断' : '已取消';
  }
  return job.status;
}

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
    jobs,
    canStart,
    enqueue,
    cancelJob,
    dismissJob,
    goPlay,
  } = transcribe;

  const onDropZoneClick = async (e) => {
    if (e.target.closest('.file-clear')) return;
    const path = await getElectronAPI().transcribe.openFile();
    if (path) setFile(path);
  };

  return (
    <div
      id="transcribe-drawer"
      className={`drawer-container${open ? ' open' : ''}`}
      onClick={(e) => {
        if (e.target.id === 'transcribe-drawer') hide();
      }}
    >
      <div className="drawer-card">
        <div className="process-container">
          <section className="tx-form">
            <button
              type="button"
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
              {filePath ? (
                <>
                  <span className="drop-title truncate" title={filePath}>{basename(filePath)}</span>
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
                </>
              ) : (
                <>
                  <span className="drop-title">选择或拖入视频</span>
                  <span className="drop-hint">mp4 / mkv / mov</span>
                </>
              )}
            </button>

            <div className="tx-field">
              <div className="tx-field-label">额外模型目录</div>
              <div className="tx-folder-row">
                <button type="button" className="tx-folder-btn truncate" onClick={openModelsDir} title={modelsDir || ''}>
                  {modelsDir ? basename(modelsDir) : '添加其他模型…'}
                </button>
                {modelsDir && (
                  <button type="button" className="tx-icon-btn" title="移除额外目录（内置 Small 保留）" onClick={clearModelsDir}>✕</button>
                )}
              </div>
              {modelsDir && <div className="tx-folder-path" title={modelsDir}>{modelsDir}</div>}
              <div className="tx-folder-hint">无需额外目录即可转录（内置 Small）；也可添加 tiny / medium 等</div>
              {modelsError && <div className="models-dir-error">{modelsError}</div>}
            </div>

            <div className="tx-run-row">
              <select
                id="model-select"
                className="tx-model-select"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                disabled={!availableModels.length}
                aria-label="Whisper 模型"
              >
                {!availableModels.length ? (
                  <option value="">选择模型</option>
                ) : (
                  availableModels.map((m) => (
                    <option key={m.id} value={m.id}>{m.label}</option>
                  ))
                )}
              </select>
              <button
                id="btn-start-transcribe"
                type="button"
                className="btn-primary tx-start-btn"
                disabled={!canStart}
                onClick={enqueue}
              >
                开始
              </button>
            </div>
          </section>

          {jobs.length > 0 && (
            <section className="task-panel">
              <header className="task-panel-head">
                <span>任务</span>
                <span className="task-panel-count">{jobs.length}</span>
              </header>
              <ul className="task-panel-list">
                {jobs.map((job) => (
                  <li key={job.id} className={`task-item status-${job.status}`}>
                    {(job.status === 'running' || job.status === 'queued') && (
                      <div
                        className="task-item-bar"
                        style={{ width: `${job.status === 'queued' ? 0 : Math.max(job.percent, 1)}%` }}
                      />
                    )}

                    <div className="task-item-body">
                      <div className="task-item-line">
                        <span className="task-item-name truncate" title={job.videoPath}>{job.name}</span>
                        <span className={`task-item-status status-${job.status}`}>
                          {statusText(job)}
                        </span>
                      </div>
                      <div
                        className={`task-item-sub truncate${job.status === 'error' ? ' is-error' : ''}`}
                        title={jobSubtitle(job)}
                      >
                        {jobSubtitle(job)}
                      </div>
                    </div>

                    <div className="task-item-aside">
                      {job.status === 'done' && (
                        <button
                          type="button"
                          className="task-link"
                          onClick={() => goPlay(job.videoPath, {
                            model: job.resultModel || job.model,
                            metaPath: job.resultOutputPath || undefined,
                          })}
                        >
                          播放
                        </button>
                      )}
                      {(job.status === 'running' || job.status === 'queued') && (
                        <button type="button" className="task-link muted" onClick={() => cancelJob(job.id)}>
                          取消
                        </button>
                      )}
                      {(job.status === 'done' || job.status === 'error' || job.status === 'cancelled') && (
                        <button type="button" className="task-link muted" onClick={() => dismissJob(job.id)}>
                          清除
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
