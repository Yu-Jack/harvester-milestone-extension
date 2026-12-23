import React from 'react';
import { groupPRs, orgLabel } from '@harvester-milestone/core';
import { PrRow } from './PrRow.jsx';

const hhmm = iso => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

export function formatMetaLine(last, shown, hidden) {
  if (!last) return '';
  const r = last.rate;
  return [
    `${shown.length} PRs`,
    hidden && `${hidden} bot hidden`,
    `updated ${hhmm(last.at)}${last.auto ? ' (auto)' : ''}`,
    r?.remaining != null && `API ${r.remaining}/${r.limit}`,
  ].filter(Boolean).join(' · ');
}

export function progressText(p) {
  if (!p) return 'Searching…';
  if (p.phase === 'search') return `Searching… ${p.found ? `${p.found} PRs found` : ''}`;
  return `${p.phase === 'details' ? 'Loading PR details' : 'Looking up upstream issues'} ${p.done} / ${p.total}`;
}

const sameSet = (a, b) =>
  [...a].map(x => x.toLowerCase()).sort().join() === [...b].map(x => x.toLowerCase()).sort().join();

function WhoLabel({ reviewer, teams, orgs }) {
  const orgNames = orgs.map(orgLabel).join(' + ');
  return (
    <>
      {reviewer ? <b>{reviewer}</b> : (!teams.length ? 'all PRs' : null)}
      {reviewer && teams.length > 0 && ' + '}
      {teams.length > 0 && (
        <>
          {teams.map((t, i) => (
            <React.Fragment key={t}>
              {i > 0 && ', '}
              <b>{t}</b>
            </React.Fragment>
          ))}
          {' '}team{teams.length > 1 ? 's' : ''}
        </>
      )}
      {' '}in {orgNames}
    </>
  );
}

export function StaleHint({ last, reviewer, teams, orgs }) {
  if (!last) return null;
  if (reviewer === last.reviewer && sameSet(teams, last.teams) && sameSet(orgs, last.orgs)) return null;
  return (
    <div className="hint">
      Showing <WhoLabel reviewer={last.reviewer} teams={last.teams} orgs={last.orgs} />. Press <b>Fetch</b> to load{' '}
      <WhoLabel reviewer={reviewer} teams={teams} orgs={orgs} />.
    </div>
  );
}

export function LoadingView({ orgs, reviewer, teams, progress }) {
  const pct = progress ? Math.round((progress.fraction || 0) * 100) : 0;
  return (
    <div className="msg">
      Loading open PRs in {orgs.map(orgLabel).join(' + ')}
      {reviewer ? <> for <b>{reviewer}</b></> : null}
      {teams.length > 0 ? (
        <>
          {' + '}
          {teams.map((t, i) => (
            <React.Fragment key={t}>
              {i > 0 && ', '}
              <b>{t}</b>
            </React.Fragment>
          ))}
          {' '}team{teams.length > 1 ? 's' : ''}
        </>
      ) : null}
      …
      <div className="progress">
        <div className="progress-fill" style={{ width: `${pct}%` }} />
      </div>
      <div className="progress-text">{progressText(progress)}</div>
    </div>
  );
}

function ReviewSummary({ prs }) {
  const waiting = prs.filter(p => p.myReview?.tier === 0).length;
  const done = prs.filter(p => p.myReview?.done).length;
  if (!waiting && !done) return null;
  return (
    <span className="done-count">
      {waiting > 0 && <b className="waiting">{waiting} waiting on you</b>}
      {waiting > 0 && done > 0 && ' · '}
      {done > 0 && `${done} reviewed`}
    </span>
  );
}

function MilestoneGroup({ group, target, team, isTarget = false, defaultOpen = false }) {
  return (
    <details className={isTarget ? 'target' : undefined} open={defaultOpen || undefined}>
      <summary>
        {isTarget && '🎯 '}
        {group.title}
        <ReviewSummary prs={group.prs} />
        <span className="count">{group.prs.length}</span>
      </summary>
      {group.prs.length > 0 ? (
        <ul>
          {group.prs.map(pr => (
            <PrRow key={`${pr.repository.nameWithOwner}#${pr.number}`} pr={pr} target={target} team={team} />
          ))}
        </ul>
      ) : (
        <div className="empty">No PRs for this milestone</div>
      )}
    </details>
  );
}

export function PrList({ prs, target, team }) {
  const g = groupPRs(prs, target);
  return (
    <>
      <MilestoneGroup key={`target:${g.target.title}`} group={g.target} target={target} team={team} isTarget defaultOpen />
      {g.others.length > 0 && (
        <>
          <div className="sep">Other milestones</div>
          {g.others.map(x => (
            <MilestoneGroup key={`other:${x.title}`} group={x} target={target} team={team} />
          ))}
        </>
      )}
      <div className="sep">No milestone</div>
      <MilestoneGroup key="none" group={g.none} target={target} team={team} />
    </>
  );
}
