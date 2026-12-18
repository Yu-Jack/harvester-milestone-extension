// Issue lookups persisted in chrome.storage.local, shared by the popup and the PR-page badge,
// so unauthenticated runs (60 req/hour) don't refetch the same issues.
import { ISSUE_TTL } from './core.js';

export async function loadCache() {
  const { issueCache = {} } = await chrome.storage.local.get('issueCache');
  const now = Date.now();
  return new Map(Object.entries(issueCache).filter(([, v]) => now - v.at < ISSUE_TTL));
}

export async function saveCache(map) {
  await chrome.storage.local.set({ issueCache: Object.fromEntries(map) });
}
