const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('printerApi', {
  loadPrinters: () => ipcRenderer.invoke('printers:load'),
  savePrinters: (printers) => ipcRenderer.invoke('printers:save', printers),
  loadDrivers: () => ipcRenderer.invoke('drivers:load'),
  saveDrivers: (drivers) => ipcRenderer.invoke('drivers:save', drivers),
  loadSettings: () => ipcRenderer.invoke('settings:load'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
  pingIp: (ip) => ipcRenderer.invoke('ip:ping', ip),
  createSystemPrinter: (payload) => ipcRenderer.invoke('printer:create', payload),
  updatePrinterPort: (payload) => ipcRenderer.invoke('printer:update-port', payload),
  pickDriverFile: () => ipcRenderer.invoke('driver:pick'),
  openExternal: (url) => ipcRenderer.invoke('open:external', url),
  getPlatform: () => ipcRenderer.invoke('app:platform'),
});
