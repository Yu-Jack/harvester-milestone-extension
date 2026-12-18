import { listPRs, groupPRs, isBot, normMs, compareMs, ORG, rate } from './core.js';
import { loadCache, saveCache } from './cache.js';
import { createMenu } from './menu.js';

const $ = id => document.getElementById(id);
const out = $('out');
if (location.hash === '#tab') document.body.classList.add('tab');
window.humTooltip({ prefix: 'tip' });

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ago = iso => {
  const d = (Date.now() - new Date(iso)) / 86400000;
  return d < 1 ? 'today' : d < 2 ? '1 day ago' : `${Math.floor(d)} days ago`;
};
const short = repo => repo.replace(`${ORG}/`, '');

$('options').onclick = e => { e.preventDefault(); chrome.runtime.openOptionsPage(); };
$('openTab').onclick = e => { e.preventDefault(); chrome.tabs.create({ url: chrome.runtime.getURL('popup.html#tab') }); };

let { token, target, reviewer, defaultReviewer = '', recentReviewers = [], hideBots = true, last, msCache, team = '', withTeam = false } =
  await chrome.storage.local.get(['token', 'target', 'reviewer', 'defaultReviewer', 'recentReviewers', 'hideBots', 'last', 'msCache', 'team', 'withTeam']);
reviewer ??= defaultReviewer; // first open: start from the saved default
let openMilestones = msCache?.titles || [];
let milestoneTitles = [];
$('reviewer').value = reviewer;
$('hideBots').checked = hideBots;
paintTeam();
fillMilestones();
if (!msCache || Date.now() - msCache.at > 6 * 3600 * 1000) loadMilestones();

// Milestone and bot filter only regroup local data; reviewer / ↻ fetch again.
const msMenu = createMenu({
  anchor: $('target'),
  getItems: () => {
    const counts = {};
    for (const p of visiblePRs()) if (p.upstreamMilestone) counts[normMs(p.upstreamMilestone)] = (counts[normMs(p.upstreamMilestone)] || 0) + 1;
    return milestoneTitles.map(t => ({
      value: t,
      section: /^v?\d/.test(t) ? 'Versions' : 'Other',
      badge: counts[normMs(t)] ? String(counts[normMs(t)]) : '',
    }));
  },
  isSelected: v => normMs(v) === normMs(target),
  onPick: async v => { target = v; $('targetLabel').textContent = v; await chrome.storage.local.set({ target }); render(); },
});
$('target').onclick = () => (msMenu.isOpen ? msMenu.close() : msMenu.open());
$('target').onkeydown = e => { if (!msMenu.onKey(e) && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); msMenu.open(); } };
$('hideBots').onchange = async () => { await chrome.storage.local.set({ hideBots: $('hideBots').checked }); render(); };
// Fetch only on an explicit action: the Fetch button or Enter in the reviewer box.
let rvFilter = false; // filter suggestions only after typing; on focus show every saved name
const rvMenu = createMenu({
  anchor: $('reviewer'),
  getItems: () => {
    const q = rvFilter ? typedReviewer().toLowerCase() : '';
    return [...new Set([defaultReviewer, ...recentReviewers].filter(Boolean))]
      .filter(n => !q || n.toLowerCase().includes(q))
      .map(n => ({ value: n, hint: n === defaultReviewer ? '★ default' : '' }));
  },
  isSelected: v => v.toLowerCase() === typedReviewer().toLowerCase(),
  onPick: v => { $('reviewer').value = v; onReviewerInput(); },
  emptyText: 'No saved reviewers yet',
});
$('reviewer').onfocus = () => { rvFilter = false; if (defaultReviewer || recentReviewers.length) rvMenu.open(); };
$('reviewer').onkeydown = e => { if (!rvMenu.onKey(e) && e.key === 'Enter') { rvMenu.close(); fetchPRs(); } };
$('reviewer').oninput = () => { rvFilter = true; onReviewerInput(); rvMenu.open(); rvMenu.resetActive(); rvMenu.render(); };
function onReviewerInput() { chrome.storage.local.set({ reviewer: typedReviewer() }); paintDefault(); render(); }

$('withTeam').onchange = async () => { withTeam = $('withTeam').checked; await chrome.storage.local.set({ withTeam }); render(); };
$('saveDefault').onclick = async e => {
  e.preventDefault();
  const r = typedReviewer();
  defaultReviewer = r === defaultReviewer ? '' : r; // click again to clear
  await chrome.storage.local.set({ defaultReviewer });
  paintDefault();
};
paintDefault();
fillReviewers();

function typedReviewer() { return $('reviewer').value.trim().replace(/^@/, ''); }

function paintDefault() {
  const r = typedReviewer();
  const a = $('saveDefault');
  a.hidden = !r && !defaultReviewer;
  const isDefault = r && r.toLowerCase() === defaultReviewer.toLowerCase();
  a.classList.toggle('on', !!isDefault);
  a.textContent = isDefault ? '★ default' : r ? '☆ save as default' : `(default: ${defaultReviewer})`;
  a.title = isDefault ? 'Click to stop using this reviewer by default' : 'Use this reviewer by default';
}

function fillReviewers() { if (rvMenu.isOpen) rvMenu.render(); }

// Team toggle: hidden without a team; grayed out without a token (team search needs read:org).
function paintTeam() {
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
const useTeam = () => (token && withTeam && team) ? team : '';
const visiblePRs = () => (last?.prs || []).filter(p => !$('hideBots').checked || !isBot(p));
$('refresh').onclick = () => fetchPRs();

let busy = false;
render(); // shows the last result (no request) or the empty state

window.addEventListener('unhandledrejection', e => showError(e.reason));
window.addEventListener('error', e => showError(e.error || e.message));
function showError(err) {
  out.innerHTML = `<div class="msg err">${esc(err?.message || err)}</div>`;
}

async function fetchPRs() {
  if (busy) return;
  reviewer = typedReviewer();
  $('reviewer').value = reviewer;
  if (reviewer) recentReviewers = [reviewer, ...recentReviewers.filter(n => n.toLowerCase() !== reviewer.toLowerCase())].slice(0, 8);
  await chrome.storage.local.set({ reviewer, recentReviewers });
  fillReviewers();
  busy = true;
  $('refresh').classList.add('spin');
  out.innerHTML = `<div class="msg">Loading open PRs in ${ORG}${reviewer ? ` for <b>${esc(reviewer)}</b>` : ''}${useTeam() ? ` + <b>${esc(useTeam())}</b> team` : ''}…</div>`;
  const issueCache = await loadCache();
  try {
    const prs = await listPRs(token, { reviewer, team: useTeam(), cache: issueCache });
    last = { prs, reviewer, team: useTeam(), at: new Date().toISOString(), rate: { ...rate } };
    await chrome.storage.local.set({ last });
    fillMilestones();
    busy = false;
    render();
  } catch (err) {
    out.innerHTML = `<div class="msg err">${esc(err.message)}</div>` +
      (last && last.reviewer === reviewer ? '<div class="sep">Last result</div>' + body() : '');
  } finally {
    await saveCache(issueCache); // keep fetched issues even if the rate limit hit mid-run
    busy = false;
    $('refresh').classList.remove('spin');
  }
}

async function loadMilestones() {
  try {
    const res = await fetch(`https://api.github.com/repos/${ORG}/harvester/milestones?state=open&per_page=100`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) return;
    openMilestones = (await res.json()).map(m => m.title);
    await chrome.storage.local.set({ msCache: { at: Date.now(), titles: openMilestones } });
    fillMilestones();
  } catch { /* fall back to milestones seen in the PR data */ }
}

// Options = open milestones ∪ milestones seen on upstream issues ∪ the saved target.
function fillMilestones() {
  const seen = new Map();
  const add = t => { if (t && !seen.has(normMs(t))) seen.set(normMs(t), t); };
  openMilestones.forEach(add);
  (last?.prs || []).forEach(p => add(p.upstreamMilestone));
  add(target);
  const titles = [...seen.values()].sort(compareMs);
  if (!target || !seen.has(normMs(target))) {
    // Default: the lowest open x.y.0 milestone (the release being worked on now).
    const rev = [...titles].reverse();
    target = rev.find(t => /^v?\d+\.\d+\.0$/.test(t)) || rev.find(t => /^v?\d/.test(t)) || titles[0] || '';
  }
  milestoneTitles = titles;
  $('targetLabel').textContent = target || 'Loading…';
}

function row(pr) {
  const up = pr.upstream;
  let chip;
  if (!up) chip = `<span class="chip warn" title="No harvester issue in linked issues or the PR body">No upstream issue</span>`;
  else {
    const ms = pr.upstreamMilestone;
    const cls = !ms ? 'warn' : normMs(ms) === normMs(target) ? 'ok' : 'other';
    const upRepo = up.repository.nameWithOwner === `${ORG}/harvester` ? '' : short(up.repository.nameWithOwner);
    chip = `<a class="chip ${cls}" href="${esc(up.url)}" target="_blank" title="${esc(up.title)}">⬆ ${esc(upRepo)}#${up.number} · ${esc(ms || 'No milestone yet')}</a>`;
  }
  const extra = [];
  const rv = pr.myReview;
  const updatedChip = `<span class="chip warn" title="The author pushed commits after your review">🔄 Updated since your review</span>`;
  let reviewChip = '';
  if (rv?.dismissed) {
    const what = { APPROVED: 'Approval', CHANGES_REQUESTED: 'Changes request' }[rv.dismissed] || 'Review';
    reviewChip = `<span class="chip info" title="Your ${what.toLowerCase()} was dismissed (usually by a new push)">⊘ ${what} dismissed</span>` + updatedChip;
  } else if (rv?.state === 'CHANGES_REQUESTED') {
    reviewChip = `<span class="chip bad" title="You requested changes">✗ Changes requested</span>` + (rv.updated ? updatedChip : '');
  } else if (rv?.state === 'APPROVED') {
    reviewChip = `<span class="chip ok" title="You approved this PR">✓ Approved</span>`;
  }
  reviewChip += reviewersChip(pr.reviewers);
  if (pr.viaTeam) reviewChip += `<span class="chip team" title="Review requested from the ${esc(last?.team || 'team')} team, not you personally">👥 ${esc((last?.team || 'team').split('/').pop())}</span>`;
  if (rv?.reReview && rv.tier !== 0) reviewChip += `<span class="chip info" title="You reviewed this before and your review is requested again">↻ Re-review</span>`;
  if (pr.issues?.length > 1) extra.push(`also #${pr.issues.filter(i => i.url !== up.url).map(i => i.number).join(', #')}`);
  if (pr.milestone?.title) extra.push(`PR ms ${esc(pr.milestone.title)}`);
  return `<li class="${rv?.done ? 'done' : ''}">
    <a class="pr" href="${esc(pr.url)}" target="_blank" title="${esc(pr.title)}"><span class="repo">${esc(short(pr.repository.nameWithOwner))}#${pr.number}</span>${esc(pr.title)}</a>
    <div class="sub">${chip}${reviewChip}<span>@${esc(pr.author?.login)}</span><span>${ago(pr.updatedAt)}</span>${extra.map(x => `<span>${x}</span>`).join('')}</div>
  </li>`;
}

// "👀 N reviewers" — hidden when nobody reviewed yet, or without a token (no review data).
function reviewersChip(reviewers) {
  if (!reviewers?.length) return '';
  const icon = { APPROVED: '✓', CHANGES_REQUESTED: '✗', COMMENTED: '💬', DISMISSED: '⊘' };
  const tip = reviewers.map(r => `${icon[r.state] || '•'} ${r.login}`).join('\n');
  return `<span class="chip other" title="${esc(tip)}">👀 ${reviewers.length} reviewer${reviewers.length > 1 ? 's' : ''}</span>`;
}

function reviewSummary(prs) {
  const waiting = prs.filter(p => p.myReview?.tier === 0).length;
  const done = prs.filter(p => p.myReview?.done).length;
  const parts = [waiting && `<b class="waiting">${waiting} waiting on you</b>`, done && `${done} reviewed`].filter(Boolean);
  return parts.length ? `<span class="done-count">${parts.join(' · ')}</span>` : '';
}

function group(g, { cls = '', open = false, icon = '' } = {}) {
  return `<details class="${cls}" ${open ? 'open' : ''}>
    <summary>${icon}${esc(g.title)}${reviewSummary(g.prs)}<span class="count">${g.prs.length}</span></summary>
    ${g.prs.length ? `<ul>${g.prs.map(row).join('')}</ul>` : `<div class="empty">No PRs for this milestone</div>`}
  </details>`;
}

function body() {
  const shown = visiblePRs();
  const g = groupPRs(shown, target);
  const hidden = last.prs.length - shown.length;
  const r = last.rate;
  $('meta').textContent = [
    `${shown.length} PRs`, hidden && `${hidden} bot hidden`,
    `fetched ${new Date(last.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}`,
    r?.remaining != null && `API ${r.remaining}/${r.limit}`,
  ].filter(Boolean).join(' · ');
  return group(g.target, { cls: 'target', open: true, icon: '🎯 ' }) +
    (g.others.length ? `<div class="sep">Other milestones</div>` + g.others.map(x => group(x)).join('') : '') +
    `<div class="sep">No milestone</div>` + group(g.none);
}

function render() {
  if (busy) return;
  const typed = typedReviewer();
  if (!last) {
    $('meta').textContent = '';
    out.innerHTML = `<div class="msg">Pick a milestone, optionally a reviewer, then press <b>Fetch</b>.</div>`;
    return;
  }
  const who = (r, t) => [r ? `<b>${esc(r)}</b>` : (t ? '' : 'all PRs'), t && `<b>${esc(t)}</b> team`].filter(Boolean).join(' + ');
  const stale = typed !== last.reviewer || useTeam() !== (last.team || '')
    ? `<div class="hint">Showing ${who(last.reviewer, last.team)}. Press <b>Fetch</b> to load ${who(typed, useTeam())}.</div>`
    : '';
  out.innerHTML = stale + body();
}
