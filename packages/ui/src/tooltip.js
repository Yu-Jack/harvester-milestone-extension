// Instant tooltips for React UI (reads `data-tip` or `title`).
// Clicking a non-interactive element pins the tooltip; clicking elsewhere or pressing Escape hides it.

export function installTooltips({ root = document, prefix = 'tip' } = {}) {
  const tip = document.createElement('div');
  tip.className = `${prefix}-tooltip`;
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  document.body.appendChild(tip);

  let current = null;
  let pinned = false;

  const findTarget = e => e.target?.closest?.('[data-tip], [title]') || null;

  function show(el) {
    if (el.hasAttribute('title')) {
      el.dataset.tip = el.getAttribute('title');
      el.removeAttribute('title');
    }
    const text = el.dataset.tip;
    if (!text) return;
    current = el;
    tip.textContent = text;
    tip.hidden = false;
    tip.style.left = tip.style.top = '0px';
    const vw = Math.min(document.documentElement.clientWidth, document.body.getBoundingClientRect().right);
    const vh = document.documentElement.clientHeight;
    tip.style.maxWidth = `${Math.min(360, vw - 16)}px`;
    const r = el.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const left = Math.min(Math.max(8, r.left), vw - t.width - 8);
    let top = r.bottom + 6;
    if (top + t.height > vh - 8) top = Math.max(8, r.top - t.height - 6);
    tip.style.left = `${left + window.scrollX}px`;
    tip.style.top = `${top + window.scrollY}px`;
  }

  function hide() {
    tip.hidden = true;
    current = null;
    pinned = false;
  }

  const onMouseOver = e => {
    const el = findTarget(e);
    if (el && el !== current && !pinned) show(el);
  };
  const onMouseOut = e => {
    if (pinned || !current) return;
    if (!current.contains(e.relatedTarget)) hide();
  };
  const onClick = e => {
    const el = findTarget(e);
    if (el && !el.closest('a, button, label, input, select, textarea, summary')) {
      if (pinned && current === el) return hide();
      show(el);
      pinned = true;
      return;
    }
    if (pinned && !tip.contains(e.target)) hide();
  };
  const onKeyDown = e => { if (e.key === 'Escape') hide(); };
  const onScroll = () => { if (!pinned) hide(); };

  root.addEventListener('mouseover', onMouseOver);
  root.addEventListener('mouseout', onMouseOut);
  root.addEventListener('click', onClick);
  document.addEventListener('keydown', onKeyDown);
  window.addEventListener('scroll', onScroll, true);

  return () => {
    root.removeEventListener('mouseover', onMouseOver);
    root.removeEventListener('mouseout', onMouseOut);
    root.removeEventListener('click', onClick);
    document.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('scroll', onScroll, true);
    tip.remove();
  };
}
