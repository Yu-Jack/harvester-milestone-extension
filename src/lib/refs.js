// Finding issue references in PR bodies.

import { ORG } from './config.js';
import { refKey } from './util.js';

const REF_RE = new RegExp(
  String.raw`https?://github\.com/([\w.-]+)/([\w.-]+)/(?:issues|pull)/(\d+)` + // full URL
  String.raw`|(?<![\w/])([\w.-]+)/([\w.-]+)#(\d+)` +                             // owner/repo#N
  String.raw`|(?<![\w/#&])#(\d+)\b`,                                            // #N
  'g',
);

/** All references in `text`, in order. Bare "#N" resolves against `defaultRepo`. */
export function extractRefs(text, defaultRepo) {
  const out = [];
  for (const m of text.matchAll(REF_RE)) {
    if (m[3]) out.push({ repo: `${m[1]}/${m[2]}`, number: +m[3] });
    else if (m[6]) out.push({ repo: `${m[4]}/${m[5]}`, number: +m[6] });
    else out.push({ repo: defaultRepo, number: +m[7] });
  }
  return out;
}

/** Text of the "Related Issue(s)" section: from that heading/label to the next heading ('' if none). */
export function relatedSection(body) {
  const lines = body.replace(/\r/g, '').split('\n');
  const start = lines.findIndex(l => /related\s+issues?/i.test(l));
  if (start < 0) return '';
  const out = [lines[start].replace(/^.*?related\s+issues?\s*\(?s?\)?\s*:?/i, '')];
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\s*#{1,6}\s/.test(lines[i])) break;
    out.push(lines[i]);
  }
  return out.join('\n');
}

export function uniqRefs(refs) {
  const seen = new Set();
  return refs.filter(r => {
    const k = refKey(r.repo, r.number);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Possible upstream issues of a PR, in priority order: Related Issue section, then the whole body. */
export function candidateRefs(pr) {
  const body = pr.body || '';
  const repo = pr.repository.nameWithOwner;
  const self = refKey(repo, pr.number);
  return uniqRefs([...extractRefs(relatedSection(body), repo), ...extractRefs(body, repo)])
    .filter(r => r.repo.toLowerCase().startsWith(`${ORG}/`))
    .filter(r => refKey(r.repo, r.number) !== self)
    .slice(0, 8);
}

/** Does the PR body reference the issue anywhere? */
export function referencesIssue(pr, issueKey) {
  return extractRefs(pr.body || '', pr.repository.nameWithOwner).some(r => refKey(r.repo, r.number) === issueKey);
}

/** Does the PR name the issue as its upstream? (Related Issue section, or the whole body if it has none.) */
export function namesIssue(pr, issueKey) {
  const body = pr.body || '';
  const refs = extractRefs(relatedSection(body) || body, pr.repository.nameWithOwner);
  return refs.some(r => refKey(r.repo, r.number) === issueKey);
}
