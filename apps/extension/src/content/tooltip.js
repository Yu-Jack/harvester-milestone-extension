// Instant tooltips (the native `title` tooltip waits ~1-2s).
// Any element with a `title` inside `root` gets it: shown immediately on hover, and a click on a
// non-link element pins it (click elsewhere or press Esc to close). Shared by the popup (as a module)
// and the content script (loaded as a classic script before content.js, exposes window.humTooltip).

function installTooltips({ root = document, scope = null, prefix = 'tip' } = {}) {
  const tip = document.createElement('div');
  tip.className = `${prefix}-tooltip`;
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  document.body.appendChild(tip);
  let current = null;
  let pinned = false;

  const inScope = el => !scope || el.closest(scope);
  const target = e => {
    const el = e.target.closest?.('[title], [data-tip]');
    return el && inScope(el) ? el : null;
  };

  function show(el) {
    // Move title → data-tip so the slow native tooltip never appears.
    if (el.hasAttribute('title')) { el.dataset.tip = el.getAttribute('title'); el.removeAttribute('title'); }
    if (!el.dataset.tip) return;
    current = el;
    tip.textContent = el.dataset.tip;
    tip.hidden = false;
    tip.style.left = tip.style.top = '0px'; // measure at a neutral spot so the old position can't squeeze it
    const vw = Math.min(document.documentElement.clientWidth, document.body.getBoundingClientRect().right), vh = document.documentElement.clientHeight;
    tip.style.maxWidth = `${Math.min(360, vw - 16)}px`;
    const r = el.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const left = Math.min(Math.max(8, r.left), vw - t.width - 8);
    let top = r.bottom + 6;
    if (top + t.height > vh - 8) top = Math.max(8, r.top - t.height - 6); // flip above
    tip.style.left = `${left + window.scrollX}px`;
    tip.style.top = `${top + window.scrollY}px`;
  }
  function hide() { tip.hidden = true; current = null; pinned = false; }

  root.addEventListener('mouseover', e => {
    const el = target(e);
    if (el && el !== current && !pinned) show(el);
  });
  root.addEventListener('mouseout', e => {
    if (pinned || !current) return;
    if (!current.contains(e.relatedTarget)) hide();
  });
  root.addEventListener('click', e => {
    const el = target(e);
    // Plain labels pin their tooltip on click. Interactive elements (links, buttons, checkboxes and their
    // <label>, <summary>) keep their normal behavior — never preventDefault here.
    if (el && !el.closest('a, button, label, input, select, textarea, summary')) {
      if (pinned && current === el) return hide();
      show(el);
      pinned = true;
      return;
    }
    if (pinned && !tip.contains(e.target)) hide();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
  window.addEventListener('scroll', () => { if (!pinned) hide(); }, true);
  return { hide };
}

if (typeof window !== 'undefined') window.humTooltip = installTooltips;
