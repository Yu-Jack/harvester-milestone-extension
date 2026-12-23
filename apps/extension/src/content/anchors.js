// Where to put the badge on GitHub pages. Classic script (content scripts can't be ES modules); shares window.HUM.
(() => {
  const HUM = (window.HUM = window.HUM || {});
  const META_RE = /wants to merge|merged \d+ commits?|commits? into/;

  /** PR pages: the header row "author wants to merge N commits into base from head". */
  function findPrMetaRow() {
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

  /** Badge container at the end of the PR header row (created once). */
  HUM.prHost = () => {
    const row = findPrMetaRow();
    if (!row) return null;
    let host = row.querySelector(':scope > .hum-host');
    if (!host) {
      host = document.createElement('span');
      host.className = 'hum-host';
      row.appendChild(host);
    }
    return host;
  };

  /** Issue pages: the header row clips extra content, so use a line of its own above the issue body. */
  HUM.issueHost = () => {
    const anchor = document.querySelector('[data-testid="issue-viewer-issue-container"]');
    if (!anchor) return null;
    let host = anchor.previousElementSibling;
    if (!host?.classList.contains('hum-host')) {
      host = document.createElement('div');
      host.className = 'hum-host hum-issue-line';
      anchor.parentElement.insertBefore(host, anchor);
    }
    return host;
  };
})();
