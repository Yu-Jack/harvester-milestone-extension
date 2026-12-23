// Shared settings schema, defaults, legacy upgrades, and team parsing (platform-agnostic).

import { ISSUE_TTL } from './config.js';

/** Every key the app stores, with its default. */
export const DEFAULTS = {
  token: '',              // optional GitHub token (GraphQL; read:org for team requests)
  orgs: ['harvester'],    // orgs to list, see ORGS in config.js
  orgTab: '',             // org shown when several are enabled
  targets: {},            // milestone being worked on, per org: { harvester: "v1.10.0", longhorn: "v1.14.0" }
  reviewer: undefined,    // last typed reviewer (undefined = never set -> use defaultReviewer)
  defaultReviewer: '',
  recentReviewers: [],
  teams: {},              // team for team requests, per org: { harvester: "harvester/dev" }
  withTeam: false,
  hideBots: true,
  autoFetch: true,        // refresh the last result in the background (token only)
  update: null,           // newest release seen: { latest: "0.3.0", checkedAt }
  last: null,             // last fetch: { prs, reviewer, orgs, teams, at, rate, auto? }
  msCache: {},            // open milestones per org: { harvester: { at, titles } }
  popupScale: 1,          // text size in the popup / desktop app (1 = 100%)
  pageScale: 1,           // text size of the badges on GitHub pages (extension only)
};

/** Older single-org (Harvester only) values -> current shape. */
export const LEGACY = { targets: 'target', teams: 'team' };

export function upgradeSetting(key, value, got = {}) {
  if (key === 'targets' && value == null && got.target) return { harvester: got.target };
  if (key === 'teams' && value == null && got.team) return { [got.team.split('/')[0].toLowerCase()]: got.team };
  if (key === 'msCache' && value && !value.harvester && !value.longhorn) return {};
  if (key === 'last' && value && !value.orgs) return { ...value, orgs: ['harvester'], teams: value.team ? [value.team] : [] };
  return value;
}

/** Normalize a `last` value read straight from storage events. */
export const upgradeLast = last => upgradeSetting('last', last, {});

/** Filter raw issue cache object to non-expired entries as a Map. */
export function deserializeIssueCache(raw = {}) {
  const now = Date.now();
  return new Map(Object.entries(raw).filter(([, v]) => v && now - v.at < ISSUE_TTL));
}

/** Serialize an issue cache Map to a plain object. */
export const serializeIssueCache = map => Object.fromEntries(map);

/** Accepts "slug", "org/slug", "@org/slug" or a team URL; must be a team of `org`. '' = none, null = invalid. */
export function parseTeam(value, org) {
  let team = String(value ?? '').trim().replace(/^@/, '').replace(/^https:\/\/github\.com\/orgs\/([^/]+)\/teams\/([^/]+).*/, '$1/$2');
  if (team && !team.includes('/')) team = `${org}/${team}`;
  if (!team) return '';
  return /^[\w.-]+\/[\w.-]+$/.test(team) && team.split('/')[0].toLowerCase() === org ? team : null;
}
