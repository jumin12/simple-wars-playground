const { contextBridge, ipcRenderer, webFrame } = require('electron');

// The game's language in Steam, put on this page's command line by main.js: js/i18n.js starts in it on a first run.
const steamLanguageArg = (process.argv || []).find(arg => typeof arg === 'string' && arg.startsWith('--simple-wars-steam-language='));
const steamLanguage = steamLanguageArg ? steamLanguageArg.slice(steamLanguageArg.indexOf('=') + 1) : '';

contextBridge.exposeInMainWorld('simpleWarsDesktop', {
  steamLanguage,
  // Interface size (Settings > Accessibility, js/ui.js): zooms the whole page like a browser's own zoom, 80% to 200%.
  setZoom(factor) {
    const zoom = Number(factor);
    if (Number.isFinite(zoom)) webFrame.setZoomFactor(Math.min(2, Math.max(0.8, zoom)));
  },
  getZoom() {
    return webFrame.getZoomFactor();
  },
  quit() {
    ipcRenderer.send('simple-wars-quit');
  },
  // The window's close button: the main process asks the game first (its feedback box, js/feedback.js), which then
  // quits with quit() or goes back to the game. Answered once the callback has run; without an answer the window closes.
  onCloseRequest(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.removeAllListeners('simple-wars-close-request');
    ipcRenderer.on('simple-wars-close-request', () => {
      try { callback(); ipcRenderer.send('simple-wars-close-answer'); } catch (_) {}
    });
    ipcRenderer.send('simple-wars-close-handler');
  },
  unlockAchievement(id) {
    ipcRenderer.send('simple-wars-achievement', id);
  },
  store(action, payload) {
    return ipcRenderer.invoke('simple-wars-store', action, payload);
  },
  onStoreUpdate(callback) {
    if (typeof callback !== 'function') return;
    const listener = (_event, result) => callback(result);
    ipcRenderer.on('simple-wars-store-update', listener);
    return () => ipcRenderer.removeListener('simple-wars-store-update', listener);
  }
});

window.addEventListener('DOMContentLoaded', () => {
  document.documentElement.dataset.simpleWarsDesktop = '1';
});
