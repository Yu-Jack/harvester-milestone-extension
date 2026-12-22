// Small labels ("chips") on each PR row.

import { esc, mainRepoOf, normMs, orgLabel, orgOf } from '../lib/index.js';

/** "longhorn/longhorn-ui" → "longhorn-ui" (the org is shown by the section the PR is in). */
export const shortRepo = repo => repo.split('/')[1];
const chip = (cls, text, tip) => `<span class="chip ${cls}" title="${esc(tip)}">${text}</span>`;

/** "⬆ #12088 · v1.10.0" — green when it's the target milestone, yellow without a milestone. */
export function upstreamChip(pr, target) {
  const up = pr.upstream;
  if (!up) return chip('warn', 'No upstream issue', `No ${orgLabel(orgOf(pr.repository.nameWithOwner))} issue in linked issues or the PR body`);
  const ms = pr.upstreamMilestone;
  const cls = !ms ? 'warn' : normMs(ms) === normMs(target) ? 'ok' : 'other';
  const repo = up.repository.nameWithOwner === mainRepoOf(up.repository.nameWithOwner) ? '' : shortRepo(up.repository.nameWithOwner);
  return `<a class="chip ${cls}" href="${esc(up.url)}" target="_blank" title="${esc(up.title)}">⬆ ${esc(repo)}#${up.number} · ${esc(ms || 'No milestone yet')}</a>`;
}

/** Your own review: Approved / Changes requested (+ Updated since your review) / dismissed / Commented / Author replied. */
export function myReviewChips(rv) {
  if (!rv) return '';
  const updated = chip('warn', '🔄 Updated since your review', 'The author pushed commits after your review');
  if (rv.dismissed) {
    const what = { APPROVED: 'Approval', CHANGES_REQUESTED: 'Changes request' }[rv.dismissed] || 'Review';
    return chip('info', `⊘ ${what} dismissed`, `Your ${what.toLowerCase()} was dismissed (usually by a new push)`) + updated;
  }
  if (rv.state === 'CHANGES_REQUESTED') return chip('bad', '✗ Changes requested', 'You requested changes') + (rv.updated ? updated : '');
  if (rv.state === 'APPROVED') return chip('ok', '✓ Approved', 'You approved this PR');
  if (rv.replied) return chip('warn', '💬 Author replied', 'The author wrote something after your latest comment');
  if (rv.commented) return chip('other', '💬 Commented', 'You commented and nothing new from the author since');
  return '';
}

const REVIEW_ICON = { APPROVED: '✓', CHANGES_REQUESTED: '✗', COMMENTED: '💬', DISMISSED: '⊘' };
const REVIEW_ORDER = ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED', 'COMMENTED'];

/** Tooltip line: "✓ alice", or "✓ bob (stale)" for a dismissed approval. */
function reviewerLine(r) {
  if (r.state !== 'DISMISSED') return `${REVIEW_ICON[r.state] || '•'} ${r.login}`;
  return r.was ? `${REVIEW_ICON[r.was]} ${r.login} (stale)` : `⊘ ${r.login} (dismissed)`;
}

/**
 * Reviewers by state: "✓ 1 · ✗ 1 · 2 stale · 💬 1" (zero counts left out), names in the tooltip.
 * Stale = an approve / request changes that was dismissed (usually by a new push).
 * Hidden when nobody reviewed yet, or without a token (no review data).
 */
export function reviewersChip(reviewers) {
  if (!reviewers?.length) return '';
  const count = s => reviewers.filter(r => r.state === s).length;
  const parts = [
    [count('APPROVED'), n => `<span class="rv-ok">✓ ${n}</span>`],
    [count('CHANGES_REQUESTED'), n => `<span class="rv-bad">✗ ${n}</span>`],
    [count('DISMISSED'), n => `<span class="rv-stale">${n} stale</span>`],
    [count('COMMENTED'), n => `💬 ${n}`],
  ].filter(([n]) => n).map(([n, f]) => f(n));
  const sorted = [...reviewers].sort((a, b) => REVIEW_ORDER.indexOf(a.state) - REVIEW_ORDER.indexOf(b.state));
  return chip('other', parts.join(' · '), sorted.map(reviewerLine).join('\n'));
}

/** "👥 dev" when only the team (not you) was asked. */
export function teamChip(pr, team) {
  if (!pr.viaTeam) return '';
  const t = team || 'team';
  return chip('team', `👥 ${esc(t.split('/').pop())}`, `Review requested from the ${t} team, not you personally`);
}

/** "↻ Re-review" when your review is requested again (not shown when the author is already waiting on you). */
export function reReviewChip(rv) {
  return rv?.reReview && rv.tier !== 0 ? chip('info', '↻ Re-review', 'You reviewed this before and your review is requested again') : '';
}
