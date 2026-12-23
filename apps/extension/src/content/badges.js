// Badge HTML for PR and issue pages. Classic script; shares window.HUM.
(() => {
  const HUM = (window.HUM = window.HUM || {});
  const MAIN_REPOS = new Set(['harvester/harvester', 'longhorn/longhorn']); // same as ORGS in src/lib/config.js

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = t => (t || '').trim().replace(/^v(?=\d)/i, '').toLowerCase(); // same as normMs in src/lib
  const shortRepo = r => (MAIN_REPOS.has(r.toLowerCase()) ? '' : r.split('/')[1]);

  function errorBadge(label, error) {
    const reset = error.match(/Resets at ([\d:]+)/)?.[1];
    const text = /rate limit/i.test(error)
      ? `API rate limit · resets ${reset || 'later'} · add a token in Options`
      : error.length > 60 ? error.slice(0, 60) + '…' : error;
    return `<span class="hum-badge warn" title="${esc(error)}">${label}: ${esc(text)}</span>`;
  }

  /** PR page: "⬆ Upstream #12088 · v1.10.0" (green = target milestone, yellow = none). result: background response. */
  HUM.prBadge = result => {
    if (!result) return `<span class="hum-badge load">⬆ Upstream milestone…</span>`;
    if (result.error) return errorBadge('⬆ Upstream', result.error);
    const { pr, target } = result;
    const up = pr.upstream;
    if (!up) return `<span class="hum-badge warn" title="No issue found in linked issues or the Related Issue section">⬆ No upstream issue · No milestone yet</span>`;
    const ms = pr.upstreamMilestone;
    const cls = !ms ? 'warn' : target && norm(ms) === norm(target) ? 'ok' : 'other';
    const others = pr.issues.filter(i => i.url !== up.url).map(i => '#' + i.number).join(', ');
    const tip = `${up.title}${target ? `\nYour target: ${target}` : ''}${others ? `\nAlso refs: ${others}` : ''}`;
    return `<a class="hum-badge ${cls}" href="${esc(up.url)}" title="${esc(tip)}">
      <span class="hum-label">⬆ Upstream</span> ${esc(shortRepo(up.repository.nameWithOwner))}#${up.number} · <b>${esc(ms || 'No milestone yet')}</b></a>`;
  };

  const STATE_CLASS = { OPEN: 'open', DRAFT: 'draft', MERGED: 'merged', CLOSED: 'closed' };

  /** Issue page: "⬇ PRs (2) #12543 #12539 +1 mention". */
  HUM.issueBadge = result => {
    if (!result) return `<span class="hum-badge load">⬇ PRs…</span>`;
    if (result.error) return errorBadge('⬇ PRs', result.error);
    const { fixes, mentions } = result.pr;
    const name = p => `${shortRepo(p.repository.nameWithOwner)}#${p.number}`;
    const chip = p => `<a class="hum-badge pr-${STATE_CLASS[p.state]}" href="${esc(p.url)}" title="${esc(`${p.title}\n@${p.author?.login} · ${STATE_CLASS[p.state]}`)}">${esc(name(p))}</a>`;
    const legend = 'PRs that list this issue as their upstream\ngreen = open · gray = draft · purple = merged · red = closed';
    const parts = [`<span class="hum-label-out" title="${esc(legend)}">⬇ PRs (${fixes.length})</span>`];
    if (!fixes.length) parts.push(`<span class="hum-badge warn">none yet</span>`);
    parts.push(...fixes.map(chip));
    if (mentions.length) {
      const tip = 'Only mentioned, not their upstream issue:\n' + mentions.map(p => `${name(p)} ${STATE_CLASS[p.state]} – ${p.title}`).join('\n');
      parts.push(`<span class="hum-more" title="${esc(tip)}">+${mentions.length} mention${mentions.length > 1 ? 's' : ''}</span>`);
    }
    return parts.join('');
  };
})();
