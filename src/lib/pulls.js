// Listing PRs to review, and loading a single PR.

import { orgOf } from './config.js';
import { gql, rest, restPR } from './github.js';
import { markReviews, summarizeReviewers } from './reviews.js';
import { attachUpstream } from './upstream.js';

const PR_FIELDS = `
  number title url isDraft createdAt updatedAt body
  author { login __typename }
  repository { nameWithOwner hasIssuesEnabled }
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

const SEARCH_PAGE = 100; // GitHub's max; pages only carry ids, so they stay fast
const DETAIL_BATCH = 25; // PRs per nodes(ids:) query with the full PR_FIELDS

/**
 * Loads full PR_FIELDS by node id in batches, once per id across all searches of a run.
 * load(ids) → Promise<PR[]> in the given order (ids GitHub can't resolve are dropped).
 */
function prLoader(token) {
  const byId = new Map(); // id → Promise<PR | null>
  return ids => {
    const fresh = [...new Set(ids)].filter(id => !byId.has(id));
    for (let i = 0; i < fresh.length; i += DETAIL_BATCH) {
      const part = fresh.slice(i, i + DETAIL_BATCH);
      const batch = gql(token, `
        query($ids: [ID!]!) { nodes(ids: $ids) { ... on PullRequest { ${PR_FIELDS} } } }`, { ids: part })
        .then(d => d.nodes);
      // Awaited later via Promise.all; this only stops an early failure from counting as unhandled meanwhile.
      batch.catch(() => {});
      part.forEach((id, j) => byId.set(id, batch.then(nodes => nodes[j]?.number ? nodes[j] : null)));
    }
    return Promise.all(ids.map(id => byId.get(id))).then(prs => prs.filter(Boolean));
  };
}

/** Page through the search for ids only, starting each page's detail batches as soon as the page arrives. */
async function searchGql(token, query, load, limit = 300) {
  const pages = [];
  let after = null;
  for (let seen = 0; seen < limit;) {
    const data = await gql(token, `
      query($q: String!, $after: String) {
        search(type: ISSUE, query: $q, first: ${SEARCH_PAGE}, after: $after) {
          pageInfo { hasNextPage endCursor }
          nodes { ... on PullRequest { id } }
        }
      }`, { q: query, after }, { first: true }); // the next page and its details wait on this one
    const ids = data.search.nodes.map(n => n?.id).filter(Boolean);
    seen += ids.length;
    const page = load(ids);
    page.catch(() => {}); // see prLoader
    pages.push(page);
    if (!data.search.pageInfo.hasNextPage) break;
    after = data.search.pageInfo.endCursor;
  }
  return (await Promise.all(pages)).flat();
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

/**
 * Search queries by name: requested / reviewed (for a reviewer), team, or all open PRs. Repeated org: and
 * team-review-requested: qualifiers are OR'ed by GitHub, so several orgs / teams still take one query each.
 */
function buildQueries(reviewer, orgs, teams) {
  const base = `${orgs.map(o => `org:${o}`).join(' ')} is:pr is:open draft:false archived:false`;
  const q = {};
  if (reviewer) {
    q.requested = `${base} user-review-requested:${reviewer}`;
    q.reviewed = `${base} reviewed-by:${reviewer} -author:${reviewer}`;
  }
  if (teams.length) q.team = `${base} ${teams.map(t => `team-review-requested:${t}`).join(' ')}`;
  if (!reviewer && !teams.length) q.all = base;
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
 * Open, non-draft PRs in the orgs, with upstream issue + milestone and (with a reviewer) review state.
 * Each PR gets pr.org ("harvester" | "longhorn").
 * orgs:     ["harvester", "longhorn"] (see ORGS).
 * reviewer: GitHub login; PRs requesting their review or already reviewed by them.
 * teams:    ["org/slug", …] — also PRs requesting these teams' review (needs read:org). Tagged pr.viaTeam.
 * cache:    issue cache used without a token (see upstream.js).
 */
export async function listPRs(token, { orgs = ['harvester'], reviewer, teams = [], cache } = {}) {
  await Promise.all(teams.map(t => assertTeamVisible(token, t)));
  const byUrl = new Map();
  const sets = {};
  // The searches are independent, so run them together; each one's pages stay sequential (cursor), and
  // gql() keeps all requests within GQL_CONCURRENCY. Merged in query order, as when they ran one by one.
  const queries = Object.entries(buildQueries(reviewer, orgs, teams));
  const load = token && prLoader(token);
  const results = await Promise.all(queries.map(([, q]) => token ? searchGql(token, q, load) : searchRest(q)));
  queries.forEach(([name], i) => {
    sets[name] = new Set(results[i].map(p => p.url));
    for (const pr of results[i]) byUrl.set(pr.url, pr);
  });
  const prs = [...byUrl.values()];
  if (reviewer) {
    await markReviews(token, prs, reviewer, sets, teams);
    // Only a team was asked (not you personally): sorted after personal requests.
    if (teams.length) for (const pr of prs) pr.viaTeam = sets.team.has(pr.url) && !sets.requested.has(pr.url);
  }
  finishReviewData(prs);
  for (const pr of prs) pr.org = orgOf(pr.repository.nameWithOwner);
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
  pr.org = orgOf(pr.repository.nameWithOwner);
  return (await attachUpstream(token, [pr], cache))[0];
}
