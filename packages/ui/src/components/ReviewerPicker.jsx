import React, { useMemo, useRef, useState } from 'react';
import { usePlatform } from '../platform.jsx';
import { DropdownMenu } from './DropdownMenu.jsx';

export function ReviewerPicker({
  value,
  defaultReviewer,
  recentReviewers,
  onChange,
  onSubmit,
  onToggleDefault,
}) {
  const platform = usePlatform();
  const [open, setOpen] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [active, setActive] = useState(-1);
  const inputRef = useRef(null);

  const trimmed = value.trim().replace(/^@/, '');
  const isDefault = Boolean(trimmed && trimmed.toLowerCase() === (defaultReviewer || '').toLowerCase());
  const showDefaultLink = Boolean(trimmed || defaultReviewer);

  const items = useMemo(() => {
    const q = filtering ? trimmed.toLowerCase() : '';
    return [...new Set([defaultReviewer, ...(recentReviewers || [])].filter(Boolean))]
      .filter(n => !q || n.toLowerCase().includes(q))
      .map(n => ({ value: n, hint: n === defaultReviewer ? '★ default' : '' }));
  }, [filtering, trimmed, defaultReviewer, recentReviewers]);

  const closeMenu = () => {
    setOpen(false);
    setActive(-1);
  };

  const openMenu = (isFilter = false) => {
    setFiltering(isFilter);
    const idx = items.findIndex(it => it.value.toLowerCase() === trimmed.toLowerCase());
    setActive(isFilter ? (items.length ? 0 : -1) : Math.max(0, idx));
    setOpen(true);
  };

  const pick = v => {
    closeMenu();
    onChange(v);
  };

  const onKeyDown = e => {
    if (!open) {
      if (e.key === 'ArrowDown') { e.preventDefault(); openMenu(false); return; }
      if (e.key === 'Enter') { onSubmit(); return; }
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(items.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(0, a - 1)); }
    else if (e.key === 'Escape') { e.preventDefault(); closeMenu(); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      if (active >= 0 && items[active]) pick(items[active].value);
      else { closeMenu(); onSubmit(); }
    } else if (e.key === 'Tab') {
      closeMenu();
    }
  };

  return (
    <div className="field rv">
      <span>
        Reviewer
        {showDefaultLink && (
          <a
            href="#"
            id="saveDefault"
            className={isDefault ? 'on' : undefined}
            data-tip={isDefault ? 'Click to stop using this reviewer by default' : 'Use this reviewer by default'}
            onClick={e => { e.preventDefault(); onToggleDefault(trimmed); }}
          >
            {isDefault ? '★ default' : trimmed ? '☆ save as default' : `(default: ${defaultReviewer})`}
          </a>
        )}
      </span>
      <input
        ref={inputRef}
        id="reviewer"
        className="combo-input"
        placeholder="anyone"
        spellCheck={false}
        autoComplete="off"
        aria-haspopup="listbox"
        aria-expanded={open}
        value={value}
        onFocus={() => {
          if (defaultReviewer || recentReviewers?.length) openMenu(false);
        }}
        onChange={e => {
          onChange(e.target.value);
          setFiltering(true);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
      />
      <DropdownMenu
        open={open}
        items={items}
        activeIndex={active}
        setActiveIndex={setActive}
        isSelected={v => v.toLowerCase() === trimmed.toLowerCase()}
        onPick={pick}
        onClose={closeMenu}
        anchorRef={inputRef}
        emptyText="No saved reviewers yet"
        fitPopupHeight={platform.capabilities.fitPopupHeight}
      />
    </div>
  );
}
