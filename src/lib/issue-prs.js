// Issue → PRs that reference it (for the issue-page badge).

import { ORG } from './config.js';
import { gql, rest, restSearchPR } from './github.js';
import { namesIssue, referencesIssue } from './refs.js';
import { refKey } from './util.js';

const STATE_ORDER = { OPEN: 0, DRAFT: 1, MERGED: 2, CLOSED: 3 };

async function searchBodies(token, q) {
  if (!token) return (await rest(undefined, `/search/issues?q=${encodeURIComponent(q)}&per_page=100`)).items.map(restSearchPR);
  const data = await gql(token, `
    query($q: String!) {
      search(type: ISSUE, query: $q, first: 100) {
        nodes { ... on PullRequest { number title url state isDraft body repository { nameWithOwner } author { login } } }
      }
    }`, { q });
  return data.search.nodes.filter(n => n?.number)
    .map(p => ({ ...p, state: p.state === 'OPEN' && p.isDraft ? 'DRAFT' : p.state }));
}

/**
 * { fixes, mentions }: PRs whose body references the issue, split by whether the issue is their upstream
 * (fixes) or only mentioned. Each: { number, title, url, state: OPEN|DRAFT|MERGED|CLOSED, repository, author }.
 * Uses search over PR bodies — works with any token, and without one it uses the separate search quota.
 */
export async function getIssuePRs(token, owner, name, number) {
  const issueKey = refKey(`${owner}/${name}`, number);
  const prs = await searchBodies(token, `org:${ORG} is:pr ${number} in:body`);
  const all = prs
    .filter(p => referencesIssue(p, issueKey)) // drop hits where the number is just some other number
    .map(p => { const fix = namesIssue(p, issueKey); const { body, ...rest } = p; return { ...rest, fix }; })
    .sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || b.number - a.number);
  return { fixes: all.filter(p => p.fix), mentions: all.filter(p => !p.fix) };
}
