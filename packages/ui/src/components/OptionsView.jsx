import React, { useEffect, useState } from 'react';
import { AUTO_FETCH_MINUTES, ORGS, ORG_IDS, parseTeam } from '@harvester-milestone/core';
import { usePlatform } from '../platform.jsx';

export function OptionsView({ embedded = false, onSaved }) {
  const platform = usePlatform();
  const [loaded, setLoaded] = useState(false);
  const [orgs, setOrgs] = useState(['harvester']);
  const [defaultReviewer, setDefaultReviewer] = useState('');
  const [teams, setTeams] = useState({});
  const [token, setToken] = useState('');
  const [autoFetch, setAutoFetch] = useState(true);
  const [popupScale, setPopupScale] = useState(100);
  const [pageScale, setPageScale] = useState(100);
  const [status, setStatus] = useState({ text: '', error: false });

  useEffect(() => {
    let alive = true;
    platform
      .getSettings(['token', 'defaultReviewer', 'orgs', 'teams', 'popupScale', 'pageScale', 'autoFetch'])
      .then(s => {
        if (!alive) return;
        setToken(s.token || '');
        setDefaultReviewer(s.defaultReviewer || '');
        setOrgs(s.orgs?.length ? s.orgs : ['harvester']);
        setTeams(s.teams || {});
        setAutoFetch(!!s.autoFetch);
        setPopupScale(Math.round((s.popupScale || 1) * 100));
        setPageScale(Math.round((s.pageScale || 1) * 100));
        setLoaded(true);
      });
    return () => { alive = false; };
  }, [platform]);

  const flash = (text, error = false) => {
    setStatus({ text, error });
    if (!error) setTimeout(() => setStatus(cur => (cur.text === text ? { text: '', error: false } : cur)), 1500);
  };

  const toggleOrg = orgId => {
    setOrgs(prev => (prev.includes(orgId) ? prev.filter(o => o !== orgId) : [...prev, orgId]));
  };

  const handleAutoFetchChange = async checked => {
    setAutoFetch(checked);
    await platform.saveSettings({ autoFetch: checked });
  };

  const commitScale = async (key, pct) => {
    await platform.saveSettings({ [key]: pct / 100 });
  };

  const handleSave = async () => {
    const reviewer = defaultReviewer.trim().replace(/^@/, '');
    if (!orgs.length) return flash('Pick at least one org', true);
    const newTeams = {};
    for (const org of ORG_IDS) {
      const parsed = parseTeam(teams[org] || '', org);
      if (parsed === null) return flash(`${ORGS[org].label} team must look like ${org}/team-slug`, true);
      if (parsed) newTeams[org] = parsed;
    }
    setTeams(newTeams);
    setDefaultReviewer(reviewer);
    await platform.saveSettings({
      orgs,
      teams: newTeams,
      token: token.trim(),
      defaultReviewer: reviewer,
      ...(reviewer ? { reviewer } : {}),
    });
    flash('Saved');
    onSaved?.();
  };

  if (!loaded) return <div className={embedded ? 'options-form' : 'options-page'}>Loading…</div>;

  const isDesktop = platform.kind === 'desktop';

  return (
    <div className={embedded ? 'options-form' : 'options-page options-form'}>
      {!embedded && <h2>Harvester Upstream Milestone</h2>}

      <label className="opt-label">Orgs</label>
      <div className="orgs">
        {ORG_IDS.map(o => (
          <label key={o}>
            <input type="checkbox" checked={orgs.includes(o)} onChange={() => toggleOrg(o)} /> {ORGS[o].label}
          </label>
        ))}
      </div>
      <div className="opt-hint">
        With several, the header has a milestone picker per org, and shows the results in a tab per org.
      </div>

      <label className="opt-label" htmlFor="defaultReviewer">Default reviewer (optional)</label>
      <input
        id="defaultReviewer"
        type="text"
        placeholder="your GitHub username"
        spellCheck={false}
        autoComplete="off"
        value={defaultReviewer}
        onChange={e => setDefaultReviewer(e.target.value)}
      />
      <div className="opt-hint">
        Filled into the Reviewer box. You can also set it from the main view with “☆ save as default”.
      </div>

      <label className="opt-label">Teams (optional)</label>
      <div>
        {ORG_IDS.map(o => (
          <div className="team-row" key={o}>
            <span>{ORGS[o].label}</span>
            <input
              type="text"
              placeholder={`${o}/dev`}
              spellCheck={false}
              autoComplete="off"
              value={teams[o] || ''}
              onChange={e => setTeams(prev => ({ ...prev, [o]: e.target.value }))}
            />
          </div>
        ))}
      </div>
      <div className="opt-hint">
        One per org (org/team-slug, or just the slug). Lets the app also list PRs whose review is requested from these teams.{' '}
        <b>Requires a token with the <code>read:org</code> scope</b> (classic token): GitHub hides org teams otherwise,
        so without such a token the option stays disabled.
      </div>

      <label className="opt-label" htmlFor="token">GitHub token (optional)</label>
      <input
        id="token"
        type="password"
        placeholder="github_pat_… or ghp_…"
        autoComplete="off"
        value={token}
        onChange={e => setToken(e.target.value)}
      />
      <div className="opt-hint">
        Not needed: Harvester and Longhorn repos are public, so the app works without a token at GitHub&apos;s
        unauthenticated limit of 60 requests/hour (issue lookups are cached for 30 minutes).
        Add one only if you hit that limit: GitHub → Settings → Developer settings → Fine-grained tokens → Repository access{' '}
        <b>Public repositories</b>, add <b>no permissions</b>. Leave empty to go back to no token.
        You can also paste the output of <code>gh auth token</code>.{' '}
        {isDesktop
          ? 'It is stored locally on this machine (encrypted via OS keychain/DPAPI when available).'
          : 'It is stored only in this browser (chrome.storage.local).'}
      </div>

      <label className="opt-label">Background refresh</label>
      <label className="check">
        <input type="checkbox" checked={autoFetch} onChange={e => handleAutoFetchChange(e.target.checked)} />
        <span>Refresh the last result every {AUTO_FETCH_MINUTES} minutes</span>
      </label>
      <div className="opt-hint">
        Re-fetches what was last shown (same orgs / reviewer / teams), so it&apos;s up to date when you check it.
        Needs a token (about 40–60 GraphQL points per refresh, out of 5000/hour). Saved right away.
      </div>

      <label className="opt-label" htmlFor="popupScale">
        {isDesktop ? 'App text size' : 'Popup text size'}
      </label>
      <div className="scale">
        <input
          id="popupScale"
          type="range"
          min="80"
          max="150"
          step="5"
          value={popupScale}
          onChange={e => setPopupScale(Number(e.target.value))}
          onMouseUp={e => commitScale('popupScale', Number(e.currentTarget.value))}
          onKeyUp={e => commitScale('popupScale', Number(e.currentTarget.value))}
          onTouchEnd={e => commitScale('popupScale', Number(e.currentTarget.value))}
        />
        <output>{popupScale}%</output>
        <button type="button" onClick={() => { setPopupScale(100); commitScale('popupScale', 100); }}>Reset</button>
      </div>
      <div className="opt-hint">
        Scales every font size{isDesktop ? ' in the app.' : ' in the popup (and its width). Applies the next time you open the popup.'}
      </div>

      {platform.capabilities.pageScale && (
        <>
          <label className="opt-label" htmlFor="pageScale">GitHub page badge text size</label>
          <div className="scale">
            <input
              id="pageScale"
              type="range"
              min="80"
              max="150"
              step="5"
              value={pageScale}
              onChange={e => setPageScale(Number(e.target.value))}
              onMouseUp={e => commitScale('pageScale', Number(e.currentTarget.value))}
              onKeyUp={e => commitScale('pageScale', Number(e.currentTarget.value))}
              onTouchEnd={e => commitScale('pageScale', Number(e.currentTarget.value))}
            />
            <output>{pageScale}%</output>
            <button type="button" onClick={() => { setPageScale(100); commitScale('pageScale', 100); }}>Reset</button>
          </div>
          <div className="opt-hint">
            The upstream milestone badge on PR pages and the PR list on issue pages. Applies right away to open GitHub tabs.
          </div>
        </>
      )}

      <div>
        <button type="button" className="opt-save" onClick={handleSave}>Save</button>
        {status.text && <span className={`opt-status${status.error ? ' err' : ''}`}>{status.text}</span>}
      </div>
    </div>
  );
}
