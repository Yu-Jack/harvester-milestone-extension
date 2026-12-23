// Checking for a newer GitHub Release (shared by Chrome Extension and Electron Desktop).

import { EXTENSION_REPO } from './config.js';
import { rest } from './github.js';

export const RELEASES_URL = `https://github.com/${EXTENSION_REPO}/releases/latest`;

/** Compare "1.2.10" (or "v1.2.10") with "1.2.9" numerically: < 0, 0 or > 0. */
export function compareVersions(a, b) {
  const pa = String(a).replace(/^v/i, '').split('.').map(Number);
  const pb = String(b).replace(/^v/i, '').split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

/** Latest release tag from GitHub Releases (one REST request; a token is optional). */
export async function latestVersion(token) {
  const release = await rest(token, `/repos/${EXTENSION_REPO}/releases/latest`);
  if (!release?.tag_name) throw new Error('No releases found');
  return String(release.tag_name).replace(/^v/i, '');
}

/** The latest version if it's newer than `current`, else null. */
export const newerVersion = (update, current) =>
  update?.latest && compareVersions(update.latest, current) > 0 ? update.latest : null;
