import { getSettings, loadIssueCache, saveIssueCache, saveSettings } from './storage.js';

export function createExtensionAdapter() {
  return {
    kind: 'extension',
    getSettings,
    saveSettings,
    loadIssueCache,
    saveIssueCache,
    onSettingsChanged(listener) {
      const handler = (ch, area) => {
        if (area !== 'local') return;
        const normalized = {};
        for (const [key, diff] of Object.entries(ch)) {
          normalized[key] = diff.newValue;
        }
        listener(normalized);
      };
      chrome.storage.onChanged.addListener(handler);
      return () => chrome.storage.onChanged.removeListener(handler);
    },
    openExternal(url) {
      chrome.tabs.create({ url });
    },
    openOptions() {
      chrome.runtime.openOptionsPage();
    },
    openInTab() {
      chrome.tabs.create({ url: chrome.runtime.getURL('popup.html#tab') });
    },
    getVersion() {
      return chrome.runtime.getManifest().version;
    },
    reloadApp() {
      chrome.runtime.reload();
    },
    capabilities: {
      openInTab: true,
      inlineOptions: false,
      pageScale: true,
      updateBar: true,
      fitPopupHeight: true,
    },
  };
}
