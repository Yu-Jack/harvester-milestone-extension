// Org-wide settings shared by every part of the extension.

/**
 * Supported orgs. mainRepo: where the org's issues and milestones live (shown without a repo prefix). Most
 * sub-repos have issues turned off, so a bare "#N" in their PRs means mainRepo#N (see refs.js).
 */
export const ORGS = {
  harvester: { label: 'Harvester', mainRepo: 'harvester/harvester' },
  longhorn: { label: 'Longhorn', mainRepo: 'longhorn/longhorn' },
};
export const ORG_IDS = Object.keys(ORGS);
/** "longhorn/longhorn-ui" → "longhorn". */
export const orgOf = repo => repo.split('/')[0].toLowerCase();
/** Main repo for an org or any of its repos. */
export const mainRepoOf = orgOrRepo => ORGS[orgOf(orgOrRepo)]?.mainRepo;
export const orgLabel = org => ORGS[org]?.label || org;
/** How long resolved issues stay in the persisted cache (only used without a token). */
export const ISSUE_TTL = 30 * 60 * 1000;
/**
 * Max GraphQL requests in flight at once, across a whole run. GitHub's secondary limit is 100 concurrent requests;
 * small batches with many in flight are what keeps a refresh fast (latency grows with nodes per query).
 */
export const GQL_CONCURRENCY = 40;
/** Where this extension is published; its main branch's manifest.json version is the latest release. */
export const EXTENSION_REPO = 'Yu-Jack/harvester-milestone-extension';
/** How often the background checks for a newer version. */
export const UPDATE_CHECK_HOURS = 6;
/** Background refresh of the popup's last result (with a token only). */
export const AUTO_FETCH_MINUTES = 20;
