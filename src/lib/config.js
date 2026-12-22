// Org-wide settings shared by every part of the extension.

export const ORG = 'harvester';
/** Repo whose issues are the usual upstream (shown without a repo prefix). */
export const MAIN_REPO = `${ORG}/harvester`;
/** How long resolved issues stay in the persisted cache (only used without a token). */
export const ISSUE_TTL = 30 * 60 * 1000;
/** Max GraphQL requests in flight at once, across a whole run; keeps well under GitHub's secondary limits. */
export const GQL_CONCURRENCY = 5;
/** Background refresh of the popup's last result (with a token only). */
export const AUTO_FETCH_MINUTES = 20;
