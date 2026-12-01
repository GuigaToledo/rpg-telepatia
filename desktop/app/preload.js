// Poucas funções que a página pode pedir ao programa de Windows.
const { contextBridge, ipcRenderer } = require('electron');

let onAudio = null;
let onEnd = null;
let onProgress = null;
let onScreenSound = null;
let onScreenSoundEnd = null;
ipcRenderer.on('screen-audio', (_e, chunk) => onScreenSound && onScreenSound(chunk));
ipcRenderer.on('screen-audio-end', (_e, reason) => onScreenSoundEnd && onScreenSoundEnd(reason));
ipcRenderer.on('app-update-progress', (_e, percent) => onProgress && onProgress(percent));
ipcRenderer.on('app-audio', (_e, chunk) => onAudio && onAudio(chunk));
ipcRenderer.on('app-audio-end', (_e, reason) => onEnd && onEnd(reason));

contextBridge.exposeInMainWorld('desktopApp', {
  listApps: () => ipcRenderer.invoke('audio-list'),
  startApp: (mode, pid) => ipcRenderer.invoke('audio-start', mode, pid),
  stopApp: () => ipcRenderer.invoke('audio-stop'),
  fullWindow: (on) => ipcRenderer.invoke('window-full', !!on),
  screenSound:() => ipcRenderer.invoke('screen-sound'),
  startScreenSound: (mode, pid) => ipcRenderer.invoke('audio-start', mode, pid, 'screen'),
  stopScreenSound: () => ipcRenderer.invoke('audio-stop', 'screen'),
  onScreenSound: (fn) => { onScreenSound = fn; },
  onScreenSoundEnd: (fn) => { onScreenSoundEnd = fn; },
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
