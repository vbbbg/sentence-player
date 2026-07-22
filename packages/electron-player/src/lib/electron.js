/** @returns {typeof window.electronAPI} */
export function getElectronAPI() {
  if (!window.electronAPI) {
    throw new Error('electronAPI is not available');
  }
  return window.electronAPI;
}
