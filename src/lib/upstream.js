// PR → upstream issue (and its milestone).

import { GQL_CONCURRENCY, ISSUE_TTL } from './config.js';
import { gql, rest, restIssue } from './github.js';
import { candidateRefs, uniqRefs } from './refs.js';
import { pool, refKey } from './util.js';

const isEpic = issue => /^\s*\[epic\]/i.test(issue.title);

/** GraphQL: resolve many refs in batched queries. Map<refKey, Issue | null> (PRs and unknown refs → null). */
async function resolveRefsGql(token, refs) {
  const map = new Map();
  const CHUNK = 40;
  const chunks = [];
  for (let i = 0; i < refs.length; i += CHUNK) chunks.push(refs.slice(i, i + CHUNK));
  await pool(chunks, GQL_CONCURRENCY, async part => {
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
    try { data = await gql(token, `query { ${q} }`); } catch (err) {
      if (err.rateLimited) throw err; // don't hide a rate limit as "no upstream issue"
      data = {};
    }
    part.forEach((r, j) => {
      const node = data?.[`r${j}`]?.issueOrPullRequest;
      map.set(refKey(r.repo, r.number), node?.__typename === 'Issue' ? node : null);
    });
  });
  return map;
}

/** REST: one request per ref, cached in `cache` (Map<refKey, {at, issue}>) which the caller may persist. */
async function resolveRefRest(ref, cache) {
  const key = refKey(ref.repo, ref.number);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ISSUE_TTL) return hit.issue;
  const issue = restIssue(await rest(undefined, `/repos/${ref.repo}/issues/${ref.number}`));
  cache.set(key, { at: Date.now(), issue });
  return issue;
}

/** Without a token every lookup costs a request, so stop at the first non-Epic issue. */
async function findIssuesRest(prs, cache) {
  await pool(prs, 6, async pr => {
    pr.issues = [];
    for (const ref of candidateRefs(pr).slice(0, 4)) {
      const issue = await resolveRefRest(ref, cache);
      if (!issue) continue;
      pr.issues.push(issue);
      if (!isEpic(issue)) break;
    }
  });
}

/** With a token: linked (closing) issues if any, else body refs resolved in one batch. */
async function findIssuesGql(token, prs) {
  const pending = new Map(); // pr → refs
  for (const pr of prs) {
    const closing = pr.closingIssuesReferences?.nodes || [];
    if (closing.length) pr.issues = closing;
    else pending.set(pr, candidateRefs(pr));
  }
  if (!pending.size) return;
  const resolved = await resolveRefsGql(token, uniqRefs([...pending.values()].flat()));
  for (const [pr, refs] of pending) pr.issues = refs.map(r => resolved.get(refKey(r.repo, r.number))).filter(Boolean);
}

/**
 * Sets on each PR: issues (all referenced issues), upstream (primary = first non-Epic issue) and
 * upstreamMilestone. Drops the raw body / closing refs afterwards.
 */
export async function attachUpstream(token, prs, cache = new Map()) {
  if (token) await findIssuesGql(token, prs);
  else await findIssuesRest(prs, cache);
  for (const pr of prs) {
    pr.upstream = pr.issues.find(i => !isEpic(i)) || pr.issues[0] || null;
    pr.upstreamMilestone = pr.upstream?.milestone?.title || null;
    delete pr.body;
    delete pr.closingIssuesReferences;
  }
  return prs;
}
