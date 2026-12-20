const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('paker', {
  open: (o) => ipcRenderer.invoke('open', o),
  saveAs: (name, data) => ipcRenderer.invoke('saveAs', name, data),
  write: (token, data) => ipcRenderer.invoke('write', token, data),
  dlList: () => ipcRenderer.invoke('dlList'),
  dlAdd: (urls, sha) => ipcRenderer.invoke('dlAdd', urls, sha),
  dlAct: (id, a) => ipcRenderer.invoke('dlAct', id, a),
  dlOpts: (o) => ipcRenderer.invoke('dlOpts', o),
  dlPickDir: () => ipcRenderer.invoke('dlPickDir'),
  dlClear: () => ipcRenderer.invoke('dlClear'),
});
