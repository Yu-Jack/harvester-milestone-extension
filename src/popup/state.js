// Popup state: settings loaded from storage plus derived helpers.

import { ORGS, isBot, orgOf } from '../lib/index.js';
import { getSettings } from '../shared/storage.js';

export const $ = id => document.getElementById(id);

/** Mutable popup state (persisted fields are saved by the code that changes them). */
export const state = {
  ...(await getSettings()),
  openMilestones: {},   // per org: open milestone titles from GitHub
  milestoneTitles: {},  // per org: options shown in that org's milestone picker
  busy: false,
};
state.reviewer ??= state.defaultReviewer; // first open: start from the saved default
state.orgs = state.orgs.filter(o => ORGS[o]);
if (!state.orgs.length) state.orgs = ['harvester'];
for (const org of state.orgs) state.openMilestones[org] = state.msCache[org]?.titles || [];
if (!state.orgs.includes(state.orgTab)) state.orgTab = state.orgs[0];
document.documentElement.style.setProperty('--fs', state.popupScale);

/** "harvester" | "longhorn" (results stored before multi-org support have no pr.org). */
export const prOrg = pr => pr.org || orgOf(pr.repository.nameWithOwner);

/** Reviewer as typed in the box ("@name" → "name"). */
export const typedReviewer = () => $('reviewer').value.trim().replace(/^@/, '');

/** Teams set in Options for the enabled orgs. */
export const configuredTeams = () => state.orgs.map(o => state.teams[o]).filter(Boolean);

/** Teams to include in the next fetch ([] when off, unset, or without a token). */
export const activeTeams = () => (state.token && state.withTeam) ? configuredTeams() : [];

/** PRs from the last fetch, minus bots when "Hide bot PRs" is ticked. */
export const visiblePRs = () => (state.last?.prs || []).filter(p => !$('hideBots').checked || !isBot(p));
