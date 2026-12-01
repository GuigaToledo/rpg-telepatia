// Poucas funções que a página pode pedir ao programa de Windows.
const { contextBridge, ipcRenderer } = require('electron');

let onAudio = null;
let onEnd = null;
let onProgress = null;
ipcRenderer.on('app-update-progress', (_e, percent) => onProgress && onProgress(percent));
ipcRenderer.on('app-audio', (_e, chunk) => onAudio && onAudio(chunk));
ipcRenderer.on('app-audio-end', (_e, reason) => onEnd && onEnd(reason));

contextBridge.exposeInMainWorld('desktopApp', {
  listApps: () => ipcRenderer.invoke('audio-list'),
  startApp: (mode, pid) => ipcRenderer.invoke('audio-start', mode, pid),
  stopApp: () => ipcRenderer.invoke('audio-stop'),
  log: (lines) => ipcRenderer.invoke('log-write', lines),
  readLog: () => ipcRenderer.invoke('log-read'),
  clearLog: () => ipcRenderer.invoke('log-clear'),
  openLogs: () => ipcRenderer.invoke('log-open'),
  getGraphics: () => ipcRenderer.invoke('graphics-get'),
  setGraphics: (gpu) => ipcRenderer.invoke('graphics-set', gpu),
  update: (url, sha256, progress) => {
    onProgress = progress || null;
    return ipcRenderer.invoke('app-update', url, sha256);
  },
  onAudio: (fn) => { onAudio = fn; },
  onEnd: (fn) => { onEnd = fn; },
});
