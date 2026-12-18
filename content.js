// Show the upstream issue's milestone next to the PR header ("X wants to merge ... into ...").
(() => {
  const PR_RE = /^\/(harvester)\/([^/]+)\/pull\/(\d+)/;
  const ISSUE_RE = /^\/(harvester)\/([^/]+)\/issues\/(\d+)/;
  const META_RE = /wants to merge|merged \d+ commits?|commits? into/;
  window.humTooltip({ scope: '.hum-host', prefix: 'hum' });
  let current = null; // key of the page ("pr:…" / "issue:…") we're rendering for
  let result = null;  // last response for that PR

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = t => (t || '').trim().replace(/^v(?=\d)/i, '').toLowerCase();

  // The header row with "author wants to merge N commits into base from head".
  function findMetaRow() {
    const classic = document.querySelector('.gh-header-show .gh-header-meta, #partial-discussion-header .gh-header-meta');
    if (classic) return classic.querySelector('.flex-auto') || classic;
    const scope = document.querySelector('main') || document.body;
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    for (let n; (n = walker.nextNode());) {
      if (!META_RE.test(n.textContent)) continue;
      const el = n.parentElement;
      if (el.closest('.gh-header-sticky, .js-sticky, [data-testid*="sticky" i], .comment-body, .markdown-body')) continue;
      return el.closest('div, span') || el;
    }
    return null;
  }

  const STATE = { OPEN: ['open', 'open'], DRAFT: ['draft', 'draft'], MERGED: ['merged', 'merged'], CLOSED: ['closed', 'closed'] };
  const shortRepo = r => (r === 'harvester/harvester' ? '' : r.replace('harvester/', ''));

  function issueHTML() {
    if (!result) return `<span class="hum-badge load">⬇ PRs…</span>`;
    if (result.error) return errorHTML('⬇ PRs');
    const { fixes, mentions } = result.pr;
    const chip = p => `<a class="hum-badge pr-${STATE[p.state][0]}" href="${esc(p.url)}" title="${esc(`${p.title}\n@${p.author?.login} · ${STATE[p.state][1]}`)}">${esc(shortRepo(p.repository.nameWithOwner))}#${p.number}</a>`;
    const legend = 'PRs that list this issue as their upstream\ngreen = open · gray = draft · purple = merged · red = closed';
    const parts = [`<span class="hum-label-out" title="${esc(legend)}">⬇ PRs (${fixes.length})</span>`];
    if (!fixes.length) parts.push(`<span class="hum-badge warn">none yet</span>`);
    parts.push(...fixes.map(chip));
    if (mentions.length) parts.push(`<span class="hum-more" title="${esc('Only mentioned, not their upstream issue:\n' + mentions.map(p => `${shortRepo(p.repository.nameWithOwner)}#${p.number} ${STATE[p.state][1]} – ${p.title}`).join('\n'))}">+${mentions.length} mention${mentions.length > 1 ? 's' : ''}</span>`);
    return parts.join('');
  }

  function errorHTML(label) {
    const reset = result.error.match(/Resets at ([\d:]+)/)?.[1];
    const text = /rate limit/i.test(result.error)
      ? `API rate limit · resets ${reset || 'later'} · add a token in Options`
      : result.error.length > 60 ? result.error.slice(0, 60) + '…' : result.error;
    return `<span class="hum-badge warn" title="${esc(result.error)}">${label}: ${esc(text)}</span>`;
  }

  const REVIEW_ICON = { APPROVED: '✓', CHANGES_REQUESTED: '✗', COMMENTED: '💬', DISMISSED: '⊘' };
  function reviewersBadge(reviewers) {
    if (!reviewers?.length) return '';
    const tip = reviewers.map(r => `${REVIEW_ICON[r.state] || '•'} ${r.login}`).join('\n');
    return `<span class="hum-badge other" title="${esc(tip)}">👀 ${reviewers.length} reviewer${reviewers.length > 1 ? 's' : ''}</span>`;
  }

  function badgeHTML() {
    if (current?.startsWith('issue:')) return issueHTML();
    if (!result) return `<span class="hum-badge load">⬆ Upstream milestone…</span>`;
    if (result.error) return errorHTML('⬆ Upstream');
    const { pr, target } = result;
    const up = pr.upstream;
    if (!up) return `<span class="hum-badge warn" title="No issue found in linked issues or the Related Issue section">⬆ No upstream issue · No milestone yet</span>` + reviewersBadge(pr.reviewers);
    const ms = pr.upstreamMilestone;
    const cls = !ms ? 'warn' : target && norm(ms) === norm(target) ? 'ok' : 'other';
    const repo = up.repository.nameWithOwner === 'harvester/harvester' ? '' : up.repository.nameWithOwner.replace('harvester/', '');
    const tip = `${up.title}${target ? `\nYour target: ${target}` : ''}${pr.issues.length > 1 ? `\nAlso refs: ${pr.issues.filter(i => i.url !== up.url).map(i => '#' + i.number).join(', ')}` : ''}`;
    return `<a class="hum-badge ${cls}" href="${esc(up.url)}" title="${esc(tip)}">
      <span class="hum-label">⬆ Upstream</span> ${esc(repo)}#${up.number} · <b>${esc(ms || 'No milestone yet')}</b></a>` + reviewersBadge(pr.reviewers);
  }

  // Issue pages: the header row clips extra content, so use a line of its own above the issue body.
  function issueHost() {
    const anchor = document.querySelector('[data-testid="issue-viewer-issue-container"]');
    if (!anchor) return null;
    let host = anchor.previousElementSibling;
    if (!host?.classList.contains('hum-host')) {
      host = document.createElement('div');
      host.className = 'hum-host hum-issue-line';
      anchor.parentElement.insertBefore(host, anchor);
    }
    return host;
  }

  function paint() {
    if (!current) return;
    const html = badgeHTML();
    let host;
    if (current.startsWith('issue:')) {
      host = issueHost();
      if (!host) return;
    } else {
      const row = findMetaRow();
      if (!row) return;
      host = row.querySelector(':scope > .hum-host');
      if (!host) {
        host = document.createElement('span');
        host.className = 'hum-host';
        row.appendChild(host);
      }
    }
    if (host.dataset.key === current && host.dataset.html === html) return;
    host.dataset.key = current;
    host.dataset.html = html;
    host.innerHTML = html;
  }

  function check() {
    const pm = location.pathname.match(PR_RE);
    const im = !pm && location.pathname.match(ISSUE_RE);
    const m = pm || im;
    const kind = pm ? 'pr' : 'issue';
    const key = m ? `${kind}:${m[1]}/${m[2]}#${m[3]}` : null;
    if (key !== current) {
      current = key;
      result = null;
      document.querySelectorAll('.hum-host').forEach(e => e.remove());
      if (key) {
        chrome.runtime.sendMessage({ type: pm ? 'getPR' : 'getIssue', owner: m[1], repo: m[2], number: +m[3] }, res => {
          if (current !== key) return;
          result = res || { error: chrome.runtime.lastError?.message || 'no response' };
          paint();
        });
      }
    }
    paint();
  }

  let timer;
  new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(check, 150); })
    .observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('turbo:load', check);
  window.addEventListener('popstate', check);

  // Re-color when the target milestone changes in the popup.
  chrome.storage.onChanged.addListener(ch => {
    if (ch.target && result?.pr && current?.startsWith('pr:')) { result = { ...result, target: ch.target.newValue }; paint(); }
  });
  check();
})();
