// Listing PRs to review, and loading a single PR.

import { ORG } from './config.js';
import { gql, rest, restPR } from './github.js';
import { markReviews, summarizeReviewers } from './reviews.js';
import { attachUpstream } from './upstream.js';

const PR_FIELDS = `
  number title url isDraft createdAt updatedAt body
  author { login __typename }
  repository { nameWithOwner }
  milestone { title }
  closingIssuesReferences(first: 10) {
    nodes { number title url state repository { nameWithOwner } milestone { title } }
  }
  headRefOid
  reviews(last: 100) { nodes { state submittedAt author { login __typename } } }
  comments(last: 20) { nodes { createdAt author { login } } }
  latestOpinionatedReviews(first: 50) { nodes { state submittedAt commit { oid } author { login } } }
  timelineItems(itemTypes: [REVIEW_DISMISSED_EVENT], last: 20) {
    nodes { ... on ReviewDismissedEvent { createdAt previousReviewState review { author { login } } } }
  }
  reviewRequests: timelineItems(itemTypes: [REVIEW_REQUESTED_EVENT], last: 20) {
    nodes { ... on ReviewRequestedEvent { createdAt requestedReviewer { ... on User { login } ... on Team { combinedSlug } } } }
  }
`;

const RAW_REVIEW_FIELDS = ['reviews', 'comments', 'latestOpinionatedReviews', 'timelineItems', 'reviewRequests', 'headRefOid'];

export function isBot(pr) {
  return pr.author?.__typename === 'Bot' || /\[bot\]$|^renovate|^dependabot/i.test(pr.author?.login || '');
}

async function searchGql(token, query, limit = 300) {
  const out = [];
  let after = null;
  while (out.length < limit) {
    const data = await gql(token, `
      query($q: String!, $after: String) {
        search(type: ISSUE, query: $q, first: 50, after: $after) {
          pageInfo { hasNextPage endCursor }
          nodes { ... on PullRequest { ${PR_FIELDS} } }
        }
      }`, { q: query, after });
    out.push(...data.search.nodes.filter(n => n?.number));
    if (!data.search.pageInfo.hasNextPage) break;
    after = data.search.pageInfo.endCursor;
  }
  return out;
}

async function searchRest(query, limit = 300) {
  const out = [];
  for (let page = 1; out.length < limit; page++) {
    const data = await rest(undefined, `/search/issues?q=${encodeURIComponent(query)}&per_page=100&page=${page}`);
    out.push(...data.items.map(restPR));
    if (data.items.length < 100) break;
  }
  return out;
}

/** Search silently ignores teams the token can't see (and then matches every PR), so check the team first. */
async function assertTeamVisible(token, team) {
  if (!token) throw new Error('Team requests need a GitHub token with the read:org scope (set it in Options).');
  const [org, slug] = team.split('/');
  let seen = null;
  try {
    const d = await gql(token, `query($org: String!, $slug: String!) { organization(login: $org) { team(slug: $slug) { slug } } }`, { org, slug });
    seen = d?.organization?.team;
  } catch { /* missing scope → treated as not visible */ }
  if (!seen) throw new Error(`Can't see the team "${team}". Check the name, and use a token with the read:org scope.`);
}

/** Search queries by name: requested / reviewed (for a reviewer), team, or all open PRs. */
function buildQueries(reviewer, team) {
  const base = `org:${ORG} is:pr is:open draft:false archived:false`;
  const q = {};
  if (reviewer) {
    q.requested = `${base} user-review-requested:${reviewer}`;
    q.reviewed = `${base} reviewed-by:${reviewer} -author:${reviewer}`;
  }
  if (team) q.team = `${base} team-review-requested:${team}`;
  if (!reviewer && !team) q.all = base;
  return q;
}

/** Fields derived from the raw review data, then drop the raw data (keeps stored results small). */
function finishReviewData(prs) {
  for (const pr of prs) {
    summarizeReviewers(pr);
    for (const f of RAW_REVIEW_FIELDS) delete pr[f];
  }
}

/**
 * Open, non-draft PRs in the org, with upstream issue + milestone and (with a reviewer) review state.
 * reviewer: GitHub login; PRs requesting their review or already reviewed by them.
 * team:     "org/slug" — also PRs requesting the team's review (needs read:org). Tagged pr.viaTeam.
 * cache:    issue cache used without a token (see upstream.js).
 */
export async function listPRs(token, { reviewer, team, cache } = {}) {
  if (team) await assertTeamVisible(token, team);
  const byUrl = new Map();
  const sets = {};
  for (const [name, q] of Object.entries(buildQueries(reviewer, team))) {
    const found = token ? await searchGql(token, q) : await searchRest(q);
    sets[name] = new Set(found.map(p => p.url));
    for (const pr of found) byUrl.set(pr.url, pr);
  }
  const prs = [...byUrl.values()];
  if (reviewer) {
    await markReviews(token, prs, reviewer, sets, team);
    // Only the team was asked (not you personally): sorted after personal requests.
    if (team) for (const pr of prs) pr.viaTeam = sets.team.has(pr.url) && !sets.requested.has(pr.url);
  }
  finishReviewData(prs);
  return attachUpstream(token, prs, cache);
}

/** One PR with its upstream issue (used by the PR-page badge). */
export async function getPR(token, owner, name, number, { cache } = {}) {
  let pr;
  if (token) {
    const data = await gql(token, `
      query($owner: String!, $name: String!, $n: Int!) {
        repository(owner: $owner, name: $name) { pullRequest(number: $n) { ${PR_FIELDS} } }
      }`, { owner, name, n: number });
    pr = data.repository?.pullRequest;
  } else {
    const p = await rest(undefined, `/repos/${owner}/${name}/pulls/${number}`);
    pr = p && restPR(p);
  }
  if (!pr) throw new Error('PR not found');
  finishReviewData([pr]);
  return (await attachUpstream(token, [pr], cache))[0];
}
