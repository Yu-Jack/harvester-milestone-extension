// chrome.storage.local wrappers shared by the popup, options page and background worker.

import { ISSUE_TTL } from '../lib/config.js';

/** Every key the extension stores, with its default. */
export const DEFAULTS = {
  token: '',              // optional GitHub token (GraphQL; read:org for team requests)
  orgs: ['harvester'],    // orgs to list, see ORGS in lib/config.js
  orgTab: '',             // org shown in the popup when several are enabled
  targets: {},            // milestone being worked on, per org: { harvester: "v1.10.0", longhorn: "v1.14.0" }
  reviewer: undefined,    // last typed reviewer (undefined = never set → use defaultReviewer)
  defaultReviewer: '',
  recentReviewers: [],
  teams: {},              // team for team requests, per org: { harvester: "harvester/dev" }
  withTeam: false,
  hideBots: true,
  autoFetch: true,        // refresh the popup's last result in the background (token only)
  update: null,           // newest release seen: { latest: "0.3.0", checkedAt } (see background.js)
  last: null,             // last fetch: { prs, reviewer, orgs, teams, at, rate, auto? }
  msCache: {},            // open milestones per org: { harvester: { at, titles } }
  popupScale: 1,          // text size in the popup (1 = 100%)
  pageScale: 1,           // text size of the badges on GitHub pages
};

/** Older single-org (Harvester only) values → current shape. Applied on read; the next save stores the new shape. */
const LEGACY = { targets: 'target', teams: 'team' };
function upgrade(key, value, got) {
  if (key === 'targets' && value == null && got.target) return { harvester: got.target };
  if (key === 'teams' && value == null && got.team) return { [got.team.split('/')[0].toLowerCase()]: got.team };
  if (key === 'msCache' && value && !value.harvester && !value.longhorn) return {}; // was { at, titles }
  if (key === 'last' && value && !value.orgs) return { ...value, orgs: ['harvester'], teams: value.team ? [value.team] : [] };
  return value;
}

export async function getSettings(keys = Object.keys(DEFAULTS)) {
  const got = await chrome.storage.local.get([...keys, ...keys.map(k => LEGACY[k]).filter(Boolean)]);
  return Object.fromEntries(keys.map(k => [k, upgrade(k, got[k], got) ?? DEFAULTS[k]]));
}

/** Normalize a `last` value read straight from storage events. */
export const upgradeLast = last => upgrade('last', last, {});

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
