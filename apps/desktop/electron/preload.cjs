const { contextBridge, ipcRenderer } = require('electron');

const versionArg = process.argv.find(a => a.startsWith('--app-version='));
const appVersion = versionArg ? versionArg.slice('--app-version='.length) : '0.0.0';

contextBridge.exposeInMainWorld('desktopAPI', {
  getSettings: keys => ipcRenderer.invoke('store:getSettings', keys),
  saveSettings: values => ipcRenderer.invoke('store:saveSettings', values),
  loadIssueCache: () => ipcRenderer.invoke('store:loadIssueCache'),
  saveIssueCache: obj => ipcRenderer.invoke('store:saveIssueCache', obj),
  openExternal: url => ipcRenderer.invoke('app:openExternal', url),
  getVersion: () => appVersion,
  onSettingsChanged: listener => {
    const handler = (_event, changes) => listener(changes);
    ipcRenderer.on('store:changed', handler);
    return () => ipcRenderer.removeListener('store:changed', handler);
  },
});
