const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('picker', {
  onSources: (fn) => ipcRenderer.on('screen-sources', (_e, list) => fn(list)),
  choose: (id, sound) => ipcRenderer.send('screen-picked', id, sound),
});