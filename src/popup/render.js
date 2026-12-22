// HTML for the PR list.

import { esc, groupPRs } from '../lib/index.js';
import { myReviewChips, reReviewChip, reviewersChip, shortRepo, teamChip, upstreamChip } from './chips.js';

const ago = iso => {
  const d = (Date.now() - new Date(iso)) / 86400000;
  return d < 1 ? 'today' : d < 2 ? '1 day ago' : `${Math.floor(d)} days ago`;
};
const hhmm = iso => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

function row(pr, { target, team }) {
  const rv = pr.myReview;
  const extra = [];
  if (pr.issues?.length > 1) extra.push(`also #${pr.issues.filter(i => i.url !== pr.upstream.url).map(i => i.number).join(', #')}`);
  if (pr.milestone?.title) extra.push(`PR ms ${esc(pr.milestone.title)}`);
  const chips = upstreamChip(pr, target) + myReviewChips(rv) + reviewersChip(pr.reviewers) + teamChip(pr, team) + reReviewChip(rv);
  return `<li class="${rv?.done ? 'done' : ''}">
    <a class="pr" href="${esc(pr.url)}" target="_blank" title="${esc(pr.title)}"><span class="repo">${esc(shortRepo(pr.repository.nameWithOwner))}#${pr.number}</span>${esc(pr.title)}</a>
    <div class="sub">${chips}<span>@${esc(pr.author?.login)}</span><span>${ago(pr.updatedAt)}</span>${extra.map(x => `<span>${x}</span>`).join('')}</div>
  </li>`;
}

/** "N waiting on you · N reviewed" in a group header. */
function reviewSummary(prs) {
  const waiting = prs.filter(p => p.myReview?.tier === 0).length;
  const done = prs.filter(p => p.myReview?.done).length;
  const parts = [waiting && `<b class="waiting">${waiting} waiting on you</b>`, done && `${done} reviewed`].filter(Boolean);
  return parts.length ? `<span class="done-count">${parts.join(' · ')}</span>` : '';
}

function group(g, ctx, { cls = '', open = false, icon = '' } = {}) {
  return `<details class="${cls}" ${open ? 'open' : ''}>
    <summary>${icon}${esc(g.title)}${reviewSummary(g.prs)}<span class="count">${g.prs.length}</span></summary>
    ${g.prs.length ? `<ul>${g.prs.map(p => row(p, ctx)).join('')}</ul>` : `<div class="empty">No PRs for this milestone</div>`}
  </details>`;
}

/** Target milestone (open), other milestones, then "No milestone yet". ctx: { target, team } */
export function listHTML(prs, ctx) {
  const g = groupPRs(prs, ctx.target);
  return group(g.target, ctx, { cls: 'target', open: true, icon: '🎯 ' }) +
    (g.others.length ? `<div class="sep">Other milestones</div>` + g.others.map(x => group(x, ctx)).join('') : '') +
    `<div class="sep">No milestone</div>` + group(g.none, ctx);
}

/** "35 PRs · 37 bot hidden · updated 15:37 (auto) · API 27/60" */
export function metaLine(last, shownCount) {
  const hidden = last.prs.length - shownCount;
  const r = last.rate;
  return [
    `${shownCount} PRs`, hidden && `${hidden} bot hidden`, `updated ${hhmm(last.at)}${last.auto ? ' (auto)' : ''}`,
    r?.remaining != null && `API ${r.remaining}/${r.limit}`,
  ].filter(Boolean).join(' · ');
}

const who = (reviewer, team) => [reviewer ? `<b>${esc(reviewer)}</b>` : (team ? '' : 'all PRs'), team && `<b>${esc(team)}</b> team`]
  .filter(Boolean).join(' + ');

/** Hint when the shown result is for a different reviewer / team than currently selected. */
export function staleHint(last, reviewer, team) {
  if (reviewer === last.reviewer && team === (last.team || '')) return '';
  return `<div class="hint">Showing ${who(last.reviewer, last.team)}. Press <b>Fetch</b> to load ${who(reviewer, team)}.</div>`;
}

export const loadingHTML = (org, reviewer, team) =>
  `<div class="msg">Loading open PRs in ${org}${reviewer ? ` for <b>${esc(reviewer)}</b>` : ''}${team ? ` + <b>${esc(team)}</b> team` : ''}…</div>`;
export const emptyHTML = '<div class="msg">Pick a milestone, optionally a reviewer, then press <b>Fetch</b>.</div>';
export const errorHTML = message => `<div class="msg err">${esc(message)}</div>`;
