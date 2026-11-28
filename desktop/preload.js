// What a desktop game can ask of the window it runs in. The runtime's pause menu uses these.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fmvDesktop', {
  quit:             () => ipcRenderer.send('quit'),
  toggleFullscreen: () => ipcRenderer.send('fullscreen'),
});
