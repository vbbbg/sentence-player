const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  /** Open a video file picker, returns { videoPath, metadata, metaPath } or null */
  openVideo: () => ipcRenderer.invoke('dialog:openVideo'),

  /** Open a metadata JSON file picker, returns parsed JSON or null */
  openMeta: () => ipcRenderer.invoke('dialog:openMeta'),

  /** Get app version string */
  getVersion: () => ipcRenderer.invoke('app:version'),

  /**
   * Convert an absolute local path to a media:// URL usable in the renderer.
   * Example: /Users/foo/bar.mp4 → media:///Users/foo/bar.mp4
   */
  toMediaUrl: (absolutePath) => `media://${absolutePath}`,
});
