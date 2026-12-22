// Options page: orgs, default reviewer, teams, token, background refresh, text sizes.

import { AUTO_FETCH_MINUTES, ORGS, ORG_IDS } from '../lib/config.js';
import { getSettings, saveSettings } from '../shared/storage.js';

const $ = id => document.getElementById(id);

/** Accepts "slug", "org/slug", "@org/slug" or a team URL; must be a team of `org`. '' = none, null = invalid. */
function parseTeam(value, org) {
  let team = value.trim().replace(/^@/, '').replace(/^https:\/\/github\.com\/orgs\/([^/]+)\/teams\/([^/]+).*/, '$1/$2');
  if (team && !team.includes('/')) team = `${org}/${team}`;
  if (!team) return '';
  return /^[\w.-]+\/[\w.-]+$/.test(team) && team.split('/')[0].toLowerCase() === org ? team : null;
}

function flash(text) {
  $('status').textContent = text;
  setTimeout(() => ($('status').textContent = ''), 1500);
}

const { token, defaultReviewer, orgs, teams, popupScale, pageScale, autoFetch } =
  await getSettings(['token', 'defaultReviewer', 'orgs', 'teams', 'popupScale', 'pageScale', 'autoFetch']);
$('token').value = token;
$('defaultReviewer').value = defaultReviewer;
$('orgs').innerHTML = ORG_IDS.map(o =>
  `<label><input type="checkbox" value="${o}" ${orgs.includes(o) ? 'checked' : ''}> ${ORGS[o].label}</label>`).join('');
$('teams').innerHTML = ORG_IDS.map(o =>
  `<div class="team-row"><span>${ORGS[o].label}</span><input data-org="${o}" placeholder="${o}/dev" spellcheck="false" autocomplete="off"></div>`).join('');
for (const input of document.querySelectorAll('#teams input')) input.value = teams[input.dataset.org] || '';

$('autoFetchText').textContent = `Refresh the last result every ${AUTO_FETCH_MINUTES} minutes`;
$('autoFetch').checked = autoFetch;
$('autoFetch').onchange = () => saveSettings({ autoFetch: $('autoFetch').checked });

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
  const pickedOrgs = [...document.querySelectorAll('#orgs input:checked')].map(i => i.value);
  if (!pickedOrgs.length) return ($('status').textContent = 'Pick at least one org');
  const newTeams = {};
  for (const input of document.querySelectorAll('#teams input')) {
    const org = input.dataset.org;
    const t = parseTeam(input.value, org);
    if (t === null) return ($('status').textContent = `${ORGS[org].label} team must look like ${org}/team-slug`);
    input.value = t;
    if (t) newTeams[org] = t;
  }
  await saveSettings({
    orgs: pickedOrgs,
    teams: newTeams,
    token: $('token').value.trim(),
    defaultReviewer: reviewer,
    ...(reviewer && { reviewer }), // also fill the popup's Reviewer box
  });
  flash('Saved');
};
