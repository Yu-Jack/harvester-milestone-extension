// chrome.storage.local wrappers shared by the popup, options page and background worker.

import { DEFAULTS, LEGACY, deserializeIssueCache, serializeIssueCache, upgradeSetting } from '@harvester-milestone/core';

export async function getSettings(keys = Object.keys(DEFAULTS)) {
  const got = await chrome.storage.local.get([...keys, ...keys.map(k => LEGACY[k]).filter(Boolean)]);
  return Object.fromEntries(keys.map(k => [k, upgradeSetting(k, got[k], got) ?? DEFAULTS[k]]));
}

export const saveSettings = values => chrome.storage.local.set(values);

export async function loadIssueCache() {
  const { issueCache = {} } = await chrome.storage.local.get('issueCache');
  return deserializeIssueCache(issueCache);
}

export async function saveIssueCache(map) {
  await chrome.storage.local.set({ issueCache: serializeIssueCache(map) });
}
