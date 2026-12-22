// Popup entry point: wires the controls, fetches PRs on demand, renders the grouped list.

import { AUTO_FETCH_MINUTES, EXTENSION_REPO, listPRs, mainRepoOf, newerVersion, orgOf, rate, warmFrom } from '../lib/index.js';
import { loadIssueCache, saveIssueCache, saveSettings, upgradeLast } from '../shared/storage.js';
import { refreshMilestoneOptions, setupMilestonePickers, setupReviewerPicker } from './pickers.js';
import { emptyHTML, errorHTML, listHTML, loadingHTML, metaLine, orgTabsHTML, progressText, staleHint } from './render.js';
import { $, activeTeams, configuredTeams, prOrg, state, typedReviewer, visiblePRs } from './state.js';

const out = $('out');
const MILESTONES_TTL = 6 * 3600 * 1000;

/** The shown tab's PRs, grouped by that org's target milestone (with one org: all of them, no tabs). */
function listWithMeta() {
  const multi = state.orgs.length > 1;
  const org = state.orgTab;
  const inTab = p => !multi || prOrg(p) === org;
  const shown = visiblePRs().filter(inTab);
  const hidden = state.last.prs.filter(inTab).length - shown.length;
  $('meta').textContent = metaLine(state.last, shown, hidden);
  paintOrgTabs();
  const team = state.last.teams.find(t => orgOf(t) === org);
  return listHTML(shown, { target: state.targets[org] || '', team });
}

function paintOrgTabs() {
  const tabs = $('orgTabs');
  tabs.hidden = state.orgs.length < 2;
  if (tabs.hidden) return;
  tabs.innerHTML = orgTabsHTML(state.orgs, state.orgTab, org => visiblePRs().filter(p => prOrg(p) === org));
}

$('orgTabs').onclick = async e => {
  const tab = e.target.closest('.org-tab');
  if (!tab || tab.dataset.org === state.orgTab) return;
  state.orgTab = tab.dataset.org;
  await saveSettings({ orgTab: state.orgTab });
  render();
  window.scrollTo(0, 0);
};

function render() {
  if (state.busy) return;
  if (!state.last) {
    $('meta').textContent = '';
    $('orgTabs').hidden = true;
    out.innerHTML = emptyHTML;
    return;
  }
  out.innerHTML = staleHint(state.last, typedReviewer(), activeTeams(), state.orgs) + listWithMeta();
}

// ---------- team toggle: hidden without a team; grayed out without a token (needs read:org) ----------

function paintTeamToggle() {
  const { token, withTeam } = state;
  const teams = configuredTeams();
  const slug = [...new Set(teams.map(t => t.split('/')[1] || t))].join(' / ');
  const team = teams.join(', ');
  $('teamWrap').hidden = !teams.length;
  $('teamWrap').classList.toggle('disabled', !token);
  $('withTeam').disabled = !token;
  $('withTeam').checked = !!token && withTeam;
  $('teamText').textContent = token ? `Include ${slug} team requests` : `${slug} team: needs a token with read:org`;
  $('teamWrap').title = token
    ? `Also list PRs whose review is requested from ${team}. Needs a token with the read:org scope.`
    : 'Team requests need a GitHub token with the read:org scope. Set one in Options.';
}

// ---------- fetching ----------

/** onProgress for listPRs: moves the loading bar, at most once per frame. */
function showProgress() {
  let latest = null;
  return p => {
    if (latest === null) requestAnimationFrame(() => {
      const fill = out.querySelector('.progress-fill');
      if (fill) fill.style.width = `${Math.round(latest.fraction * 100)}%`;
      const text = out.querySelector('.progress-text');
      if (text) text.textContent = progressText(latest);
      latest = null;
    });
    latest = p;
  };
}

async function fetchPRs() {
  if (state.busy) return;
  const reviewer = typedReviewer();
  const { orgs } = state;
  const teams = activeTeams();
  $('reviewer').value = reviewer;
  if (reviewer) state.recentReviewers = [reviewer, ...state.recentReviewers.filter(n => n.toLowerCase() !== reviewer.toLowerCase())].slice(0, 8);
  state.reviewer = reviewer;
  await saveSettings({ reviewer, recentReviewers: state.recentReviewers });
  reviewerPicker.refresh();

  state.busy = true;
  $('refresh').classList.add('spin');
  out.innerHTML = loadingHTML(orgs, reviewer, teams);
  const issueCache = await loadIssueCache();
  try {
    const prs = await listPRs(state.token, {
      orgs, reviewer, teams, cache: issueCache, warm: warmFrom(state.last, { orgs, reviewer, teams }), onProgress: showProgress(),
    });
    state.last = { prs, reviewer, orgs, teams, at: new Date().toISOString(), rate: { ...rate } };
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

/** Open milestones of each enabled org's main repo (one request per org, cached MILESTONES_TTL). */
async function loadOpenMilestones() {
  const stale = state.orgs.filter(o => !state.msCache[o] || Date.now() - state.msCache[o].at > MILESTONES_TTL);
  await Promise.all(stale.map(async org => {
    try {
      const res = await fetch(`https://api.github.com/repos/${mainRepoOf(org)}/milestones?state=open&per_page=100`,
        { headers: state.token ? { Authorization: `Bearer ${state.token}` } : {} });
      if (!res.ok) return;
      state.openMilestones[org] = (await res.json()).map(m => m.title);
      state.msCache = { ...state.msCache, [org]: { at: Date.now(), titles: state.openMilestones[org] } };
    } catch { /* fall back to milestones seen in the PR data */ }
  }));
  if (!stale.length) return;
  await saveSettings({ msCache: state.msCache });
  refreshMilestoneOptions();
}

// ---------- update notice ----------

/** A newer version is on GitHub (checked by background.js): say how to update, with a reload button. */
function paintUpdateBar() {
  const current = chrome.runtime.getManifest().version;
  const newer = newerVersion(state.update, current);
  const bar = $('updateBar');
  bar.hidden = !newer;
  if (!newer) return;
  bar.innerHTML = `<span><b>v${newer}</b> is available (you have v${current}).
    Run <code>git pull</code> in the extension folder, then reload.</span>
    <a href="https://github.com/${EXTENSION_REPO}/commits/main" target="_blank">What's new</a>
    <button type="button" id="reloadExt" title="Reload the extension from its folder (after git pull)">Reload</button>`;
  $('reloadExt').onclick = () => chrome.runtime.reload();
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

setupMilestonePickers(render);
const reviewerPicker = setupReviewerPicker({ onInput: render, onSubmit: fetchPRs });
paintTeamToggle();
refreshMilestoneOptions();
loadOpenMilestones();

// A background refresh landed (see background.js): show it, and flash the "updated" line once.
chrome.storage.onChanged.addListener((ch, area) => {
  if (area === 'local' && ch.update) { state.update = ch.update.newValue; paintUpdateBar(); }
  const next = upgradeLast(ch.last?.newValue);
  if (area !== 'local' || !next || state.busy || next.at === state.last?.at) return;
  state.last = next;
  refreshMilestoneOptions();
  render();
  const meta = $('meta');
  meta.classList.remove('flash');
  void meta.offsetWidth; // restart the animation
  meta.classList.add('flash');
});
$('meta').title = !state.autoFetch ? 'Background refresh is off (Options).'
  : state.token ? `Refreshed in the background every ${AUTO_FETCH_MINUTES} minutes (same orgs / reviewer / teams). Fetch updates it now.`
  : 'Add a token in Options to refresh in the background.';

window.addEventListener('unhandledrejection', e => { out.innerHTML = errorHTML(e.reason?.message || e.reason); });
window.addEventListener('error', e => { out.innerHTML = errorHTML(e.error?.message || e.message); });
paintUpdateBar();
render(); // the last result (no request) or the empty state
