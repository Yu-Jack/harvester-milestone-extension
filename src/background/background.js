// Answers the content script's lookups (PR → upstream issue, issue → PRs) with a short in-memory cache,
// refreshes the popup's last result in the background every AUTO_FETCH_MINUTES (if on in Options), and checks
// for a newer version of the extension every UPDATE_CHECK_HOURS.

import { AUTO_FETCH_MINUTES, UPDATE_CHECK_HOURS, getIssuePRs, getPR, latestVersion, listPRs, newerVersion, rate } from '../lib/index.js';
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

/** The alarm exists only while background refresh is on (Options). */
async function syncAlarm() {
  const { autoFetch: on } = await getSettings(['autoFetch']);
  const a = await chrome.alarms.get(ALARM);
  if (!on) { if (a) await chrome.alarms.clear(ALARM); return; }
  // Re-creating an alarm resets its timer, so only create it when missing (the worker starts often).
  if (!a || a.periodInMinutes !== AUTO_FETCH_MINUTES) chrome.alarms.create(ALARM, { periodInMinutes: AUTO_FETCH_MINUTES });
}
syncAlarm();
chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && 'autoFetch' in ch) syncAlarm(); });

/**
 * Re-fetch what the popup last showed (same orgs / reviewer / teams). Skipped when turned off in Options, without
 * a token (REST: 60/hour), or when there's nothing to refresh yet.
 */
async function autoFetch() {
  const { token, last, autoFetch: on } = await getSettings(['token', 'last', 'autoFetch']);
  if (!on || !token || !last) return;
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

// ---------- update check ----------
// Loaded unpacked, Chrome never updates the extension; tell users when main has a newer manifest version.

const UPDATE_ALARM = 'updateCheck';
const CURRENT = chrome.runtime.getManifest().version;

/** "↑" on the toolbar icon while a newer version is out. */
async function paintUpdateBadge() {
  const { update } = await getSettings(['update']);
  const newer = newerVersion(update, CURRENT);
  await chrome.action.setBadgeText({ text: newer ? '↑' : '' });
  if (newer) {
    await chrome.action.setBadgeBackgroundColor({ color: '#1f883d' });
    await chrome.action.setTitle({ title: `Upstream milestone — update available: v${newer}` });
  } else {
    await chrome.action.setTitle({ title: 'Upstream milestone' });
  }
}

/** Ask GitHub for the latest version (skipped if checked within UPDATE_CHECK_HOURS, unless forced). */
async function checkForUpdate({ force = false } = {}) {
  const { token, update } = await getSettings(['token', 'update']);
  if (!force && update?.checkedAt && Date.now() - update.checkedAt < UPDATE_CHECK_HOURS * 3600 * 1000) return;
  try {
    await saveSettings({ update: { latest: await latestVersion(token), checkedAt: Date.now() } });
  } catch (e) {
    console.warn('update check failed:', e.message); // offline / rate limited: the next alarm retries
  }
  await paintUpdateBadge();
}

chrome.alarms.get(UPDATE_ALARM).then(a => {
  if (!a) chrome.alarms.create(UPDATE_ALARM, { periodInMinutes: UPDATE_CHECK_HOURS * 60 });
});
// Installed or reloaded (e.g. after git pull): check right away, so a stale badge goes away.
chrome.runtime.onInstalled.addListener(() => checkForUpdate({ force: true }));
paintUpdateBadge();
checkForUpdate();

chrome.alarms.onAlarm.addListener(a => {
  if (a.name === ALARM) return autoFetch();
  if (a.name === UPDATE_ALARM) return checkForUpdate({ force: true });
});
