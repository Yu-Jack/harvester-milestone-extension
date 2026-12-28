// Client-side PR search and highlighting helpers.

/**
 * Parse a search string into typed tokens (all tokens must match — AND semantics).
 * Supports:
 *   @user / author:user  — match PR author login
 *   repo:name            — match repository nameWithOwner
 *   #123                 — match PR number or linked/upstream issue number
 *   keyword              — match title, author, repo, PR/issue number, or upstream milestone/title
 */
export function parseSearchQuery(raw) {
  const parts = String(raw || '').trim().split(/\s+/).filter(Boolean);
  const tokens = [];
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower.startsWith('author:') && lower.length > 7) {
      tokens.push({ type: 'author', value: lower.slice(7).replace(/^@/, '') });
    } else if (lower.startsWith('@') && lower.length > 1) {
      tokens.push({ type: 'author', value: lower.slice(1) });
    } else if (lower.startsWith('repo:') && lower.length > 5) {
      tokens.push({ type: 'repo', value: lower.slice(5) });
    } else if (/^#\d+$/.test(lower)) {
      tokens.push({ type: 'number', value: lower.slice(1) });
    } else {
      tokens.push({ type: 'text', value: lower });
    }
  }
  return tokens;
}

function matchToken(pr, token) {
  const author = (pr.author?.login || '').toLowerCase();
  const repo = (pr.repository?.nameWithOwner || '').toLowerCase();
  const num = String(pr.number ?? '');
  const upNum = pr.upstream?.number != null ? String(pr.upstream.number) : '';

  if (token.type === 'author') {
    return author.includes(token.value);
  }
  if (token.type === 'repo') {
    return repo.includes(token.value);
  }
  if (token.type === 'number') {
    if (num === token.value || upNum === token.value) return true;
    return Boolean(pr.issues?.some(i => String(i.number) === token.value));
  }
  const v = token.value;
  return (
    (pr.title || '').toLowerCase().includes(v) ||
    author.includes(v) ||
    repo.includes(v) ||
    num.includes(v) ||
    (pr.upstreamMilestone || '').toLowerCase().includes(v) ||
    (pr.upstream?.title || '').toLowerCase().includes(v) ||
    upNum.includes(v)
  );
}

/** True when `pr` satisfies every token in `queryOrTokens`. */
export function matchPR(pr, queryOrTokens) {
  const tokens = Array.isArray(queryOrTokens) ? queryOrTokens : parseSearchQuery(queryOrTokens);
  if (!tokens.length) return true;
  return tokens.every(t => matchToken(pr, t));
}

/** Terms to highlight for a given field ('title' | 'author'). */
export function highlightTerms(tokens, field) {
  if (!tokens?.length) return [];
  const terms = [];
  for (const t of tokens) {
    if (field === 'title' && t.type === 'text') terms.push(t.value);
    else if (field === 'author' && (t.type === 'author' || t.type === 'text')) terms.push(t.value);
  }
  return [...new Set(terms.filter(Boolean))];
}
