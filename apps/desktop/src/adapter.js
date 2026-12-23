import { deserializeIssueCache, serializeIssueCache } from '@harvester-milestone/core';

export function createDesktopAdapter() {
  const api = window.desktopAPI;
  if (!api) throw new Error('window.desktopAPI is not available (preload missing)');

  return {
    kind: 'desktop',
    getSettings: keys => api.getSettings(keys),
    saveSettings: values => api.saveSettings(values),
    async loadIssueCache() {
      const raw = await api.loadIssueCache();
      return deserializeIssueCache(raw);
    },
    saveIssueCache(map) {
      return api.saveIssueCache(serializeIssueCache(map));
    },
    onSettingsChanged: listener => api.onSettingsChanged(listener),
    openExternal: url => api.openExternal(url),
    getVersion: () => api.getVersion(),
    capabilities: {
      openInTab: false,
      inlineOptions: true,
      pageScale: false,
      updateBar: true,
      fitPopupHeight: false,
    },
  };
}
