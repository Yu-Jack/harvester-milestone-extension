// The milestone and reviewer dropdowns.

import { compareMs, defaultTarget, esc, isVersion, normMs, orgLabel } from '../lib/index.js';
import { saveSettings } from '../shared/storage.js';
import { createMenu } from './menu.js';
import { $, prOrg, state, typedReviewer, visiblePRs } from './state.js';

const targetButton = org => $(`target-${org}`);

/** Per org, milestone options = open milestones ∪ milestones seen on its upstream issues ∪ its saved target. */
export function refreshMilestoneOptions() {
  for (const org of state.orgs) {
    const seen = new Map();
    const add = t => { if (t && !seen.has(normMs(t))) seen.set(normMs(t), t); };
    (state.openMilestones[org] || []).forEach(add);
    (state.last?.prs || []).filter(p => prOrg(p) === org).forEach(p => add(p.upstreamMilestone));
    add(state.targets[org]);
    const titles = [...seen.values()].sort(compareMs);
    state.milestoneTitles[org] = titles;
    if (!state.targets[org] || !seen.has(normMs(state.targets[org]))) state.targets[org] = defaultTarget(titles);
    targetButton(org).querySelector('.label').textContent = state.targets[org] || 'Loading…';
  }
}

/**
 * One milestone picker per enabled org (each org has its own versions), all shown at once; the result tabs only
 * switch the list. With one org it looks like a single "Milestone" field.
 * onChange(): called after a milestone is picked (only regroups, no fetch).
 */
export function setupMilestonePickers(onChange) {
  const multi = state.orgs.length > 1;
  $('msCol').classList.toggle('multi', multi);
  $('msCol').innerHTML = '<span class="col-label">Milestone</span>' + state.orgs.map(org => `
    <div class="field ms${multi ? ' row' : ''}">
      ${multi ? `<span class="org">${esc(orgLabel(org))}</span>` : ''}
      <button type="button" id="target-${org}" class="combo" aria-haspopup="listbox" aria-expanded="false"><span class="label">Loading…</span><i class="caret"></i></button>
    </div>`).join('');
  for (const org of state.orgs) setupMilestonePicker(org, onChange);
}

function setupMilestonePicker(org, onChange) {
  const button = targetButton(org);
  const menu = createMenu({
    anchor: button,
    getItems: () => {
      const counts = {};
      for (const p of visiblePRs()) {
        if (prOrg(p) !== org || !p.upstreamMilestone) continue;
        counts[normMs(p.upstreamMilestone)] = (counts[normMs(p.upstreamMilestone)] || 0) + 1;
      }
      return state.milestoneTitles[org].map(t => ({
        value: t,
        section: isVersion(t) ? 'Versions' : 'Other',
        badge: counts[normMs(t)] ? String(counts[normMs(t)]) : '',
      }));
    },
    isSelected: v => normMs(v) === normMs(state.targets[org]),
    onPick: async v => {
      state.targets = { ...state.targets, [org]: v };
      button.querySelector('.label').textContent = v;
      await saveSettings({ targets: state.targets });
      onChange();
    },
  });
  button.onclick = () => (menu.isOpen ? menu.close() : menu.open());
  button.onkeydown = e => {
    if (!menu.onKey(e) && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); menu.open(); }
  };
}

/** "☆ save as default" / "★ default" next to the Reviewer label. */
function paintDefaultToggle() {
  const r = typedReviewer();
  const a = $('saveDefault');
  const def = state.defaultReviewer;
  a.hidden = !r && !def;
  const isDefault = r && r.toLowerCase() === def.toLowerCase();
  a.classList.toggle('on', !!isDefault);
  a.textContent = isDefault ? '★ default' : r ? '☆ save as default' : `(default: ${def})`;
  a.title = isDefault ? 'Click to stop using this reviewer by default' : 'Use this reviewer by default';
}

/**
 * Reviewer box with saved names (default + recent). onInput(): the typed reviewer changed (no fetch);
 * onSubmit(): Enter pressed. Returns { refresh() } to re-render the suggestions after the list changes.
 */
export function setupReviewerPicker({ onInput, onSubmit }) {
  const input = $('reviewer');
  let filtering = false; // filter suggestions only after typing; on focus show every saved name
  const changed = () => { saveSettings({ reviewer: typedReviewer() }); paintDefaultToggle(); onInput(); };
  const menu = createMenu({
    anchor: input,
    getItems: () => {
      const q = filtering ? typedReviewer().toLowerCase() : '';
      return [...new Set([state.defaultReviewer, ...state.recentReviewers].filter(Boolean))]
        .filter(n => !q || n.toLowerCase().includes(q))
        .map(n => ({ value: n, hint: n === state.defaultReviewer ? '★ default' : '' }));
    },
    isSelected: v => v.toLowerCase() === typedReviewer().toLowerCase(),
    onPick: v => { input.value = v; changed(); },
    emptyText: 'No saved reviewers yet',
  });
  input.value = state.reviewer;
  input.onfocus = () => { filtering = false; if (state.defaultReviewer || state.recentReviewers.length) menu.open(); };
  input.onkeydown = e => { if (!menu.onKey(e) && e.key === 'Enter') { menu.close(); onSubmit(); } };
  input.oninput = () => { filtering = true; changed(); menu.open(); menu.resetActive(); menu.render(); };
  $('saveDefault').onclick = async e => {
    e.preventDefault();
    const r = typedReviewer();
    state.defaultReviewer = r === state.defaultReviewer ? '' : r; // click again to clear
    await saveSettings({ defaultReviewer: state.defaultReviewer });
    paintDefaultToggle();
  };
  paintDefaultToggle();
  return { refresh: () => { if (menu.isOpen) menu.render(); } };
}
