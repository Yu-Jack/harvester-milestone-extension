// Grouping PRs by their upstream milestone for the popup list.

import { compareMs, normMs } from './milestones.js';
import { TIER } from './reviews.js';

/**
 * Within a group: waiting on you → to review → done. Inside a tier:
 * personal, nobody reviewed → personal, already reviewed by others → team-only (same split) ; newest first.
 */
const rank = p => (p.viaTeam ? 2 : 0) + (p.reviewers?.length ? 1 : 0);
function byPriority(a, b) {
  const tier = p => p.myReview?.tier ?? TIER.TO_REVIEW;
  return (tier(a) - tier(b)) || (rank(a) - rank(b)) || b.updatedAt.localeCompare(a.updatedAt);
}

/** { target: {title, prs}, others: [{title, prs}] (newest version first), none: {title, prs} } */
export function groupPRs(prs, targetMs) {
  const t = normMs(targetMs);
  const groups = new Map();
  const none = [];
  let targetTitle = targetMs;
  for (const pr of prs) {
    const ms = pr.upstreamMilestone;
    if (!ms) { none.push(pr); continue; }
    const key = normMs(ms);
    if (key === t) targetTitle = ms;
    if (!groups.has(key)) groups.set(key, { title: ms, prs: [] });
    groups.get(key).prs.push(pr);
  }
  for (const g of groups.values()) g.prs.sort(byPriority);
  none.sort(byPriority);
  const target = groups.get(t) || { title: targetTitle, prs: [] };
  groups.delete(t);
  const others = [...groups.values()].sort((a, b) => compareMs(a.title, b.title));
  return { target, others, none: { title: 'No milestone yet', prs: none } };
}
