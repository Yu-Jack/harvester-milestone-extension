import React, { useMemo, useRef, useState } from 'react';
import { isVersion, normMs, orgLabel } from '@harvester-milestone/core';
import { usePlatform } from '../platform.jsx';
import { DropdownMenu } from './DropdownMenu.jsx';

function SingleMilestonePicker({ org, multi, titles, target, counts, onPick }) {
  const platform = usePlatform();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const buttonRef = useRef(null);

  const items = useMemo(() => (
    (titles || []).map(t => ({
      value: t,
      section: isVersion(t) ? 'Versions' : 'Other',
      badge: counts[normMs(t)] ? String(counts[normMs(t)]) : '',
    }))
  ), [titles, counts]);

  const openMenu = () => {
    const idx = items.findIndex(it => normMs(it.value) === normMs(target));
    setActive(Math.max(0, idx));
    setOpen(true);
  };

  const closeMenu = () => {
    setOpen(false);
    setActive(-1);
  };

  const pick = v => {
    closeMenu();
    onPick(org, v);
  };

  const onKeyDown = e => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMenu();
      }
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(items.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(0, a - 1)); }
    else if (e.key === 'Escape') { e.preventDefault(); closeMenu(); }
    else if (e.key === 'Enter' && active >= 0 && items[active]) { e.preventDefault(); pick(items[active].value); }
    else if (e.key === 'Tab') closeMenu();
  };

  return (
    <div className={`field ms${multi ? ' row' : ''}`}>
      {multi && <span className="org">{orgLabel(org)}</span>}
      <button
        ref={buttonRef}
        type="button"
        id={`target-${org}`}
        className="combo"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? closeMenu() : openMenu())}
        onKeyDown={onKeyDown}
      >
        <span className="label">{target || 'Loading…'}</span>
        <i className="caret" />
      </button>
      <DropdownMenu
        open={open}
        items={items}
        activeIndex={active}
        setActiveIndex={setActive}
        isSelected={v => normMs(v) === normMs(target)}
        onPick={pick}
        onClose={closeMenu}
        anchorRef={buttonRef}
        fitPopupHeight={platform.capabilities.fitPopupHeight}
      />
    </div>
  );
}

export function MilestonePickers({ orgs, milestoneTitles, targets, visiblePRs, prOrg, onPick }) {
  const multi = orgs.length > 1;

  const countsByOrg = useMemo(() => {
    const map = {};
    for (const org of orgs) map[org] = {};
    for (const p of visiblePRs) {
      if (!p.upstreamMilestone) continue;
      const o = prOrg(p);
      if (!map[o]) continue;
      const k = normMs(p.upstreamMilestone);
      map[o][k] = (map[o][k] || 0) + 1;
    }
    return map;
  }, [orgs, visiblePRs, prOrg]);

  return (
    <div className={`ms-col${multi ? ' multi' : ''}`}>
      <span className="col-label">Milestone</span>
      {orgs.map(org => (
        <SingleMilestonePicker
          key={org}
          org={org}
          multi={multi}
          titles={milestoneTitles[org] || []}
          target={targets[org] || ''}
          counts={countsByOrg[org] || {}}
          onPick={onPick}
        />
      ))}
    </div>
  );
}
