import React, { useEffect, useRef } from 'react';

/**
 * Reusable styled dropdown menu matching the original keyboard/mouse behavior.
 * items: [{ value, label?, hint?, section?, badge? }]
 */
export function DropdownMenu({
  open,
  items,
  activeIndex,
  setActiveIndex,
  isSelected,
  onPick,
  onClose,
  anchorRef,
  emptyText = 'No matches',
  fitPopupHeight = false,
}) {
  const menuRef = useRef(null);

  // Close on outside mousedown
  useEffect(() => {
    if (!open) return;
    const onMouseDown = e => {
      if (menuRef.current?.contains(e.target) || anchorRef?.current?.contains(e.target)) return;
      onClose();
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [open, onClose, anchorRef]);

  // Center selected item on open & grow popup height in extension popup mode
  useEffect(() => {
    const el = menuRef.current;
    if (!open || !el) return;
    const sel = el.querySelector('.menu-item.selected') || el.querySelector('.menu-item.active');
    if (sel) el.scrollTop = sel.offsetTop - el.clientHeight / 2 + sel.offsetHeight / 2;
    if (fitPopupHeight) {
      const bottom = el.getBoundingClientRect().bottom + window.scrollY + 12;
      document.body.style.minHeight = bottom > document.body.offsetHeight ? `${Math.ceil(bottom)}px` : '';
    }
    return () => {
      if (fitPopupHeight) document.body.style.minHeight = '';
    };
  }, [open, fitPopupHeight]);

  // Keep active item scrolled into view
  useEffect(() => {
    const el = menuRef.current;
    if (!open || !el) return;
    const a = el.querySelector('.menu-item.active');
    if (!a) return;
    if (a.offsetTop < el.scrollTop) el.scrollTop = a.offsetTop - 4;
    else if (a.offsetTop + a.offsetHeight > el.scrollTop + el.clientHeight) {
      el.scrollTop = a.offsetTop + a.offsetHeight - el.clientHeight + 4;
    }
  }, [open, activeIndex]);

  if (!open) return null;

  let currentSection;
  return (
    <div
      ref={menuRef}
      className="menu"
      role="listbox"
      onMouseDown={e => e.preventDefault()}
    >
      {items.length === 0 ? (
        <div className="menu-empty">{emptyText}</div>
      ) : (
        items.map((it, i) => {
          const showSection = it.section && it.section !== currentSection;
          if (showSection) currentSection = it.section;
          const sel = isSelected?.(it.value);
          return (
            <React.Fragment key={`${it.value}-${i}`}>
              {showSection && <div className="menu-section">{it.section}</div>}
              <div
                className={`menu-item${i === activeIndex ? ' active' : ''}${sel ? ' selected' : ''}`}
                role="option"
                aria-selected={!!sel}
                onMouseMove={() => { if (activeIndex !== i) setActiveIndex(i); }}
                onClick={() => onPick(it.value)}
              >
                <span className="menu-check">{sel ? '✓' : ''}</span>
                <span className="menu-label">{it.label ?? it.value}</span>
                {it.hint && <span className="menu-hint">{it.hint}</span>}
                {it.badge && <span className="menu-badge">{it.badge}</span>}
              </div>
            </React.Fragment>
          );
        })
      )}
    </div>
  );
}
