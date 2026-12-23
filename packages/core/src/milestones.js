// Milestone titles: "v1.10.0", "1.10.0", "Planning", …

/** "V1.10.0" → "1.10.0" so "v1.10.0" and "1.10.0" compare equal. */
export function normMs(title) {
  return (title || '').trim().replace(/^v(?=\d)/i, '').toLowerCase();
}

const isVersion = t => /^v?\d/.test(t);

function semver(title) {
  const m = normMs(title).match(/^(\d+)\.(\d+)(?:\.(\d+))?/);
  return m ? [+m[1], +m[2], +(m[3] || 0)] : null;
}

/** Sort order: versions newest first, then non-version milestones alphabetically. */
export function compareMs(a, b) {
  const va = semver(a), vb = semver(b);
  if (va && vb) {
    for (let i = 0; i < 3; i++) if (va[i] !== vb[i]) return vb[i] - va[i];
    return 0;
  }
  if (va) return -1;
  if (vb) return 1;
  return a.localeCompare(b);
}

/** Default target: the lowest x.y.0 milestone (the release being worked on now). `titles` sorted by compareMs. */
export function defaultTarget(titles) {
  const rev = [...titles].reverse();
  return rev.find(t => /^v?\d+\.\d+\.0$/.test(t)) || rev.find(isVersion) || titles[0] || '';
}

export { isVersion };
