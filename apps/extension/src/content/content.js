// Content script entry: on Harvester / Longhorn PR / issue pages, ask the background worker and render the badge.
// Loaded after tooltip.js, anchors.js and badges.js (see manifest.json); they share window.HUM.
(() => {
  const { prHost, issueHost, prBadge, issueBadge } = window.HUM;
  const PAGE_RE = /^\/(harvester|longhorn)\/([^/]+)\/(pull|issues)\/(\d+)/i;

  window.humTooltip({ scope: '.hum-host', prefix: 'hum' });

  let page = null;   // { key, kind: 'pr' | 'issue', owner, repo, number } for the current URL
  let result = null; // background response for `page`

  function currentPage() {
    const m = location.pathname.match(PAGE_RE);
    if (!m) return null;
    const kind = m[3] === 'pull' ? 'pr' : 'issue';
    return { key: `${kind}:${m[1]}/${m[2]}#${m[4]}`, kind, owner: m[1].toLowerCase(), repo: m[2], number: +m[4] };
  }

  function paint() {
    if (!page) return;
    const host = page.kind === 'pr' ? prHost() : issueHost();
    if (!host) return;
    const html = page.kind === 'pr' ? prBadge(result) : issueBadge(result);
    if (host.dataset.key === page.key && host.dataset.html === html) return; // GitHub re-renders often
    host.dataset.key = page.key;
    host.dataset.html = html;
    host.innerHTML = html;
  }

  function load(p) {
    const type = p.kind === 'pr' ? 'getPR' : 'getIssue';
    chrome.runtime.sendMessage({ type, owner: p.owner, repo: p.repo, number: p.number }, res => {
      if (page?.key !== p.key) return; // navigated away meanwhile
      result = res || { error: chrome.runtime.lastError?.message || 'no response' };
      paint();
    });
  }

  function check() {
    const p = currentPage();
    if (p?.key !== page?.key) {
      page = p;
      result = null;
      document.querySelectorAll('.hum-host').forEach(e => e.remove());
      if (p) load(p);
    }
    paint();
  }

  // GitHub navigates without full page loads, and re-renders the header.
  let timer;
  new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(check, 150); })
    .observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('turbo:load', check);
  window.addEventListener('popstate', check);

  // Text size from Options (CSS variable used by content.css), applied live.
  const setScale = v => document.documentElement.style.setProperty('--hum-fs', v ?? 1);
  chrome.storage.local.get('pageScale', ({ pageScale }) => setScale(pageScale));

  // Re-color the PR badge when the target milestone changes in the popup.
  chrome.storage.onChanged.addListener(ch => {
    if (ch.pageScale) setScale(ch.pageScale.newValue);
    if (ch.targets && result?.pr && page?.kind === 'pr') {
      result = { ...result, target: ch.targets.newValue?.[page.owner] || '' };
      paint();
    }
  });
  check();
})();
