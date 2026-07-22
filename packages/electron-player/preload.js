const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // ── Player Tab ────────────────────────────────────────────────────────────

  /** Open a video file picker; returns { videoPath, metadata, metaPath, fileUrl } or null */
  openVideo: () => ipcRenderer.invoke('dialog:openVideo'),

  /** Load a video by absolute path without a dialog; returns { videoPath, metadata, fileUrl } or null */
  loadVideoByPath: (videoPath) => ipcRenderer.invoke('file:loadVideo', videoPath),

  /** Get app version string */
  getVersion: () => ipcRenderer.invoke('app:version'),

  /**
   * Convert an absolute local path to a media:// URL for <video src>.
   * Format: media://local/?p=<encoded absolute path>
   */
  toMediaUrl: (absolutePath) => {
    const href = new URL('media://local/');
    href.searchParams.set('p', String(absolutePath || ''));
    return href.href;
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
     * Start transcription. Returns { ok: true } or { ok: false, error }.
     * Real-time progress arrives via onProgress callbacks.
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
