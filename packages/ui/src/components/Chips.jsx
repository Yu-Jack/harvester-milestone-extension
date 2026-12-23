import React from 'react';
import { mainRepoOf, normMs, orgLabel, orgOf } from '@harvester-milestone/core';
import { usePlatform } from '../platform.jsx';

export const shortRepo = repo => repo.split('/')[1];

export function ExternalLink({ href, className, tip, children }) {
  const platform = usePlatform();
  const handleClick = e => {
    if (platform.kind === 'desktop') {
      e.preventDefault();
      platform.openExternal(href);
    }
  };
  return (
    <a className={className} href={href} target="_blank" rel="noreferrer" data-tip={tip} onClick={handleClick}>
      {children}
    </a>
  );
}

export function UpstreamChip({ pr, target }) {
  const up = pr.upstream;
  if (!up) {
    return (
      <span
        className="chip warn"
        data-tip={`No ${orgLabel(orgOf(pr.repository.nameWithOwner))} issue in linked issues or the PR body`}
      >
        No upstream issue
      </span>
    );
  }
  const ms = pr.upstreamMilestone;
  const cls = !ms ? 'warn' : normMs(ms) === normMs(target) ? 'ok' : 'other';
  const repo = up.repository.nameWithOwner === mainRepoOf(up.repository.nameWithOwner)
    ? ''
    : shortRepo(up.repository.nameWithOwner);
  return (
    <ExternalLink className={`chip ${cls}`} href={up.url} tip={up.title}>
      ⬆ {repo}#{up.number} · {ms || 'No milestone yet'}
    </ExternalLink>
  );
}

export function MyReviewChips({ rv }) {
  if (!rv) return null;
  const updated = (
    <span className="chip warn" data-tip="The author pushed commits after your review">
      🔄 Updated since your review
    </span>
  );
  if (rv.dismissed) {
    const what = { APPROVED: 'Approval', CHANGES_REQUESTED: 'Changes request' }[rv.dismissed] || 'Review';
    return (
      <>
        <span className="chip info" data-tip={`Your ${what.toLowerCase()} was dismissed (usually by a new push)`}>
          ⊘ {what} dismissed
        </span>
        {updated}
      </>
    );
  }
  if (rv.state === 'CHANGES_REQUESTED') {
    return (
      <>
        <span className="chip bad" data-tip="You requested changes">✗ Changes requested</span>
        {rv.updated && updated}
      </>
    );
  }
  if (rv.state === 'APPROVED') {
    return <span className="chip ok" data-tip="You approved this PR">✓ Approved</span>;
  }
  if (rv.replied) {
    return (
      <span className="chip warn" data-tip="The author wrote something after your latest comment">
        💬 Author replied
      </span>
    );
  }
  if (rv.commented) {
    return (
      <span className="chip other" data-tip="You commented and nothing new from the author since">
        💬 Commented
      </span>
    );
  }
  return null;
}

const REVIEW_ICON = { APPROVED: '✓', CHANGES_REQUESTED: '✗', COMMENTED: '💬', DISMISSED: '⊘' };
const REVIEW_ORDER = ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED', 'COMMENTED'];

function reviewerLine(r) {
  if (r.state !== 'DISMISSED') return `${REVIEW_ICON[r.state] || '•'} ${r.login}`;
  return r.was ? `${REVIEW_ICON[r.was]} ${r.login} (stale)` : `⊘ ${r.login} (dismissed)`;
}

export function ReviewersChip({ reviewers }) {
  if (!reviewers?.length) return null;
  const count = s => reviewers.filter(r => r.state === s).length;
  const parts = [];
  const approved = count('APPROVED');
  const changes = count('CHANGES_REQUESTED');
  const dismissed = count('DISMISSED');
  const commented = count('COMMENTED');
  if (approved) parts.push(<span key="ok" className="rv-ok">✓ {approved}</span>);
  if (changes) parts.push(<span key="bad" className="rv-bad">✗ {changes}</span>);
  if (dismissed) parts.push(<span key="stale" className="rv-stale">{dismissed} stale</span>);
  if (commented) parts.push(<span key="cmt">💬 {commented}</span>);
  if (!parts.length) return null;

  const sorted = [...reviewers].sort((a, b) => REVIEW_ORDER.indexOf(a.state) - REVIEW_ORDER.indexOf(b.state));
  const tip = sorted.map(reviewerLine).join('\n');

  return (
    <span className="chip other" data-tip={tip}>
      {parts.map((part, idx) => (
        <React.Fragment key={part.key}>
          {idx > 0 && ' · '}
          {part}
        </React.Fragment>
      ))}
    </span>
  );
}

export function TeamChip({ pr, team }) {
  if (!pr.viaTeam) return null;
  const t = team || 'team';
  return (
    <span className="chip team" data-tip={`Review requested from the ${t} team, not you personally`}>
      👥 {t.split('/').pop()}
    </span>
  );
}

export function ReReviewChip({ rv }) {
  if (!rv?.reReview || rv.tier === 0) return null;
  return (
    <span className="chip info" data-tip="You reviewed this before and your review is requested again">
      ↻ Re-review
    </span>
  );
}
