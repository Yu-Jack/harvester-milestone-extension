// chrome.storage.local wrappers shared by the popup, options page and background worker.

import { ISSUE_TTL } from '../lib/config.js';

/** Every key the extension stores, with its default. */
export const DEFAULTS = {
  token: '',              // optional GitHub token (GraphQL; read:org for team requests)
  target: '',             // milestone being worked on, e.g. "v1.10.0"
  reviewer: undefined,    // last typed reviewer (undefined = never set → use defaultReviewer)
  defaultReviewer: '',
  recentReviewers: [],
  team: '',               // "org/slug" for team requests
  withTeam: false,
  hideBots: true,
  last: null,             // last fetch: { prs, reviewer, team, at, rate }
  msCache: null,          // open milestones: { at, titles }
  popupScale: 1,          // text size in the popup (1 = 100%)
  pageScale: 1,           // text size of the badges on GitHub pages
};

export async function getSettings(keys = Object.keys(DEFAULTS)) {
  const got = await chrome.storage.local.get(keys);
  return Object.fromEntries(keys.map(k => [k, got[k] ?? DEFAULTS[k]]));
}

export const saveSettings = values => chrome.storage.local.set(values);

// Issue lookups cached between runs, so unauthenticated runs (60 req/hour) don't refetch the same issues.
export async function loadIssueCache() {
  const { issueCache = {} } = await chrome.storage.local.get('issueCache');
  const now = Date.now();
  return new Map(Object.entries(issueCache).filter(([, v]) => now - v.at < ISSUE_TTL));
}

export async function saveIssueCache(map) {
  await chrome.storage.local.set({ issueCache: Object.fromEntries(map) });
}
