// Popup entry point: wires the controls, fetches PRs on demand, renders the grouped list.

import { AUTO_FETCH_MINUTES, ORG, listPRs, rate } from '../lib/index.js';
import { loadIssueCache, saveIssueCache, saveSettings } from '../shared/storage.js';
import { refreshMilestoneOptions, setupMilestonePicker, setupReviewerPicker } from './pickers.js';
import { emptyHTML, errorHTML, listHTML, loadingHTML, metaLine, staleHint } from './render.js';
import { $, activeTeam, state, typedReviewer, visiblePRs } from './state.js';

const out = $('out');
const MILESTONES_TTL = 6 * 3600 * 1000;

function listWithMeta() {
  const shown = visiblePRs();
  $('meta').textContent = metaLine(state.last, shown.length);
  return listHTML(shown, { target: state.target, team: state.last.team });
}

function render() {
  if (state.busy) return;
  if (!state.last) {
    $('meta').textContent = '';
    out.innerHTML = emptyHTML;
    return;
  }
  out.innerHTML = staleHint(state.last, typedReviewer(), activeTeam()) + listWithMeta();
}

// ---------- team toggle: hidden without a team; grayed out without a token (needs read:org) ----------

function paintTeamToggle() {
  const { team, token, withTeam } = state;
  const slug = team.split('/')[1] || team;
  $('teamWrap').hidden = !team;
  $('teamWrap').classList.toggle('disabled', !token);
  $('withTeam').disabled = !token;
  $('withTeam').checked = !!token && withTeam;
  $('teamText').textContent = token ? `Include ${slug} team requests` : `${slug} team: needs a token with read:org`;
  $('teamWrap').title = token
    ? `Also list PRs whose review is requested from ${team}. Needs a token with the read:org scope.`
    : 'Team requests need a GitHub token with the read:org scope. Set one in Options.';
}

// ---------- fetching ----------

async function fetchPRs() {
  if (state.busy) return;
  const reviewer = typedReviewer();
  const team = activeTeam();
  $('reviewer').value = reviewer;
  if (reviewer) state.recentReviewers = [reviewer, ...state.recentReviewers.filter(n => n.toLowerCase() !== reviewer.toLowerCase())].slice(0, 8);
  state.reviewer = reviewer;
  await saveSettings({ reviewer, recentReviewers: state.recentReviewers });
  reviewerPicker.refresh();

  state.busy = true;
  $('refresh').classList.add('spin');
  out.innerHTML = loadingHTML(ORG, reviewer, team);
  const issueCache = await loadIssueCache();
  try {
    const prs = await listPRs(state.token, { reviewer, team, cache: issueCache });
    state.last = { prs, reviewer, team, at: new Date().toISOString(), rate: { ...rate } };
    await saveSettings({ last: state.last });
    refreshMilestoneOptions();
    state.busy = false;
    render();
  } catch (err) {
    out.innerHTML = errorHTML(err.message) +
      (state.last?.reviewer === reviewer ? '<div class="sep">Last result</div>' + listWithMeta() : '');
  } finally {
    await saveIssueCache(issueCache); // keep fetched issues even if the rate limit hit mid-run
    state.busy = false;
    $('refresh').classList.remove('spin');
  }
}

async function loadOpenMilestones() {
  try {
    const res = await fetch(`https://api.github.com/repos/${ORG}/harvester/milestones?state=open&per_page=100`,
      { headers: state.token ? { Authorization: `Bearer ${state.token}` } : {} });
    if (!res.ok) return;
    state.openMilestones = (await res.json()).map(m => m.title);
    await saveSettings({ msCache: { at: Date.now(), titles: state.openMilestones } });
    refreshMilestoneOptions();
  } catch { /* fall back to milestones seen in the PR data */ }
}

// ---------- wiring ----------

if (location.hash === '#tab') document.body.classList.add('tab');
window.humTooltip({ prefix: 'tip' });

$('options').onclick = e => { e.preventDefault(); chrome.runtime.openOptionsPage(); };
$('openTab').onclick = e => { e.preventDefault(); chrome.tabs.create({ url: chrome.runtime.getURL('src/popup/popup.html#tab') }); };
$('hideBots').checked = state.hideBots;
$('hideBots').onchange = async () => { await saveSettings({ hideBots: $('hideBots').checked }); render(); };
$('withTeam').onchange = async () => { state.withTeam = $('withTeam').checked; await saveSettings({ withTeam: state.withTeam }); render(); };
$('refresh').onclick = fetchPRs; // fetch only on an explicit action: this button or Enter in the reviewer box

setupMilestonePicker(render);
const reviewerPicker = setupReviewerPicker({ onInput: render, onSubmit: fetchPRs });
paintTeamToggle();
refreshMilestoneOptions();
if (!state.msCache || Date.now() - state.msCache.at > MILESTONES_TTL) loadOpenMilestones();

// A background refresh landed (see background.js): show it, and flash the "updated" line once.
chrome.storage.onChanged.addListener((ch, area) => {
  const next = ch.last?.newValue;
  if (area !== 'local' || !next || state.busy || next.at === state.last?.at) return;
  state.last = next;
  refreshMilestoneOptions();
  render();
  const meta = $('meta');
  meta.classList.remove('flash');
  void meta.offsetWidth; // restart the animation
  meta.classList.add('flash');
});
$('meta').title = state.token
  ? `Refreshed in the background every ${AUTO_FETCH_MINUTES} minutes (same reviewer / team). Fetch updates it now.`
  : 'Add a token in Options to refresh in the background.';

window.addEventListener('unhandledrejection', e => { out.innerHTML = errorHTML(e.reason?.message || e.reason); });
window.addEventListener('error', e => { out.innerHTML = errorHTML(e.error?.message || e.message); });
render(); // the last result (no request) or the empty state
