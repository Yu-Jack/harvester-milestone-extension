// Small styled dropdown (native <select>/<datalist> popups can't be styled).
// items: [{ value, label?, hint?, section?, badge? }]

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function createMenu({ anchor, getItems, isSelected = () => false, onPick, emptyText = 'No matches' }) {
  const el = document.createElement('div');
  el.className = 'menu';
  el.setAttribute('role', 'listbox');
  el.hidden = true;
  anchor.closest('.field').appendChild(el);
  let items = [];
  let active = -1;

  function render() {
    items = getItems();
    let html = '';
    let section;
    items.forEach((it, i) => {
      if (it.section && it.section !== section) {
        section = it.section;
        html += `<div class="menu-section">${esc(section)}</div>`;
      }
      const sel = isSelected(it.value);
      html += `<div class="menu-item${i === active ? ' active' : ''}${sel ? ' selected' : ''}" role="option" data-i="${i}">
        <span class="menu-check">${sel ? '✓' : ''}</span>
        <span class="menu-label">${esc(it.label ?? it.value)}</span>
        ${it.hint ? `<span class="menu-hint">${esc(it.hint)}</span>` : ''}
        ${it.badge ? `<span class="menu-badge">${esc(it.badge)}</span>` : ''}
      </div>`;
    });
    el.innerHTML = html || `<div class="menu-empty">${esc(emptyText)}</div>`;
    el.querySelector('.menu-item.active')?.scrollIntoView({ block: 'nearest' });
  }

  function open() {
    if (!el.hidden) return render();
    active = Math.max(0, getItems().findIndex(it => isSelected(it.value)));
    el.hidden = false;
    anchor.setAttribute('aria-expanded', 'true');
    render();
  }
  function close() {
    el.hidden = true;
    active = -1;
    anchor.setAttribute('aria-expanded', 'false');
  }
  function pick(i) {
    const it = items[i];
    if (!it) return;
    close();
    onPick(it.value);
  }

  el.addEventListener('mousedown', e => e.preventDefault()); // keep focus on the anchor
  el.addEventListener('click', e => {
    const item = e.target.closest('.menu-item');
    if (item) pick(+item.dataset.i);
  });
  el.addEventListener('mousemove', e => {
    const item = e.target.closest('.menu-item');
    if (item && +item.dataset.i !== active) { active = +item.dataset.i; render(); }
  });
  document.addEventListener('mousedown', e => {
    if (!el.hidden && !el.contains(e.target) && e.target !== anchor) close();
  });

  // Returns true when the key was handled by the menu.
  function onKey(e) {
    if (el.hidden) {
      if (e.key === 'ArrowDown') { e.preventDefault(); open(); return true; }
      return false;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(items.length - 1, active + 1); render(); return true; }
    if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); render(); return true; }
    if (e.key === 'Escape') { e.preventDefault(); close(); return true; }
    if (e.key === 'Enter' && active >= 0 && items[active]) { e.preventDefault(); pick(active); return true; }
    if (e.key === 'Tab') close();
    return false;
  }

  return { open, close, render, onKey, get isOpen() { return !el.hidden; }, resetActive() { active = items.length ? 0 : -1; } };
}
