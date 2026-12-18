// Shared logic: find PRs, resolve their upstream issue, read its milestone, group/sort.
// Plain ES module with no dependencies so it can also be imported from Node later.

export const ORG = 'harvester';
const GQL = 'https://api.github.com/graphql';

export function normMs(title) {
  return (title || '').trim().replace(/^v(?=\d)/i, '').toLowerCase();
}

function semver(title) {
  const m = normMs(title).match(/^(\d+)\.(\d+)(?:\.(\d+))?/);
  return m ? [+m[1], +m[2], +(m[3] || 0)] : null;
}

// Descending semver first, then non-version milestones alphabetically.
export function compareMs(a, b) {
  const va = semver(a), vb = semver(b);
  if (va && vb) {
    for (let i = 0; i < 3; i++) if (va[i] !== vb[i]) return vb[i] - va[i];
    return 0;
  }
  if (va) return -1;
  if (vb) return 1;
  return a.localeCompare(b);
}

async function gql(token, query, variables = {}) {
  const res = await fetch(GQL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  if (res.status === 401) throw new Error('GitHub token is invalid or expired. Update it in Options.');
  const json = await res.json();
  if (json.errors?.length && !json.data) throw new Error(json.errors.map(e => e.message).join('; '));
  return json.data;
}

// ---------- REST (works without a token; 60 req/hour unauthenticated) ----------

export const rate = { remaining: null, limit: null, reset: null };

async function rest(token, path) {
  const headers = { Accept: 'application/vnd.github+json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`https://api.github.com${path}`, { headers });
  const h = k => res.headers.get(k);
  if (!path.startsWith('/search/') && h('x-ratelimit-remaining') != null) {
    rate.remaining = +h('x-ratelimit-remaining');
    rate.limit = +h('x-ratelimit-limit');
    rate.reset = +h('x-ratelimit-reset') * 1000;
  }
  if (res.status === 404) return null;
  if (res.status === 401) throw new Error('GitHub token is invalid or expired. Update or clear it in Options.');
  if (res.status === 403 || res.status === 429) {
    const reset = h('x-ratelimit-reset') ? new Date(+h('x-ratelimit-reset') * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) : 'later';
    throw new Error(`GitHub API rate limit reached${token ? '' : ' (60/hour without a token)'}. Resets at ${reset}.` +
      (token ? '' : ' Adding a token in Options raises it to 5000/hour.'));
  }
  if (!res.ok) throw new Error(`GitHub API ${res.status} for ${path}`);
  return res.json();
}

function restPR(p) {
  const repo = p.repository_url ? p.repository_url.split('/repos/')[1] : p.base.repo.full_name;
  return {
    number: p.number, title: p.title, url: p.html_url, isDraft: !!p.draft,
    createdAt: p.created_at, updatedAt: p.updated_at, body: p.body || '',
    author: { login: p.user?.login, __typename: p.user?.type === 'Bot' ? 'Bot' : 'User' },
    repository: { nameWithOwner: repo },
    milestone: p.milestone ? { title: p.milestone.title } : null,
    closingIssuesReferences: { nodes: [] },
  };
}

function restIssue(i) {
  if (!i || i.pull_request) return null;
  return {
    number: i.number, title: i.title, url: i.html_url, state: i.state.toUpperCase(),
    repository: { nameWithOwner: i.repository_url.split('/repos/')[1] },
    milestone: i.milestone ? { title: i.milestone.title } : null,
  };
}

export const ISSUE_TTL = 30 * 60 * 1000;

// cache: Map<"owner/repo#n", {at, issue}> — the caller may persist it between runs.
async function restResolve(token, ref, cache) {
  const key = `${ref.repo.toLowerCase()}#${ref.number}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ISSUE_TTL) return hit.issue;
  const issue = restIssue(await rest(token, `/repos/${ref.repo}/issues/${ref.number}`));
  cache.set(key, { at: Date.now(), issue });
  return issue;
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

const PR_FIELDS = `
  number title url isDraft createdAt updatedAt body
  author { login __typename }
  repository { nameWithOwner }
  milestone { title }
  closingIssuesReferences(first: 10) {
    nodes { number title url state repository { nameWithOwner } milestone { title } }
  }
  headRefOid
  reviews(first: 100) { nodes { state author { login __typename } } }
  latestOpinionatedReviews(first: 50) { nodes { state submittedAt commit { oid } author { login } } }
  timelineItems(itemTypes: [REVIEW_DISMISSED_EVENT], last: 20) {
    nodes { ... on ReviewDismissedEvent { createdAt previousReviewState review { author { login } } } }
  }
`;

// ---------- issue reference parsing ----------

const REF_RE = new RegExp(
  String.raw`https?://github\.com/([\w.-]+)/([\w.-]+)/(?:issues|pull)/(\d+)` + // full URL
  String.raw`|(?<![\w/])([\w.-]+)/([\w.-]+)#(\d+)` +                             // owner/repo#N
  String.raw`|(?<![\w/#&])#(\d+)\b`,                                            // #N
  'g',
);

function extractRefs(text, defaultRepo) {
  const out = [];
  for (const m of text.matchAll(REF_RE)) {
    let repo, num;
    if (m[3]) { repo = `${m[1]}/${m[2]}`; num = +m[3]; }
    else if (m[6]) { repo = `${m[4]}/${m[5]}`; num = +m[6]; }
    else { repo = defaultRepo; num = +m[7]; }
    out.push({ repo, number: num });
  }
  return out;
}

// Text of the "Related Issue(s)" section: from that heading/label to the next heading.
function relatedSection(body) {
  const lines = body.replace(/\r/g, '').split('\n');
  const start = lines.findIndex(l => /related\s+issues?/i.test(l));
  if (start < 0) return '';
  const rest = [lines[start].replace(/^.*?related\s+issues?\s*\(?s?\)?\s*:?/i, '')];
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\s*#{1,6}\s/.test(lines[i])) break;
    rest.push(lines[i]);
  }
  return rest.join('\n');
}

function uniqRefs(refs) {
  const seen = new Set();
  return refs.filter(r => {
    const k = `${r.repo.toLowerCase()}#${r.number}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// Candidate refs in priority order: Related Issue section, then the whole body.
function candidateRefs(pr) {
  const body = pr.body || '';
  const repo = pr.repository.nameWithOwner;
  const self = `${repo.toLowerCase()}#${pr.number}`;
  return uniqRefs([...extractRefs(relatedSection(body), repo), ...extractRefs(body, repo)])
    .filter(r => r.repo.toLowerCase().startsWith(`${ORG}/`))
    .filter(r => `${r.repo.toLowerCase()}#${r.number}` !== self)
    .slice(0, 8);
}

// Batch-resolve refs to issues (PRs and unknown refs come back as null).
async function resolveRefs(token, refs) {
  const map = new Map();
  const CHUNK = 40;
  for (let i = 0; i < refs.length; i += CHUNK) {
    const part = refs.slice(i, i + CHUNK);
    const q = part.map((r, j) => {
      const [owner, name] = r.repo.split('/');
      return `r${j}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) {
        issueOrPullRequest(number: ${r.number}) {
          __typename
          ... on Issue { number title url state repository { nameWithOwner } milestone { title } }
        }
      }`;
    }).join('\n');
    let data;
    try { data = await gql(token, `query { ${q} }`); } catch { data = {}; }
    part.forEach((r, j) => {
      const node = data?.[`r${j}`]?.issueOrPullRequest;
      map.set(`${r.repo.toLowerCase()}#${r.number}`, node?.__typename === 'Issue' ? node : null);
    });
  }
  return map;
}

// Attach `upstream` (primary issue) and `otherIssues` to each PR.
// People who submitted any review (approve / request changes / comment / inline comments), excluding bots and
// the PR author (their replies in review threads are recorded as reviews too). Only available via GraphQL.
// pr.reviewers = [{ login, state }] where state is their latest approve/request-changes/dismissed, else COMMENTED.
const isBotLogin = a => a?.__typename === 'Bot' || /\[bot\]$|-bot$|^copilot/i.test(a?.login || '');
function summarizeReviewers(pr) {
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
  pr.reviewers = [...byUser].map(([login, state]) => ({ login, state }));
  delete pr.reviews;
}

const isEpic = i => /^\s*\[epic\]/i.test(i.title);

async function annotate(token, prs, cache = new Map()) {
  if (!token) {
    // Without a token every lookup costs one request, so stop at the first non-Epic issue.
    await pool(prs, 6, async pr => {
      pr.issues = [];
      for (const ref of candidateRefs(pr).slice(0, 4)) {
        const issue = await restResolve(token, ref, cache);
        if (!issue) continue;
        pr.issues.push(issue);
        if (!isEpic(issue)) break;
      }
      pr.source = pr.issues.length ? 'body' : 'none';
    });
  }
  const pending = [];
  for (const pr of prs) {
    if (pr.issues) continue;
    const closing = pr.closingIssuesReferences?.nodes || [];
    if (closing.length) {
      pr.issues = closing;
      pr.source = 'linked';
    } else {
      pr._refs = candidateRefs(pr);
      pending.push(...pr._refs);
    }
  }
  const resolved = pending.length ? await resolveRefs(token, uniqRefs(pending)) : new Map();
  for (const pr of prs) {
    if (pr._refs) {
      pr.issues = pr._refs.map(r => resolved.get(`${r.repo.toLowerCase()}#${r.number}`)).filter(Boolean);
      pr.source = pr.issues.length ? 'body' : 'none';
      delete pr._refs;
    }
    // Primary = first non-Epic issue; fall back to the first issue.
    pr.upstream = pr.issues.find(i => !isEpic(i)) || pr.issues[0] || null;
    pr.upstreamMilestone = pr.upstream?.milestone?.title || null;
    summarizeReviewers(pr);
    delete pr.body;
    delete pr.closingIssuesReferences;
  }
  return prs;
}

// ---------- public API ----------

async function searchPRs(token, query, limit = 300) {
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

export function isBot(pr) {
  return pr.author?.__typename === 'Bot' || /\[bot\]$|^renovate|^dependabot/i.test(pr.author?.login || '');
}

async function searchPRsRest(token, query, limit = 300) {
  const out = [];
  for (let page = 1; out.length < limit; page++) {
    const data = await rest(token, `/search/issues?q=${encodeURIComponent(query)}&per_page=100&page=${page}`);
    out.push(...data.items.map(restPR));
    if (data.items.length < 100) break;
  }
  return out;
}

// team: "org/slug" (e.g. "harvester/dev") — also include PRs whose review is requested from that team.
// Needs a token that can see the team (read:org); without one GitHub silently ignores the qualifier.
export async function listPRs(token, { reviewer, team, cache } = {}) {
  const base = `org:${ORG} is:pr is:open draft:false archived:false`;
  const queries = {};
  if (reviewer) {
    queries.requested = `${base} user-review-requested:${reviewer}`;
    queries.reviewed = `${base} reviewed-by:${reviewer} -author:${reviewer}`;
  }
  if (team) {
    if (!token) throw new Error('Team requests need a GitHub token with the read:org scope (set it in Options).');
    queries.team = `${base} team-review-requested:${team}`;
    // Search silently ignores teams it can't see, so check the team itself first.
    const [org, slug] = team.split('/');
    let seen = null;
    try {
      const d = await gql(token, `query($org: String!, $slug: String!) { organization(login: $org) { team(slug: $slug) { slug } } }`, { org, slug });
      seen = d?.organization?.team;
    } catch { /* missing scope → treated as not visible */ }
    if (!seen) throw new Error(`Can't see the team "${team}". Check the name, and use a token with the read:org scope.`);
  }
  if (!reviewer && !team) queries.all = base;

  const byUrl = new Map();
  const search = token ? searchPRs : searchPRsRest;
  const sets = {};
  for (const [k, q] of Object.entries(queries)) {
    const found = await search(token, q);
    sets[k] = new Set(found.map(p => p.url));
    for (const pr of found) byUrl.set(pr.url, pr);
  }
  const prs = [...byUrl.values()];
  if (reviewer) {
    await markReviews(token, prs, reviewer, sets.requested, sets.reviewed);
    // Only the team was asked (not you personally): sorted after personal requests.
    if (team) for (const pr of prs) pr.viaTeam = sets.team.has(pr.url) && !sets.requested.has(pr.url);
  }
  for (const pr of prs) { delete pr.latestOpinionatedReviews; delete pr.timelineItems; delete pr.headRefOid; }
  return annotate(token, prs, cache);
}

// Only approve / request-changes count as "reviewed"; comment-only reviews don't.
const OPINION = new Set(['APPROVED', 'CHANGES_REQUESTED']);

// pr.myReview = { state, updated, dismissed, reReview, tier, done }
//   state:     'APPROVED' | 'CHANGES_REQUESTED' | null — the reviewer's latest approve / request-changes review
//   updated:   new commits since that review (head commit differs from the reviewed commit)
//   dismissed: 'APPROVED' | 'CHANGES_REQUESTED' | 'REVIEW' (REST: kind unknown) | null — review dismissed, no newer one
//   reReview:  reviewed before and review requested again
//   tier:      0 = author is waiting on you (changes requested + updated, or review dismissed)
//              1 = to review (new requests, re-review requests)
//              2 = done (approved, or changes requested with no update) → sorted last, dimmed
async function markReviews(token, prs, reviewer, requestedSet, reviewedSet) {
  const me = reviewer.toLowerCase();
  const isMe = login => login?.toLowerCase() === me;
  for (const pr of prs) {
    const r = pr.myReview = {
      state: null, updated: false, dismissed: null,
      requested: requestedSet.has(pr.url), reviewedBefore: reviewedSet.has(pr.url),
    };
    if (!pr.latestOpinionatedReviews) continue; // REST: filled in below
    const mine = pr.latestOpinionatedReviews.nodes.find(x => isMe(x.author?.login));
    if (mine && OPINION.has(mine.state)) {
      r.state = mine.state;
      r.updated = !!mine.commit?.oid && mine.commit.oid !== pr.headRefOid;
    } else {
      // latestOpinionatedReviews skips dismissed reviews; the timeline keeps what was dismissed.
      const ev = (pr.timelineItems?.nodes || []).filter(e => isMe(e.review?.author?.login)).at(-1);
      if (ev) r.dismissed = ev.previousReviewState || 'REVIEW';
    }
  }
  if (!token) {
    // REST search has no review data: fetch reviews only for PRs the reviewer has reviewed.
    await pool(prs.filter(p => p.myReview.reviewedBefore), 4, async pr => {
      const r = pr.myReview;
      const [owner, name] = pr.repository.nameWithOwner.split('/');
      const reviews = await rest(token, `/repos/${owner}/${name}/pulls/${pr.number}/reviews?per_page=100`) || [];
      const last = reviews.filter(x => isMe(x.user?.login) && (OPINION.has(x.state) || x.state === 'DISMISSED')).at(-1);
      if (!last) return;
      if (last.state === 'DISMISSED') { r.dismissed = 'REVIEW'; return; }
      r.state = last.state;
      if (r.state === 'CHANGES_REQUESTED') { // only this state needs "updated" (one more request)
        const full = await rest(token, `/repos/${owner}/${name}/pulls/${pr.number}`);
        r.updated = !!full && full.head.sha !== last.commit_id;
      }
    });
  }
  for (const pr of prs) {
    const r = pr.myReview;
    r.reReview = r.requested && r.reviewedBefore;
    if (r.dismissed) r.updated = true; // stale reviews are dismissed by new pushes
    r.tier = (r.state === 'CHANGES_REQUESTED' && r.updated) || r.dismissed ? 0
      : r.state && !r.requested ? 2 : 1;
    r.done = r.tier === 2;
    delete r.requested;
    delete r.reviewedBefore;
  }
}

export async function getPR(token, owner, name, number, { cache } = {}) {
  if (!token) {
    const p = await rest(token, `/repos/${owner}/${name}/pulls/${number}`);
    if (!p) throw new Error('PR not found');
    return (await annotate(token, [restPR(p)], cache))[0];
  }
  const data = await gql(token, `
    query($owner: String!, $name: String!, $n: Int!) {
      repository(owner: $owner, name: $name) { pullRequest(number: $n) { ${PR_FIELDS} } }
    }`, { owner, name, n: number });
  const pr = data.repository?.pullRequest;
  if (!pr) throw new Error('PR not found');
  return (await annotate(token, [pr]))[0];
}

// Returns { target: {title, prs}, others: [{title, prs}], none: {title, prs} }
export function groupPRs(prs, targetMs) {
  const t = normMs(targetMs);
  const groups = new Map();
  const none = [];
  let targetTitle = targetMs;
  for (const pr of prs) {
    const ms = pr.upstreamMilestone;
    if (!ms) { none.push(pr); continue; }
    if (normMs(ms) === t) targetTitle = ms;
    const key = normMs(ms);
    if (!groups.has(key)) groups.set(key, { title: ms, prs: [] });
    groups.get(key).prs.push(pr);
  }
  // PRs already reviewed (and not re-requested) go last; otherwise most recently updated first.
  const tier = p => p.myReview?.tier ?? 1;
  // tier (waiting on you → to review → done), then personal requests before team-only ones, then newest.
  const byUpdated = (a, b) => (tier(a) - tier(b)) || (!!a.viaTeam - !!b.viaTeam) || b.updatedAt.localeCompare(a.updatedAt);
  for (const g of groups.values()) g.prs.sort(byUpdated);
  none.sort(byUpdated);
  const target = groups.get(t) || { title: targetTitle, prs: [] };
  groups.delete(t);
  const others = [...groups.values()].sort((a, b) => compareMs(a.title, b.title));
  return { target, others, none: { title: 'No milestone yet', prs: none } };
}

// ---------- reverse direction: issue → PRs ----------

// Does this PR name the issue as its upstream? (Related Issue section, or the body if it has no such section.)
function namesIssue(pr, issueKey) {
  const body = pr.body || '';
  const repo = pr.repository.nameWithOwner;
  const sec = relatedSection(body);
  const refs = extractRefs(sec || body, repo);
  return refs.some(r => `${r.repo.toLowerCase()}#${r.number}` === issueKey);
}

const STATE_ORDER = { OPEN: 0, DRAFT: 1, MERGED: 2, CLOSED: 3 };

// Returns { fixes: [pr], mentions: [pr] }; pr = {number,title,url,state:'OPEN'|'DRAFT'|'MERGED'|'CLOSED',repository,author}
// Uses code search over PR bodies (works with any token, and without one it uses the separate search quota).
export async function getIssuePRs(token, owner, name, number) {
  const issueKey = `${owner}/${name}#${number}`.toLowerCase();
  const q = `org:${ORG} is:pr ${number} in:body`;
  let prs;
  if (token) {
    const data = await gql(token, `
      query($q: String!) {
        search(type: ISSUE, query: $q, first: 100) {
          nodes { ... on PullRequest { number title url state isDraft body repository { nameWithOwner } author { login } } }
        }
      }`, { q });
    prs = data.search.nodes.filter(n => n?.number)
      .map(p => ({ ...p, state: p.state === 'OPEN' && p.isDraft ? 'DRAFT' : p.state }));
  } else {
    const data = await rest(token, `/search/issues?q=${encodeURIComponent(q)}&per_page=100`);
    prs = data.items.map(i => ({
      number: i.number, title: i.title, url: i.html_url, body: i.body || '',
      state: i.pull_request?.merged_at ? 'MERGED' : i.state === 'open' ? (i.draft ? 'DRAFT' : 'OPEN') : 'CLOSED',
      repository: { nameWithOwner: i.repository_url.split('/repos/')[1] },
      author: { login: i.user?.login },
    }));
  }
  const refsIssue = p => extractRefs(p.body || '', p.repository.nameWithOwner)
    .some(r => `${r.repo.toLowerCase()}#${r.number}` === issueKey);
  const all = prs
    .filter(refsIssue) // drop hits where the number is just some other number in the text
    .map(p => { const fix = namesIssue(p, issueKey); const { body, ...rest } = p; return { ...rest, fix }; })
    .sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || b.number - a.number);
  return { fixes: all.filter(p => p.fix), mentions: all.filter(p => !p.fix) };
}
