const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  init: () => ipcRenderer.invoke('init'),
  saveEvents: (l) => ipcRenderer.invoke('saveEvents', l),
  setCfg: (p) => ipcRenderer.invoke('setCfg', p),
  testAlarm: () => ipcRenderer.invoke('testAlarm'),
  closeAlert: () => ipcRenderer.invoke('closeAlert'),
  resizeTo: (w) => ipcRenderer.send('resizeTo', w),
  checkUpdate: () => ipcRenderer.invoke('checkUpdate'),
  wallLive: (v) => ipcRenderer.send('wallLive', v),
  center: () => ipcRenderer.invoke('center'),
  dragStart: (k, a) => ipcRenderer.send('dragStart', k, a),
  dragEnd: () => ipcRenderer.send('dragEnd'),
  onWallVal: (f) => ipcRenderer.on('wallVal', (_e, v) => f(v)),
  hide: () => ipcRenderer.invoke('hide'),
  onTone: (f) => ipcRenderer.on('tone', (_e, t) => f(t)),
  onCfg: (f) => ipcRenderer.on('cfg', (_e, c) => f(c)),
});
