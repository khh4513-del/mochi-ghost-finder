const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('phasmo', {
  onHotkey: cb => ipcRenderer.on('hotkey', (_e, key) => cb(key)),
  onMode: cb => ipcRenderer.on('mode', (_e, mode) => cb(mode)),
  close: () => ipcRenderer.send('close'),
  hide: () => ipcRenderer.send('hide'),
  compact: () => ipcRenderer.send('compact'),
  fit: h => ipcRenderer.send('fit', h),
  setOpacity: v => ipcRenderer.send('opacity', v),
  togglePin: () => ipcRenderer.invoke('toggle-pin'),
  onUpdate: cb => ipcRenderer.on('update', (_e, info) => cb(info)),
  updateStatus: () => ipcRenderer.invoke('update-status'),
  installUpdate: () => ipcRenderer.send('install-update'),
  openDownload: () => ipcRenderer.send('open-download'),
  platform: process.platform,
  version: () => ipcRenderer.invoke('app-version'),
});
