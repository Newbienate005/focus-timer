const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => ipcRenderer.on(channel, (_e, payload) => cb(payload));

contextBridge.exposeInMainWorld('api', {
  init: () => ipcRenderer.invoke('init'),
  onState: on('state'),
  onData: on('data'),
  onSound: on('sound'),
  onDistractOpen: on('distract-open'),
  timer: (action, arg) => ipcRenderer.send('timer', action, arg),
  setSession: (patch) => ipcRenderer.send('session', patch),
  saveSettings: (patch) => ipcRenderer.invoke('settings', patch),
  project: (op, arg) => ipcRenderer.invoke('project', op, arg),
  logDistraction: (reason) => ipcRenderer.invoke('distraction', reason),
  openDistract: () => ipcRenderer.send('open-distract'),
  closeDistract: () => ipcRenderer.send('close-distract'),
  mini: (action) => ipcRenderer.send('mini', action),
  miniPos: () => ipcRenderer.invoke('mini-pos'),
  miniMove: (x, y) => ipcRenderer.send('mini-move', x, y),
  miniDrop: () => ipcRenderer.send('mini-drop'),
  miniMenu: () => ipcRenderer.send('mini-menu'),
  openDataFolder: () => ipcRenderer.send('open-data-folder'),
});
