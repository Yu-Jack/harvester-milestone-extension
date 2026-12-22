// GitHub API clients. GraphQL needs a token; REST works without one (60 requests/hour).

import { GQL_CONCURRENCY } from './config.js';
import { limiter } from './util.js';

const API = 'https://api.github.com';

/** Core REST rate limit seen on the last response (search has its own quota). */
export const rate = { remaining: null, limit: null, reset: null };

const hhmm = ms => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

const sleep = ms => new Promise(r => setTimeout(r, ms));

function rateLimitError(message) {
  return Object.assign(new Error(message), { rateLimited: true });
}

/** Every GraphQL request goes through this, so all callers together stay within GQL_CONCURRENCY. */
const gqlSlot = limiter(GQL_CONCURRENCY);

/**
 * POST a GraphQL query (queued behind GQL_CONCURRENCY; `first` jumps the queue). On a secondary rate limit with a short Retry-After,
 * waits and retries once; otherwise throws an Error with `rateLimited: true` so batch callers don't swallow it.
 */
export const gql = (token, query, variables = {}, { first = false } = {}) =>
  gqlSlot(() => postGql(token, query, variables), { first });

// The retry stays inside the slot it already holds (re-queuing could deadlock when every slot retries).
async function postGql(token, query, variables, retried = false) {
  const res = await fetch(`${API}/graphql`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const h = k => res.headers.get(k);
  if (res.status === 401) throw new Error('GitHub token is invalid or expired. Update it in Options.');
  if (res.status === 403 || res.status === 429) {
    if (h('x-ratelimit-remaining') === '0') {
      throw rateLimitError(`GitHub GraphQL rate limit reached. Resets at ${hhmm(+h('x-ratelimit-reset') * 1000)}.`);
    }
    const wait = +(h('retry-after') ?? NaN) * 1000;
    if (!retried && wait >= 0 && wait <= 60_000) {
      await sleep(wait);
      return postGql(token, query, variables, true);
    }
    throw rateLimitError('GitHub secondary rate limit hit (too many requests at once). Try again in a minute.');
  }
  const json = await res.json();
  if (json.errors?.some(e => e.type === 'RATE_LIMITED')) {
    const reset = h('x-ratelimit-reset');
    throw rateLimitError(`GitHub GraphQL rate limit reached. Resets at ${reset ? hhmm(+reset * 1000) : 'later'}.`);
  }
  if (json.errors?.length && !json.data) throw new Error(json.errors.map(e => e.message).join('; '));
  return json.data;
}

/** GET `path`; returns null on 404. Throws readable errors for auth and rate limits. */
export async function rest(token, path) {
  const headers = { Accept: 'application/vnd.github+json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API}${path}`, { headers });
  const h = k => res.headers.get(k);
  if (!path.startsWith('/search/') && h('x-ratelimit-remaining') != null) {
    rate.remaining = +h('x-ratelimit-remaining');
    rate.limit = +h('x-ratelimit-limit');
    rate.reset = +h('x-ratelimit-reset') * 1000;
  }
  if (res.status === 404) return null;
  if (res.status === 401) throw new Error('GitHub token is invalid or expired. Update or clear it in Options.');
  if (res.status === 403 || res.status === 429) {
    const reset = h('x-ratelimit-reset') ? hhmm(+h('x-ratelimit-reset') * 1000) : 'later';
    throw new Error(`GitHub API rate limit reached${token ? '' : ' (60/hour without a token)'}. Resets at ${reset}.` +
      (token ? '' : ' Adding a token in Options raises it to 5000/hour.'));
  }
  if (!res.ok) throw new Error(`GitHub API ${res.status} for ${path}`);
  return res.json();
}

// ---------- REST → GraphQL-shaped objects, so the rest of the code handles one shape ----------

const repoOf = item => item.repository_url ? item.repository_url.split('/repos/')[1] : item.base.repo.full_name;

/** A REST pull / search item as a PR node (no review data — REST search doesn't return it). */
export function restPR(p) {
  return {
    number: p.number, title: p.title, url: p.html_url, isDraft: !!p.draft,
    createdAt: p.created_at, updatedAt: p.updated_at, body: p.body || '',
    author: { login: p.user?.login, __typename: p.user?.type === 'Bot' ? 'Bot' : 'User' },
    // Only the pulls endpoint has the repo; search items don't (unknown → bare #N stays in the PR's repo).
    repository: { nameWithOwner: repoOf(p), ...(p.base?.repo && { hasIssuesEnabled: p.base.repo.has_issues }) },
    milestone: p.milestone ? { title: p.milestone.title } : null,
    closingIssuesReferences: { nodes: [] },
  };
}

/** A REST issue as an Issue node; null for pull requests. */
export function restIssue(i) {
  if (!i || i.pull_request) return null;
  return {
    number: i.number, title: i.title, url: i.html_url, state: i.state.toUpperCase(),
    repository: { nameWithOwner: repoOf(i) },
    milestone: i.milestone ? { title: i.milestone.title } : null,
  };
}

/** A REST search item for a PR, with its state: OPEN | DRAFT | MERGED | CLOSED. */
export function restSearchPR(i) {
  return {
    number: i.number, title: i.title, url: i.html_url, body: i.body || '',
    state: i.pull_request?.merged_at ? 'MERGED' : i.state === 'open' ? (i.draft ? 'DRAFT' : 'OPEN') : 'CLOSED',
    repository: { nameWithOwner: repoOf(i) },
    author: { login: i.user?.login },
  };
}
