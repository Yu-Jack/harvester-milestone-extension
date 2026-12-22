// Checking for a newer release of this extension (loaded unpacked, so Chrome won't update it).

import { EXTENSION_REPO } from './config.js';
import { rest } from './github.js';

/** Compare "1.2.10" with "1.2.9" numerically: < 0, 0 or > 0. */
export function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

/** Version in manifest.json on the repo's default branch (one REST request; a token is optional). */
export async function latestVersion(token) {
  const file = await rest(token, `/repos/${EXTENSION_REPO}/contents/manifest.json`);
  if (!file?.content) throw new Error('manifest.json not found');
  return JSON.parse(atob(file.content.replace(/\s/g, ''))).version;
}

/** The latest version if it's newer than `current`, else null. */
export const newerVersion = (update, current) =>
  update?.latest && compareVersions(update.latest, current) > 0 ? update.latest : null;
