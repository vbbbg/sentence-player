const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // ── Player Tab ────────────────────────────────────────────────────────────

  /** Open a video file picker; returns { videoPath, metadata, metaPath, fileUrl } or null */
  openVideo: () => ipcRenderer.invoke('dialog:openVideo'),

  /** Open a metadata JSON file picker; returns parsed JSON or null */
  openMeta: () => ipcRenderer.invoke('dialog:openMeta'),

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
     * Pick a models / processing folder and scan for Whisper model subdirs.
     * @returns {{ dir: string, models: {id,label,path}[], error: string|null } | null}
     */
    openModelsDir: () => ipcRenderer.invoke('dialog:openModelsDir'),

    /** Re-scan a previously chosen models folder */
    scanModelsDir: (dirPath) => ipcRenderer.invoke('transcribe:scanModelsDir', dirPath),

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
