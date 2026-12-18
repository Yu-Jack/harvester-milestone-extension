import { getPR, getIssuePRs } from './core.js';
import { loadCache, saveCache } from './cache.js';

// Per-PR cache so moving between PR tabs doesn't refetch every time.
const cache = new Map();
const TTL = 5 * 60 * 1000;

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type !== 'getPR' && msg.type !== 'getIssue') return;
  (async () => {
    const { token, target } = await chrome.storage.local.get(['token', 'target']);
    const key = `${msg.type}:${msg.owner}/${msg.repo}#${msg.number}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL && !msg.force) return sendResponse({ pr: hit.pr, target });
    try {
      let pr;
      if (msg.type === 'getIssue') pr = await getIssuePRs(token, msg.owner, msg.repo, msg.number);
      else {
        const issueCache = await loadCache();
        try { pr = await getPR(token, msg.owner, msg.repo, msg.number, { cache: issueCache }); }
        finally { await saveCache(issueCache); }
      }
      cache.set(key, { pr, at: Date.now() });
      sendResponse({ pr, target });
    } catch (e) {
      sendResponse({ error: e.message });
    }
  })();
  return true; // async response
});
