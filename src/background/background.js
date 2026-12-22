// Answers the content script's lookups (PR → upstream issue, issue → PRs) with a short in-memory cache,
// and refreshes the popup's last result in the background every AUTO_FETCH_MINUTES.

import { AUTO_FETCH_MINUTES, getIssuePRs, getPR, listPRs, rate } from '../lib/index.js';
import { getSettings, loadIssueCache, saveIssueCache, saveSettings } from '../shared/storage.js';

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
  const { token, targets } = await getSettings(['token', 'targets']);
  const target = targets[msg.owner.toLowerCase()] || '';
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

// ---------- background refresh ----------

const ALARM = 'autoFetch';

// Re-creating an alarm resets its timer, so only create it when missing (the worker starts often).
chrome.alarms.get(ALARM).then(a => {
  if (!a || a.periodInMinutes !== AUTO_FETCH_MINUTES) chrome.alarms.create(ALARM, { periodInMinutes: AUTO_FETCH_MINUTES });
});

/**
 * Re-fetch what the popup last showed (same orgs / reviewer / teams). Skipped without a token (REST: 60/hour)
 * or when there's nothing to refresh yet.
 */
async function autoFetch() {
  const { token, last } = await getSettings(['token', 'last']);
  if (!token || !last) return;
  const { reviewer, orgs, teams } = last;
  try {
    const prs = await listPRs(token, { orgs, reviewer, teams, warm: last.prs });
    // The popup may have fetched something else meanwhile; don't overwrite a newer result.
    const { last: now } = await getSettings(['last']);
    if (now && now.at > last.at) return;
    await saveSettings({ last: { prs, reviewer, orgs, teams, at: new Date().toISOString(), rate: { ...rate }, auto: true } });
  } catch (e) {
    console.warn('auto fetch failed:', e.message); // keep the previous result; the next alarm retries
  }
}

chrome.alarms.onAlarm.addListener(a => { if (a.name === ALARM) return autoFetch(); });
