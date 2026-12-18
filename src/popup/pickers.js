// The milestone and reviewer dropdowns.

import { compareMs, defaultTarget, isVersion, normMs } from '../lib/index.js';
import { saveSettings } from '../shared/storage.js';
import { createMenu } from './menu.js';
import { $, state, typedReviewer, visiblePRs } from './state.js';

/** Milestone options = open milestones ∪ milestones seen on upstream issues ∪ the saved target. */
export function refreshMilestoneOptions() {
  const seen = new Map();
  const add = t => { if (t && !seen.has(normMs(t))) seen.set(normMs(t), t); };
  state.openMilestones.forEach(add);
  (state.last?.prs || []).forEach(p => add(p.upstreamMilestone));
  add(state.target);
  state.milestoneTitles = [...seen.values()].sort(compareMs);
  if (!state.target || !seen.has(normMs(state.target))) state.target = defaultTarget(state.milestoneTitles);
  $('targetLabel').textContent = state.target || 'Loading…';
}

/** onChange(): called after a milestone is picked (only regroups, no fetch). */
export function setupMilestonePicker(onChange) {
  const menu = createMenu({
    anchor: $('target'),
    getItems: () => {
      const counts = {};
      for (const p of visiblePRs()) if (p.upstreamMilestone) counts[normMs(p.upstreamMilestone)] = (counts[normMs(p.upstreamMilestone)] || 0) + 1;
      return state.milestoneTitles.map(t => ({
        value: t,
        section: isVersion(t) ? 'Versions' : 'Other',
        badge: counts[normMs(t)] ? String(counts[normMs(t)]) : '',
      }));
    },
    isSelected: v => normMs(v) === normMs(state.target),
    onPick: async v => {
      state.target = v;
      $('targetLabel').textContent = v;
      await saveSettings({ target: v });
      onChange();
    },
  });
  $('target').onclick = () => (menu.isOpen ? menu.close() : menu.open());
  $('target').onkeydown = e => {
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
