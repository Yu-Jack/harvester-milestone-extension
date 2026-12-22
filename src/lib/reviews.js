// Review state: the chosen reviewer's own review on each PR, and who reviewed it at all.

import { rest } from './github.js';
import { pool } from './util.js';

/** Only approve / request changes count as "reviewed"; comment-only reviews don't. */
const OPINION = new Set(['APPROVED', 'CHANGES_REQUESTED']);

const isBotLogin = a => a?.__typename === 'Bot' || /\[bot\]$|-bot$|^copilot/i.test(a?.login || '');

/** Ordering tiers within a milestone group. */
export const TIER = { WAITING: 0, TO_REVIEW: 1, DONE: 2 };

/** GraphQL: read the reviewer's latest opinionated review, or a dismissal of it. */
function readGqlReview(pr, isMe, r) {
  const mine = pr.latestOpinionatedReviews.nodes.find(x => isMe(x.author?.login));
  if (mine && OPINION.has(mine.state)) {
    r.state = mine.state;
    r.updated = !!mine.commit?.oid && mine.commit.oid !== pr.headRefOid;
    return;
  }
  // latestOpinionatedReviews skips dismissed reviews; the timeline keeps what was dismissed.
  const ev = (pr.timelineItems?.nodes || []).filter(e => isMe(e.review?.author?.login)).at(-1);
  if (ev) r.dismissed = ev.previousReviewState || 'REVIEW';
}

/** REST: search has no review data, so fetch reviews (and the head commit when needed). */
async function readRestReview(pr, isMe, r) {
  const [owner, name] = pr.repository.nameWithOwner.split('/');
  const reviews = await rest(undefined, `/repos/${owner}/${name}/pulls/${pr.number}/reviews?per_page=100`) || [];
  const last = reviews.filter(x => isMe(x.user?.login) && (OPINION.has(x.state) || x.state === 'DISMISSED')).at(-1);
  if (!last) return;
  if (last.state === 'DISMISSED') { r.dismissed = 'REVIEW'; return; }
  r.state = last.state;
  if (r.state === 'CHANGES_REQUESTED') { // only this state needs "updated" (one more request)
    const full = await rest(undefined, `/repos/${owner}/${name}/pulls/${pr.number}`);
    r.updated = !!full && full.head.sha !== last.commit_id;
  }
}

/**
 * GraphQL only, when there's no approve / request changes / dismissal: you only commented (a review, a thread reply
 * or a conversation comment). Compared by time with your latest activity:
 *   reReview  — your review (or the team's) was requested again after it, and is still requested
 *   replied   — the PR author wrote something after it (any thread or conversation comment)
 *   commented — neither: the ball is in the author's court
 * A conversation comment doesn't clear a review request, hence times rather than "is it requested now".
 */
function readCommented(pr, isMe, isMyTeam, r, stillRequested) {
  if (!pr.reviews || r.state || r.dismissed || isMe(pr.author?.login)) return; // not for your own PRs
  const latest = (items, who, at) => items.filter(x => who(x)).map(at).filter(Boolean).sort().at(-1) || '';
  const reviews = pr.reviews.nodes;
  const comments = pr.comments?.nodes || [];
  const mine = [latest(reviews, x => isMe(x.author?.login), x => x.submittedAt),
    latest(comments, x => isMe(x.author?.login), x => x.createdAt)].sort().at(-1);
  if (!mine) return;
  r.reReview = false; // decided by time below, not by "reviewed before and requested now"
  const asked = latest(pr.reviewRequests?.nodes || [], e => isMe(e.requestedReviewer?.login) ||
    isMyTeam(e.requestedReviewer?.combinedSlug), e => e.createdAt);
  if (stillRequested && asked > mine) { r.reReview = true; return; }
  const author = pr.author?.login?.toLowerCase();
  const isAuthor = login => !!author && login?.toLowerCase() === author;
  const theirs = [latest(reviews, x => isAuthor(x.author?.login), x => x.submittedAt),
    latest(comments, x => isAuthor(x.author?.login), x => x.createdAt)].sort().at(-1);
  if (theirs > mine) r.replied = true;
  else r.commented = true;
}

function tierOf(r, requested) {
  if ((r.state === 'CHANGES_REQUESTED' && r.updated) || r.dismissed || r.replied) return TIER.WAITING;
  if (r.commented) return TIER.DONE;
  if (r.state && !requested) return TIER.DONE;
  return TIER.TO_REVIEW;
}

/**
 * pr.myReview = { state, updated, dismissed, commented, replied, reReview, tier, done }
 *   state:     'APPROVED' | 'CHANGES_REQUESTED' | null — the reviewer's latest approve / request-changes review
 *   updated:   new commits since that review (head commit differs from the reviewed commit)
 *   dismissed: 'APPROVED' | 'CHANGES_REQUESTED' | 'REVIEW' (REST: kind unknown) | null — dismissed, no newer one
 *   commented: only commented (no approve / request changes), and nothing new since — see readCommented
 *   replied:   only commented, and the PR author wrote something after your latest comment
 *   reReview:  reviewed before and review requested again
 *   tier:      TIER.WAITING (changes requested + updated, dismissed, or author replied) | TIER.TO_REVIEW | TIER.DONE
 * `requested` / `reviewed` / `team`: Sets of PR urls from the review-requested / reviewed-by / team searches.
 * teams: ["org/slug", …] when team requests are included — a re-request to one of them counts as one to you.
 */
export async function markReviews(token, prs, reviewer, { requested, reviewed, team: teamSet }, teams = []) {
  const me = reviewer.toLowerCase();
  const isMe = login => login?.toLowerCase() === me;
  const mine = new Set(teams.map(t => t.toLowerCase()));
  const isMyTeam = slug => !!slug && mine.has(slug.toLowerCase());
  for (const pr of prs) {
    pr.myReview = { state: null, updated: false, dismissed: null };
    if (pr.latestOpinionatedReviews) readGqlReview(pr, isMe, pr.myReview);
  }
  if (!token) await pool(prs.filter(p => reviewed.has(p.url)), 4, pr => readRestReview(pr, isMe, pr.myReview));
  for (const pr of prs) {
    const r = pr.myReview;
    const isRequested = requested.has(pr.url);
    r.reReview = isRequested && reviewed.has(pr.url);
    readCommented(pr, isMe, isMyTeam, r, isRequested || !!teamSet?.has(pr.url));
    if (r.dismissed) r.updated = true; // stale reviews are dismissed by new pushes
    r.tier = tierOf(r, isRequested);
    r.done = r.tier === TIER.DONE;
  }
}

/**
 * pr.reviewers = [{ login, state, was? }]: people who submitted any review (approve / request changes / comment /
 * inline comments), excluding bots and the PR author (their thread replies count as reviews too).
 * state = latest approve / request-changes / dismissed, else COMMENTED. GraphQL only (REST has no review data).
 * was   = for DISMISSED: what the dismissed review was ('APPROVED' | 'CHANGES_REQUESTED'), from the timeline.
 */
export function summarizeReviewers(pr) {
  if (!pr.reviews) return;
  const author = pr.author?.login?.toLowerCase();
  const byUser = new Map();
  for (const r of pr.reviews.nodes) {
    const login = r.author?.login;
    if (!login || isBotLogin(r.author) || login.toLowerCase() === author) continue;
    const prev = byUser.get(login);
    // A later comment doesn't hide an earlier approve / request changes.
    byUser.set(login, r.state === 'COMMENTED' && prev && prev !== 'COMMENTED' ? prev : r.state);
  }
  // Latest dismissal per reviewer → what was dismissed.
  const was = new Map();
  for (const e of pr.timelineItems?.nodes || []) {
    const login = e.review?.author?.login;
    if (login && e.previousReviewState) was.set(login, e.previousReviewState);
  }
  pr.reviewers = [...byUser].map(([login, state]) =>
    state === 'DISMISSED' && was.has(login) ? { login, state, was: was.get(login) } : { login, state });
}
