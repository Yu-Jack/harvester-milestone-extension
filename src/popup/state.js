// Popup state: settings loaded from storage plus derived helpers.

import { isBot } from '../lib/index.js';
import { getSettings } from '../shared/storage.js';

export const $ = id => document.getElementById(id);

/** Mutable popup state (persisted fields are saved by the code that changes them). */
export const state = {
  ...(await getSettings()),
  openMilestones: [],   // open milestone titles from GitHub
  milestoneTitles: [],  // options shown in the milestone picker
  busy: false,
};
state.reviewer ??= state.defaultReviewer; // first open: start from the saved default
state.openMilestones = state.msCache?.titles || [];
document.documentElement.style.setProperty('--fs', state.popupScale);

/** Reviewer as typed in the box ("@name" → "name"). */
export const typedReviewer = () => $('reviewer').value.trim().replace(/^@/, '');

/** Team to include in the next fetch ('' when off, unset, or without a token). */
export const activeTeam = () => (state.token && state.withTeam && state.team) ? state.team : '';

/** PRs from the last fetch, minus bots when "Hide bot PRs" is ticked. */
export const visiblePRs = () => (state.last?.prs || []).filter(p => !$('hideBots').checked || !isBot(p));
