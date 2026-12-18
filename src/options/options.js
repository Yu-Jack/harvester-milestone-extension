// Options page: default reviewer, team, token, text sizes.

import { getSettings, saveSettings } from '../shared/storage.js';

const $ = id => document.getElementById(id);

/** Accepts "org/slug", "@org/slug" or a team URL (https://github.com/orgs/org/teams/slug). */
function parseTeam(value) {
  const team = value.trim().replace(/^@/, '').replace(/^https:\/\/github\.com\/orgs\/([^/]+)\/teams\/([^/]+).*/, '$1/$2');
  return !team || /^[\w.-]+\/[\w.-]+$/.test(team) ? team : null;
}

function flash(text) {
  $('status').textContent = text;
  setTimeout(() => ($('status').textContent = ''), 1500);
}

const { token, defaultReviewer, team, popupScale, pageScale } =
  await getSettings(['token', 'defaultReviewer', 'team', 'popupScale', 'pageScale']);
$('token').value = token;
$('defaultReviewer').value = defaultReviewer;
$('team').value = team;

// Text size sliders (percent in the UI, factor in storage). Saved right away, like the popup's own toggles.
for (const [id, value] of [['popupScale', popupScale], ['pageScale', pageScale]]) {
  const input = $(id);
  const out = input.nextElementSibling;
  const show = () => (out.textContent = `${input.value}%`);
  input.value = Math.round(value * 100);
  show();
  input.oninput = show;
  input.onchange = () => saveSettings({ [id]: input.value / 100 });
  input.parentElement.querySelector('[data-reset]').onclick = () => { input.value = 100; show(); input.onchange(); };
}

$('save').onclick = async () => {
  const reviewer = $('defaultReviewer').value.trim().replace(/^@/, '');
  const teamValue = parseTeam($('team').value);
  if (teamValue === null) return ($('status').textContent = 'Team must look like org/team-slug');
  $('team').value = teamValue;
  await saveSettings({
    team: teamValue,
    token: $('token').value.trim(),
    defaultReviewer: reviewer,
    ...(reviewer && { reviewer }), // also fill the popup's Reviewer box
  });
  flash('Saved');
};
