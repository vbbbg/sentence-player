const { contextBridge, ipcRenderer } = require('electron');

/** Sync durable store under userData/app-state (survives quit; not tied to file:// origin). */
function appStateGet(key) {
  const res = ipcRenderer.sendSync('appState:get', key);
  if (res && res.ok) return res.value;
  return null;
}

function appStateSet(key, value) {
  const res = ipcRenderer.sendSync('appState:set', key, value);
  return !!(res && res.ok);
}

contextBridge.exposeInMainWorld('electronAPI', {
  // ── Player Tab ────────────────────────────────────────────────────────────

  /** Open a video file picker; returns { videoPath, metadata, metaPath, fileUrl } or null */
  openVideo: () => ipcRenderer.invoke('dialog:openVideo'),

  /**
   * Load a video by absolute path without a dialog.
   * @param {string} videoPath
   * @param {{ model?: string, metaPath?: string }} [opts] prefer a specific transcript cache
   * @returns {Promise<{ videoPath, metadata, metaPath, model, fileUrl } | null>}
   */
  loadVideoByPath: (videoPath, opts) => ipcRenderer.invoke('file:loadVideo', videoPath, opts || {}),

  /** Alias for loadVideoByPath */
  loadVideo: (videoPath, opts) => ipcRenderer.invoke('file:loadVideo', videoPath, opts || {}),

  /** Get app version string */
  getVersion: () => ipcRenderer.invoke('app:version'),

  /** Resolved persistence paths (for diagnostics). */
  getPaths: () => ipcRenderer.invoke('app:paths'),

  /**
   * Durable key/value JSON under userData/app-state.
   * Sync API so existing playlist/job helpers stay simple.
   */
  appState: {
    get: appStateGet,
    set: appStateSet,
  },

  /**
   * Convert an absolute local path to a media:// URL for <video src>.
   * Format: media://local/?p=<encoded absolute path>
   */
  toMediaUrl: (absolutePath) => {
    const href = new URL('media://local/');
    href.searchParams.set('p', String(absolutePath || ''));
    return href.href;
  },

  // ── Transcript cache (userData/transcript-cache) ───────────────────────────

  transcript: {
    /** Delete a cached transcript file (only under app transcript-cache). Not used by playlist remove. */
    delete: (metaPath) => ipcRenderer.invoke('transcript:delete', metaPath),

    /**
     * List cached transcripts for a video (newest mtime first).
     * @returns {Promise<{ model: string, metaPath: string, mtime: number }[]>}
     */
    list: (videoPath) => ipcRenderer.invoke('transcript:list', videoPath),

    /** Resolve which transcript to use for a video (cache by model, else legacy sidecar). */
    resolve: (videoPath, opts) => ipcRenderer.invoke('transcript:resolve', videoPath, opts || {}),
  },

  // ── Process Tab (Transcription) ───────────────────────────────────────────

  transcribe: {
    /** Open a file picker for the video to transcribe; returns path string or null */
    openFile: () => ipcRenderer.invoke('dialog:openVideoForProcess'),

    /**
     * Pick an extra models folder; results are merged with built-in Small.
     * @returns {{ dir: string|null, userDir?: string|null, models: {id,label,path,root?,builtin?}[], error: string|null } | null}
     */
    openModelsDir: () => ipcRenderer.invoke('dialog:openModelsDir'),

    /** Re-scan / merge catalog for a saved user folder (or null = built-in only) */
    scanModelsDir: (dirPath) => ipcRenderer.invoke('transcribe:scanModelsDir', dirPath),

    /** Same as scanModelsDir; preferred name for initial load */
    listModels: (dirPath) => ipcRenderer.invoke('transcribe:listModels', dirPath),

    /**
     * Start transcription. Returns { ok: true, reused?, outputPath?, total_segments?, ... }
     * or { ok: false, error }. Real-time progress arrives via onProgress callbacks.
     * When reused is true the job should complete immediately (done event is also emitted).
     */
    start: (opts) => ipcRenderer.invoke('transcribe:start', opts),

    /** Cancel the currently running transcription */
    cancel: () => ipcRenderer.invoke('transcribe:cancel'),

    /** Register a callback for progress events from the transcriber process */
    onProgress: (cb) => ipcRenderer.on('transcribe:progress', (_, data) => cb(data)),

    /** Remove all progress listeners (call after done/error/cancel) */
    offProgress: () => ipcRenderer.removeAllListeners('transcribe:progress'),
  },
});
