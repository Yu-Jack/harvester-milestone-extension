// Listing PRs to review, and loading a single PR.

import { orgOf } from './config.js';
import { gql, rest, restPR } from './github.js';
import { markReviews, summarizeReviewers } from './reviews.js';
import { attachUpstream, findIssuesGql, refResolver } from './upstream.js';

const PR_FIELDS = `
  id number title url isDraft createdAt updatedAt body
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
const DETAIL_BATCH = 10; // PRs per nodes(ids:) query; small batches in parallel beat big ones (~1.5s vs ~2.5s for 25)

/**
 * Loads full PR_FIELDS by node id in batches, once per id across all searches of a run, and resolves each
 * batch's upstream issues as soon as it arrives (so that doesn't wait for the slowest batch).
 * load(ids) → Promise<PR[]> in the given order (ids GitHub can't resolve are dropped). onLoaded(ids) after each batch.
 */
function prLoader(token, resolve, onLoaded = () => {}) {
  const byId = new Map(); // id → Promise<PR | null>
  return ids => {
    const fresh = [...new Set(ids)].filter(id => !byId.has(id));
    for (let i = 0; i < fresh.length; i += DETAIL_BATCH) {
      const part = fresh.slice(i, i + DETAIL_BATCH);
      const batch = gql(token, `
        query($ids: [ID!]!) { nodes(ids: $ids) { ... on PullRequest { ${PR_FIELDS} } } }`, { ids: part })
        .then(async d => {
          await findIssuesGql(token, d.nodes.filter(n => n?.number), resolve);
          onLoaded(part);
          return d.nodes;
        });
      // Awaited later via Promise.all; this only stops an early failure from counting as unhandled meanwhile.
      batch.catch(() => {});
      part.forEach((id, j) => byId.set(id, batch.then(nodes => nodes[j]?.number ? nodes[j] : null)));
    }
    return Promise.all(ids.map(id => byId.get(id))).then(prs => prs.filter(Boolean));
  };
}

const SEARCH_IDS = `
  query($q: String!, $after: String) {
    search(type: ISSUE, query: $q, first: ${SEARCH_PAGE}, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes { ... on PullRequest { id } }
    }
  }`;

/** GitHub's search cursors are base64("cursor:<offset>"), so every page can be asked for at once. */
const searchCursor = offset => btoa(`cursor:${offset}`);

/**
 * Search for ids only and load their details. All pages up to `limit` are requested at once with computed cursors
 * (pages past the end come back empty and cost little); each page's details start as soon as it arrives. If the
 * first page's cursor isn't in the expected format, falls back to paging one by one.
 * onIds(ids) per page; onSearched() once every page is in (details may still be loading).
 */
async function searchGql(token, query, load, { onIds, onSearched }, limit = 300) {
  const page = after => gql(token, SEARCH_IDS, { q: query, after }, { first: true }).then(d => d.search);
  const idsOf = res => { const ids = res.nodes.map(n => n?.id).filter(Boolean); onIds(ids); return ids; };
  const pageCount = Math.ceil(limit / SEARCH_PAGE);
  const ahead = Array.from({ length: pageCount - 1 }, (_, i) => page(searchCursor((i + 1) * SEARCH_PAGE)));
  ahead.forEach(p => p.catch(() => {})); // unused when the first page is the last one
  const first = await page(null);
  const loads = [load(idsOf(first))];
  if (!first.pageInfo.hasNextPage) onSearched();
  else {
    if (first.pageInfo.endCursor === searchCursor(SEARCH_PAGE)) {
      for (const p of ahead) loads.push(p.then(res => load(idsOf(res))));
      Promise.all(ahead).then(onSearched, () => {});
    } else {
      for (let res = first, seen = first.nodes.length; res.pageInfo.hasNextPage && seen < limit;) {
        res = await page(res.pageInfo.endCursor);
        seen += res.nodes.length;
        loads.push(load(idsOf(res)));
      }
      onSearched();
    }
  }
  loads.forEach(p => p.catch(() => {})); // see prLoader
  return (await Promise.all(loads)).flat();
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

/** One search counts as this many PRs of work in the progress bar (its result size is unknown until it's in). */
const SEARCH_WEIGHT = 20;

/**
 * Progress of one listPRs run, reported as onProgress({ phase, done, total, fraction }):
 *   phase 'search'  — searches still running (done / total = searches; found = PRs seen so far)
 *         'details' — PR details loaded (token), or 'issues' — upstream issues looked up (no token): done / total PRs
 * fraction (0–1) never goes down, though the total grows as search pages come in.
 */
function progressTracker(onProgress, searches, phase) {
  const found = new Set();
  const loaded = new Set();
  let searched = 0;
  let best = 0;
  const emit = () => {
    if (!onProgress) return;
    const done = [...found].filter(k => loaded.has(k)).length;
    best = Math.max(best, (searched * SEARCH_WEIGHT + done) / (searches * SEARCH_WEIGHT + found.size || 1));
    onProgress(searched < searches
      ? { phase: 'search', done: searched, total: searches, found: found.size, fraction: best }
      : { phase, done, total: found.size, fraction: best });
  };
  return {
    found: keys => { keys.forEach(k => found.add(k)); emit(); },
    loaded: keys => { keys.forEach(k => loaded.add(k)); emit(); },
    searchDone: () => { searched++; emit(); },
  };
}

/** Search silently ignores teams the token can't see (and then matches every PR), so check the team first. */
async function assertTeamVisible(token, team) {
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
  // sort: a fixed order, so pages requested in parallel don't overlap or skip (best match isn't guaranteed stable).
  const base = `${orgs.map(o => `org:${o}`).join(' ')} is:pr is:open draft:false archived:false sort:created-desc`;
  const q = {};
  if (reviewer) {
    q.requested = `${base} user-review-requested:${reviewer}`;
    q.reviewed = `${base} reviewed-by:${reviewer} -author:${reviewer}`;
  }
  if (teams.length) q.team = `${base} ${teams.map(t => `team-review-requested:${t}`).join(' ')}`;
  if (!reviewer && !teams.length) q.all = base;
  return q;
}

/**
 * Start loading what the previous result had (its PRs by id, and the issue refs their bodies needed) while the
 * searches run. Most PRs are still there, so their details are in by the time the search lists them; only
 * new ones wait on the search. The result is still exactly what the searches return.
 */
function warmUp(load, resolve, prev) {
  const ids = prev.map(p => p.id).filter(Boolean);
  const refs = prev.flatMap(p => p.refs || []).map(s => {
    const [repo, n] = s.split('#');
    return { repo, number: +n };
  });
  load(ids).catch(() => {}); // failures surface when the search asks for the same ids
  if (refs.length) resolve(refs).catch(() => {});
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
 * warm:     PRs from the previous result of the same query, to start loading early (token only; see warmUp).
 * onProgress: called as the run advances, see progressTracker.
 */
export async function listPRs(token, { orgs = ['harvester'], reviewer, teams = [], cache, warm, onProgress } = {}) {
  if (teams.length && !token) throw new Error('Team requests need a GitHub token with the read:org scope (set it in Options).');
  const byUrl = new Map();
  const sets = {};
  // The searches are independent, so run them together (each one's pages too, see searchGql), and
  // gql() keeps all requests within GQL_CONCURRENCY. Merged in query order, as when they ran one by one.
  const queries = Object.entries(buildQueries(reviewer, orgs, teams));
  const progress = progressTracker(onProgress, queries.length, token ? 'details' : 'issues');
  const resolve = token && refResolver(token);
  const load = token && prLoader(token, resolve, progress.loaded);
  const searches = queries.map(([, q]) => token
    ? searchGql(token, q, load, { onIds: progress.found, onSearched: progress.searchDone })
    : searchRest(q).then(prs => (progress.found(prs.map(p => p.url)), progress.searchDone(), prs)));
  if (token && warm?.length) warmUp(load, resolve, warm);
  // Checked alongside the searches; a failure rejects the whole run before any result is used.
  const [results] = await Promise.all([Promise.all(searches), ...teams.map(t => assertTeamVisible(token, t))]);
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
  return attachUpstream(token, prs, cache, pr => progress.loaded([pr.url]));
}

/** The previous result's PRs if it was for the same query (else null): the `warm` option of listPRs. */
export function warmFrom(last, { orgs, reviewer, teams }) {
  const key = q => JSON.stringify([[...q.orgs].sort(), (q.reviewer || '').toLowerCase(), [...(q.teams || [])].sort()]);
  return last?.prs && key(last) === key({ orgs, reviewer, teams }) ? last.prs : null;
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
