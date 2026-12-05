const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('afterglow', {
  init: () => ipcRenderer.invoke('init'),
  on: (channel, fn) => {
    if (!['nowplaying', 'lyrics', 'settings', 'level', 'beat'].includes(channel)) return;
    ipcRenderer.on(channel, (_e, payload) => fn(payload));
  },
  media: (cmd) => ipcRenderer.send('media', cmd),
  set: (patch) => ipcRenderer.send('set', patch),
  level: (l) => ipcRenderer.send('level', l),
  beat: () => ipcRenderer.send('beat'),
  glowState: (s) => ipcRenderer.send('glow-state', s),
  window: (action) => ipcRenderer.send('window', action),
  screensaverWake: () => ipcRenderer.send('screensaver-wake'),
  saveLyrics: (text) => ipcRenderer.invoke('save-lyrics', text),
  saveRecording: (bytes, ext, title) => ipcRenderer.invoke('save-recording', bytes, ext, title)
});
