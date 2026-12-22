// Finding issue references in PR bodies.

import { mainRepoOf, orgOf } from './config.js';
import { isBot, refKey } from './util.js';

const REF_RE = new RegExp(
  String.raw`https?://github\.com/([\w.-]+)/([\w.-]+)/(?:issues|pull)/(\d+)` + // full URL
  String.raw`|(?<![\w/])([\w.-]+)/([\w.-]+)#(\d+)` +                             // owner/repo#N
  String.raw`|(?<![\w/#&])#(\d+)\b`,                                            // #N
  'g',
);

/** "PR #147", "pull request #12": a bare number right after this is a PR. */
const PR_WORD_RE = /\b(?:PR|pull(?:\s+request)?)\s*$/i;

/**
 * All references in `text`, in order. Bare "#N" resolves against `defaultRepo` (skipped when it's null), or
 * `prRepo` (the PR's own repo) when written as "PR #N".
 */
export function extractRefs(text, defaultRepo, prRepo = defaultRepo) {
  const out = [];
  for (const m of text.matchAll(REF_RE)) {
    if (m[3]) out.push({ repo: `${m[1]}/${m[2]}`, number: +m[3] });
    else if (m[6]) out.push({ repo: `${m[4]}/${m[5]}`, number: +m[6] });
    else {
      const repo = PR_WORD_RE.test(text.slice(Math.max(0, m.index - 20), m.index)) ? prRepo : defaultRepo;
      if (repo) out.push({ repo, number: +m[7] });
    }
  }
  return out;
}

/**
 * Repos a bare "#N" points to. In the issue section (the template's "Issue #N"): the org's main repo when the PR's
 * repo has issues turned off (most sub-repos). Elsewhere in the body "#N" is usually a PR of the same repo or
 * unrelated text ("Known Issue #6"), so it stays in the PR's repo. Bots: null — their "#N" come from upstream
 * release notes, never ours.
 */
function bareRepos(pr) {
  if (isBot(pr)) return { section: null, body: null };
  const repo = pr.repository.nameWithOwner;
  return { section: pr.repository.hasIssuesEnabled === false ? mainRepoOf(repo) || repo : repo, body: repo };
}

/** Refs in the issue section, then refs anywhere in the body (with the bare-"#N" rule above). */
function sectionAndBodyRefs(pr) {
  const body = pr.body || '';
  const bare = bareRepos(pr);
  const section = relatedSection(body);
  return { section: extractRefs(section, bare.section, bare.body), body: extractRefs(body, bare.body), hasSection: !!section };
}

/**
 * The section naming the PR's issue, by template: Harvester "Related Issue(s):", Longhorn
 * "Which issue(s) this PR fixes:" (manager / engine / …) and "### Issue" (longhorn-ui).
 */
const SECTION_RE = /related\s+issues?|which\s+issues?(?:\(s\))?\s+this\s+pr\s+fix(?:es)?|^\s*#{1,6}\s*issues?\s*:?\s*$/i;
const SECTION_LABEL_RE = /^.*?(?:related\s+issues?\s*\(?s?\)?|which\s+issues?(?:\(s\))?\s+this\s+pr\s+fix(?:es)?|#{1,6}\s*issues?)\s*:?/i;

/** Text of that section: from its heading/label to the next heading ('' if none). */
export function relatedSection(body) {
  const lines = body.replace(/\r/g, '').split('\n');
  const start = lines.findIndex(l => SECTION_RE.test(l));
  if (start < 0) return '';
  const out = [lines[start].replace(SECTION_LABEL_RE, '')];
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
  const repo = pr.repository.nameWithOwner;
  const self = refKey(repo, pr.number);
  const refs = sectionAndBodyRefs(pr);
  return uniqRefs([...refs.section, ...refs.body])
    .filter(r => orgOf(r.repo) === orgOf(repo)) // upstream issues live in the PR's own org
    .filter(r => refKey(r.repo, r.number) !== self)
    .slice(0, 8);
}

/** Does the PR body reference the issue anywhere? */
export function referencesIssue(pr, issueKey) {
  const refs = sectionAndBodyRefs(pr);
  return [...refs.section, ...refs.body].some(r => refKey(r.repo, r.number) === issueKey);
}

/** Does the PR name the issue as its upstream? (Related Issue section, or the whole body if it has none.) */
export function namesIssue(pr, issueKey) {
  const refs = sectionAndBodyRefs(pr);
  return (refs.hasSection ? refs.section : refs.body).some(r => refKey(r.repo, r.number) === issueKey);
}
