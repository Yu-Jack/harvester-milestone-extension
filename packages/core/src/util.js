// Small helpers with no dependencies.

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Run `fn` over `items` with at most `n` in flight. */
export async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

/**
 * A function that runs async jobs with at most `n` in flight (shared across callers): limit(() => job()).
 * limit(fn, { first: true }) queues ahead of the waiting jobs (for requests other work depends on).
 */
export function limiter(n) {
  let active = 0;
  const queue = [];
  const next = () => { if (active < n && queue.length) { active++; queue.shift()(); } };
  return async (fn, { first = false } = {}) => {
    await new Promise(resolve => { first ? queue.unshift(resolve) : queue.push(resolve); next(); });
    try { return await fn(); } finally { active--; next(); }
  };
}

/** Bot-authored PR (renovate, dependabot, …). */
export function isBot(pr) {
  return pr.author?.__typename === 'Bot' || /\[bot\]$|^renovate|^dependabot/i.test(pr.author?.login || '');
}

/** Case-insensitive key for an issue/PR reference: "owner/repo#123". */
export const refKey = (repo, number) => `${repo.toLowerCase()}#${number}`;
