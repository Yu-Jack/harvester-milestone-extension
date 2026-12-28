import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AUTO_FETCH_MINUTES,
  ORGS,
  RELEASES_URL,
  compareMs,
  defaultTarget,
  isBot,
  listPRs,
  mainRepoOf,
  matchPR,
  newerVersion,
  normMs,
  orgLabel,
  orgOf,
  parseSearchQuery,
  rate,
  upgradeLast,
  warmFrom,
} from '@harvester-milestone/core';
import { usePlatform } from '../platform.jsx';
import { installTooltips } from '../tooltip.js';
import { ExternalLink } from './Chips.jsx';
import { MilestonePickers } from './MilestonePickers.jsx';
import { OptionsView } from './OptionsView.jsx';
import { LoadingView, PrList, StaleHint, formatMetaLine } from './PrList.jsx';
import { ReviewerPicker } from './ReviewerPicker.jsx';
import { SearchBar } from './SearchBar.jsx';

const MILESTONES_TTL = 6 * 3600 * 1000;
const IS_MAC = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent);
const SEARCH_SHORTCUT = IS_MAC ? '⌘K' : 'Ctrl+K';

const prOrg = pr => pr.org || orgOf(pr.repository.nameWithOwner);

function normalizeOrgs(orgs) {
  const valid = (orgs || []).filter(o => ORGS[o]);
  return valid.length ? valid : ['harvester'];
}

export function MilestoneApp() {
  const platform = usePlatform();

  const [ready, setReady] = useState(false);
  const [token, setToken] = useState('');
  const [orgs, setOrgs] = useState(['harvester']);
  const [orgTab, setOrgTab] = useState('harvester');
  const [targets, setTargets] = useState({});
  const [reviewer, setReviewer] = useState('');
  const [defaultReviewer, setDefaultReviewer] = useState('');
  const [recentReviewers, setRecentReviewers] = useState([]);
  const [teams, setTeams] = useState({});
  const [withTeam, setWithTeam] = useState(false);
  const [hideBots, setHideBots] = useState(true);
  const [autoFetch, setAutoFetch] = useState(true);
  const [updateInfo, setUpdateInfo] = useState(null);
  const [last, setLast] = useState(null);
  const [openMilestones, setOpenMilestones] = useState({});
  const [msCache, setMsCache] = useState({});

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [metaFlashKey, setMetaFlashKey] = useState(0);
  const [showOptionsModal, setShowOptionsModal] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const busyRef = useRef(false);
  const lastAtRef = useRef(null);
  const searchInputRef = useRef(null);
  useEffect(() => { busyRef.current = busy; }, [busy]);
  useEffect(() => { lastAtRef.current = last?.at || null; }, [last]);

  const openSearch = useCallback(() => {
    setSearchOpen(true);
    requestAnimationFrame(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    });
  }, []);

  const closeSearch = useCallback(() => {
    setSearchQuery('');
    setSearchOpen(false);
    searchInputRef.current?.blur();
  }, []);

  // Global Cmd+K / Ctrl+K shortcut to open & focus PR search
  useEffect(() => {
    const onKeyDown = e => {
      if (showOptionsModal) return;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openSearch();
        return;
      }
      if (e.key === 'Escape' && (searchOpen || searchQuery) && document.activeElement !== searchInputRef.current) {
        e.preventDefault();
        closeSearch();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showOptionsModal, searchOpen, searchQuery, openSearch, closeSearch]);

  // Install instant tooltips once
  useEffect(() => installTooltips({ prefix: 'tip' }), []);

  // Load initial settings
  useEffect(() => {
    let alive = true;
    platform.getSettings().then(s => {
      if (!alive) return;
      const validOrgs = normalizeOrgs(s.orgs);
      const initialTab = validOrgs.includes(s.orgTab) ? s.orgTab : validOrgs[0];
      const openMs = {};
      for (const o of validOrgs) openMs[o] = s.msCache?.[o]?.titles || [];

      setToken(s.token || '');
      setOrgs(validOrgs);
      setOrgTab(initialTab);
      setTargets(s.targets || {});
      setDefaultReviewer(s.defaultReviewer || '');
      setReviewer(s.reviewer ?? s.defaultReviewer ?? '');
      setRecentReviewers(s.recentReviewers || []);
      setTeams(s.teams || {});
      setWithTeam(!!s.withTeam);
      setHideBots(s.hideBots !== false);
      setAutoFetch(s.autoFetch !== false);
      setUpdateInfo(s.update || null);
      setLast(s.last || null);
      setMsCache(s.msCache || {});
      setOpenMilestones(openMs);
      document.documentElement.style.setProperty('--fs', s.popupScale || 1);
      setReady(true);
    });
    return () => { alive = false; };
  }, [platform]);

  // Subscribe to settings changes (background refresh, options page saves, etc.)
  useEffect(() => {
    return platform.onSettingsChanged(changes => {
      if ('update' in changes) setUpdateInfo(changes.update);
      if ('popupScale' in changes) document.documentElement.style.setProperty('--fs', changes.popupScale || 1);
      if ('token' in changes) setToken(changes.token || '');
      if ('teams' in changes) setTeams(changes.teams || {});
      if ('defaultReviewer' in changes) setDefaultReviewer(changes.defaultReviewer || '');
      if ('reviewer' in changes && changes.reviewer !== undefined) setReviewer(changes.reviewer);
      if ('autoFetch' in changes) setAutoFetch(!!changes.autoFetch);
      if ('orgs' in changes) {
        const nextOrgs = normalizeOrgs(changes.orgs);
        setOrgs(nextOrgs);
        setOrgTab(prev => (nextOrgs.includes(prev) ? prev : nextOrgs[0]));
      }
      if ('last' in changes) {
        const next = upgradeLast(changes.last);
        if (next && !busyRef.current && next.at !== lastAtRef.current) {
          setLast(next);
          setMetaFlashKey(k => k + 1);
        }
      }
    });
  }, [platform]);

  // Fetch open milestones for stale orgs
  useEffect(() => {
    if (!ready) return;
    const stale = orgs.filter(o => !msCache[o] || Date.now() - msCache[o].at > MILESTONES_TTL);
    if (!stale.length) return;
    let alive = true;

    Promise.all(
      stale.map(async org => {
        try {
          const res = await fetch(`https://api.github.com/repos/${mainRepoOf(org)}/milestones?state=open&per_page=100`, {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          });
          if (!res.ok) return null;
          const titles = (await res.json()).map(m => m.title);
          return [org, titles];
        } catch {
          return null;
        }
      })
    ).then(results => {
      if (!alive) return;
      const updates = results.filter(Boolean);
      if (!updates.length) return;
      const nextOpen = { ...openMilestones };
      const nextCache = { ...msCache };
      for (const [org, titles] of updates) {
        nextOpen[org] = titles;
        nextCache[org] = { at: Date.now(), titles };
      }
      setOpenMilestones(nextOpen);
      setMsCache(nextCache);
      platform.saveSettings({ msCache: nextCache });
    });

    return () => { alive = false; };
  }, [ready, orgs, token]);

  // Compute milestone options per org & effective target
  const { milestoneTitles, effectiveTargets } = useMemo(() => {
    const titlesMap = {};
    const targetMap = { ...targets };
    for (const org of orgs) {
      const seen = new Map();
      const add = t => { if (t && !seen.has(normMs(t))) seen.set(normMs(t), t); };
      (openMilestones[org] || []).forEach(add);
      (last?.prs || []).filter(p => prOrg(p) === org).forEach(p => add(p.upstreamMilestone));
      add(targets[org]);
      const titles = [...seen.values()].sort(compareMs);
      titlesMap[org] = titles;
      if (!targetMap[org] || !seen.has(normMs(targetMap[org]))) {
        targetMap[org] = defaultTarget(titles);
      }
    }
    return { milestoneTitles: titlesMap, effectiveTargets: targetMap };
  }, [orgs, openMilestones, last, targets]);

  const typedReviewer = reviewer.trim().replace(/^@/, '');
  const configuredTeams = useMemo(() => orgs.map(o => teams[o]).filter(Boolean), [orgs, teams]);
  const activeTeams = useMemo(() => (token && withTeam ? configuredTeams : []), [token, withTeam, configuredTeams]);

  const visiblePRs = useMemo(
    () => (last?.prs || []).filter(p => !hideBots || !isBot(p)),
    [last, hideBots]
  );

  const multi = orgs.length > 1;
  const activeOrg = orgs.includes(orgTab) ? orgTab : orgs[0];
  const inTab = useCallback(p => !multi || prOrg(p) === activeOrg, [multi, activeOrg]);

  const searchTokens = useMemo(() => parseSearchQuery(searchQuery), [searchQuery]);
  const filteredVisiblePRs = useMemo(
    () => (searchTokens.length ? visiblePRs.filter(p => matchPR(p, searchTokens)) : visiblePRs),
    [visiblePRs, searchTokens]
  );

  const tabPRs = useMemo(() => visiblePRs.filter(inTab), [visiblePRs, inTab]);
  const shownPRs = useMemo(() => filteredVisiblePRs.filter(inTab), [filteredVisiblePRs, inTab]);
  const hiddenCount = useMemo(
    () => (last?.prs ? last.prs.filter(inTab).length - tabPRs.length : 0),
    [last, inTab, tabPRs]
  );
  const otherOrgMatches = useMemo(() => {
    if (!multi || !searchTokens.length) return [];
    return orgs
      .filter(o => o !== activeOrg)
      .map(org => ({ org, count: filteredVisiblePRs.filter(p => prOrg(p) === org).length }))
      .filter(x => x.count > 0);
  }, [multi, searchTokens, orgs, activeOrg, filteredVisiblePRs]);

  const handlePickMilestone = useCallback(async (org, value) => {
    const next = { ...effectiveTargets, [org]: value };
    setTargets(next);
    await platform.saveSettings({ targets: next });
  }, [effectiveTargets, platform]);

  const handleReviewerChange = useCallback(val => {
    setReviewer(val);
    platform.saveSettings({ reviewer: val.trim().replace(/^@/, '') });
  }, [platform]);

  const handleToggleDefaultReviewer = useCallback(async r => {
    const next = r === defaultReviewer ? '' : r;
    setDefaultReviewer(next);
    await platform.saveSettings({ defaultReviewer: next });
  }, [defaultReviewer, platform]);

  const handleSwitchTab = useCallback(async org => {
    if (org === activeOrg) return;
    setOrgTab(org);
    await platform.saveSettings({ orgTab: org });
    window.scrollTo(0, 0);
  }, [activeOrg, platform]);

  const fetchPRs = useCallback(async () => {
    if (busyRef.current) return;
    const rev = typedReviewer;
    const nextRecent = rev
      ? [rev, ...recentReviewers.filter(n => n.toLowerCase() !== rev.toLowerCase())].slice(0, 8)
      : recentReviewers;

    setReviewer(rev);
    setRecentReviewers(nextRecent);
    await platform.saveSettings({ reviewer: rev, recentReviewers: nextRecent });

    setBusy(true);
    setErrorMsg('');
    setProgress(null);

    const issueCache = await platform.loadIssueCache();
    let rafId = null;
    let pendingProgress = null;
    const onProgress = p => {
      pendingProgress = p;
      if (rafId == null) {
        rafId = requestAnimationFrame(() => {
          setProgress(pendingProgress);
          rafId = null;
        });
      }
    };

    try {
      const prs = await listPRs(token, {
        orgs,
        reviewer: rev,
        teams: activeTeams,
        cache: issueCache,
        warm: warmFrom(last, { orgs, reviewer: rev, teams: activeTeams }),
        onProgress,
      });
      const nextLast = { prs, reviewer: rev, orgs, teams: activeTeams, at: new Date().toISOString(), rate: { ...rate } };
      setLast(nextLast);
      await platform.saveSettings({ last: nextLast });
    } catch (err) {
      setErrorMsg(err?.message || String(err));
    } finally {
      if (rafId != null) cancelAnimationFrame(rafId);
      await platform.saveIssueCache(issueCache);
      setBusy(false);
    }
  }, [typedReviewer, recentReviewers, platform, token, orgs, activeTeams, last]);

  const currentVersion = platform.getVersion();
  const newer = platform.capabilities.updateBar ? newerVersion(updateInfo, currentVersion) : null;

  const teamSlug = [...new Set(configuredTeams.map(t => t.split('/')[1] || t))].join(' / ');
  const teamList = configuredTeams.join(', ');
  const metaTitle = !autoFetch
    ? 'Background refresh is off (Options).'
    : token
      ? `Refreshed in the background every ${AUTO_FETCH_MINUTES} minutes (same orgs / reviewer / teams). Fetch updates it now.`
      : 'Add a token in Options to refresh in the background.';

  const activeTeamForTab = last?.teams?.find(t => orgOf(t) === activeOrg);

  if (!ready) return null;

  return (
    <>
      {newer && (
        <div id="updateBar" className="update-bar">
          <span>
            <b>v{newer}</b> is available (you have v{currentVersion}).
          </span>
          <ExternalLink className="update-btn" href={RELEASES_URL}>Download</ExternalLink>
        </div>
      )}

      <header>
        <div className="bar">
          <MilestonePickers
            orgs={orgs}
            milestoneTitles={milestoneTitles}
            targets={effectiveTargets}
            visiblePRs={visiblePRs}
            prOrg={prOrg}
            onPick={handlePickMilestone}
          />
          <ReviewerPicker
            value={reviewer}
            defaultReviewer={defaultReviewer}
            recentReviewers={recentReviewers}
            onChange={handleReviewerChange}
            onSubmit={fetchPRs}
            onToggleDefault={handleToggleDefaultReviewer}
          />
          <button
            id="refresh"
            type="button"
            className={busy ? 'spin' : undefined}
            data-tip="Fetch PRs (Enter in the reviewer box also works)"
            onClick={fetchPRs}
          >
            <span>↻</span> Fetch
          </button>
        </div>

        <div className="tools">
          <label className="chk">
            <input
              type="checkbox"
              id="hideBots"
              checked={hideBots}
              onChange={async e => {
                const v = e.target.checked;
                setHideBots(v);
                await platform.saveSettings({ hideBots: v });
              }}
            />
            Hide bot PRs
          </label>

          {configuredTeams.length > 0 && (
            <label
              className={`chk${!token ? ' disabled' : ''}`}
              data-tip={
                token
                  ? `Also list PRs whose review is requested from ${teamList}. Needs a token with the read:org scope.`
                  : 'Team requests need a GitHub token with the read:org scope. Set one in Options.'
              }
            >
              <input
                type="checkbox"
                id="withTeam"
                disabled={!token}
                checked={Boolean(token && withTeam)}
                onChange={async e => {
                  const v = e.target.checked;
                  setWithTeam(v);
                  await platform.saveSettings({ withTeam: v });
                }}
              />
              <span>{token ? `Include ${teamSlug} team requests` : `${teamSlug} team: needs a token with read:org`}</span>
            </label>
          )}

          <span className="spacer" />

          <button
            type="button"
            className={`link-btn search-trigger${searchOpen || searchQuery ? ' on' : ''}`}
            data-tip={`Filter PRs by title, @author, #number, or repo (${SEARCH_SHORTCUT})`}
            onClick={() => (searchOpen && !searchQuery ? closeSearch() : openSearch())}
          >
            Search <kbd>{SEARCH_SHORTCUT}</kbd>
          </button>

          {platform.capabilities.openInTab && (
            <button type="button" className="link-btn" data-tip="Open in a tab" onClick={() => platform.openInTab?.()}>
              Open in tab
            </button>
          )}
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              if (platform.capabilities.inlineOptions) setShowOptionsModal(true);
              else platform.openOptions?.();
            }}
          >
            Options
          </button>
        </div>

        {(searchOpen || searchQuery) && (
          <SearchBar
            inputRef={searchInputRef}
            value={searchQuery}
            onChange={setSearchQuery}
            onClose={closeSearch}
            matched={shownPRs.length}
            total={tabPRs.length}
            shortcutLabel={SEARCH_SHORTCUT}
          />
        )}

        <div
          id="meta"
          key={metaFlashKey}
          className={metaFlashKey > 0 ? 'flash' : undefined}
          data-tip={metaTitle}
        >
          {!busy && last ? formatMetaLine(last, shownPRs, hiddenCount, searchTokens.length ? tabPRs.length : null) : ''}
        </div>

        {!busy && last && multi && (
          <nav id="orgTabs" className="org-tabs" role="tablist">
            {orgs.map(org => {
              const prs = filteredVisiblePRs.filter(p => prOrg(p) === org);
              const waiting = prs.filter(p => p.myReview?.tier === 0).length;
              const isOn = org === activeOrg;
              return (
                <button
                  key={org}
                  type="button"
                  className={`org-tab${isOn ? ' on' : ''}`}
                  role="tab"
                  aria-selected={isOn}
                  onClick={() => handleSwitchTab(org)}
                >
                  {orgLabel(org)}
                  <span className="count">{prs.length}</span>
                  {waiting > 0 && (
                    <span className="waiting" data-tip={`${waiting} waiting on you`}>● {waiting}</span>
                  )}
                </button>
              );
            })}
          </nav>
        )}
      </header>

      <main id="out">
        {busy ? (
          <LoadingView orgs={orgs} reviewer={typedReviewer} teams={activeTeams} progress={progress} />
        ) : errorMsg ? (
          <>
            <div className="msg err">{errorMsg}</div>
            {last && last.reviewer === typedReviewer && (
              <>
                <div className="sep">Last result</div>
                <PrList
                  prs={shownPRs}
                  target={effectiveTargets[activeOrg] || ''}
                  team={activeTeamForTab}
                  searchQuery={searchQuery}
                  searchTokens={searchTokens}
                  otherOrgMatches={otherOrgMatches}
                  onSwitchOrg={handleSwitchTab}
                />
              </>
            )}
          </>
        ) : !last ? (
          <div className="msg">Pick a milestone, optionally a reviewer, then press <b>Fetch</b>.</div>
        ) : (
          <>
            <StaleHint last={last} reviewer={typedReviewer} teams={activeTeams} orgs={orgs} />
            <PrList
              prs={shownPRs}
              target={effectiveTargets[activeOrg] || ''}
              team={activeTeamForTab}
              searchQuery={searchQuery}
              searchTokens={searchTokens}
              otherOrgMatches={otherOrgMatches}
              onSwitchOrg={handleSwitchTab}
            />
          </>
        )}
      </main>

      {showOptionsModal && (
        <div
          className="modal-backdrop"
          onMouseDown={e => { if (e.target === e.currentTarget) setShowOptionsModal(false); }}
        >
          <div className="modal-panel" role="dialog" aria-modal="true" aria-label="Options">
            <div className="modal-head">
              <h2>Options</h2>
              <button type="button" className="modal-close" onClick={() => setShowOptionsModal(false)}>Close</button>
            </div>
            <OptionsView embedded />
          </div>
        </div>
      )}
    </>
  );
}
