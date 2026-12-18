// Answers the content script's lookups (PR → upstream issue, issue → PRs) with a short in-memory cache.

import { getIssuePRs, getPR } from '../lib/index.js';
import { getSettings, loadIssueCache, saveIssueCache } from '../shared/storage.js';

const TTL = 5 * 60 * 1000; // per page; the worker is often stopped sooner, which also clears it
const cache = new Map();

async function lookupPR(token, { owner, repo, number }) {
  const issueCache = await loadIssueCache();
  try { return await getPR(token, owner, repo, number, { cache: issueCache }); }
  finally { await saveIssueCache(issueCache); }
}

const HANDLERS = {
  getPR: lookupPR,
  getIssue: (token, { owner, repo, number }) => getIssuePRs(token, owner, repo, number),
};

async function handle(msg) {
  const { token, target } = await getSettings(['token', 'target']);
  const key = `${msg.type}:${msg.owner}/${msg.repo}#${msg.number}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL && !msg.force) return { pr: hit.pr, target };
  try {
    const pr = await HANDLERS[msg.type](token, msg);
    cache.set(key, { pr, at: Date.now() });
    return { pr, target };
  } catch (e) {
    return { error: e.message };
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!HANDLERS[msg.type]) return;
  handle(msg).then(sendResponse);
  return true; // async response
});
