import React from 'react';
import { ExternalLink, MyReviewChips, ReReviewChip, ReviewersChip, shortRepo, TeamChip, UpstreamChip } from './Chips.jsx';

function ago(iso) {
  const d = (Date.now() - new Date(iso)) / 86400000;
  return d < 1 ? 'today' : d < 2 ? '1 day ago' : `${Math.floor(d)} days ago`;
}

export function PrRow({ pr, target, team }) {
  const rv = pr.myReview;
  const extra = [];
  if (pr.issues?.length > 1) {
    extra.push(`also #${pr.issues.filter(i => i.url !== pr.upstream.url).map(i => i.number).join(', #')}`);
  }
  if (pr.milestone?.title) {
    extra.push(`PR ms ${pr.milestone.title}`);
  }

  return (
    <li className={rv?.done ? 'done' : undefined}>
      <ExternalLink className="pr" href={pr.url} tip={pr.title}>
        <span className="repo">{shortRepo(pr.repository.nameWithOwner)}#{pr.number}</span>
        {pr.title}
      </ExternalLink>
      <div className="sub">
        <UpstreamChip pr={pr} target={target} />
        <MyReviewChips rv={rv} />
        <ReviewersChip reviewers={pr.reviewers} />
        <TeamChip pr={pr} team={team} />
        <ReReviewChip rv={rv} />
        <span>@{pr.author?.login}</span>
        <span>{ago(pr.updatedAt)}</span>
        {extra.map((x, i) => <span key={i}>{x}</span>)}
      </div>
    </li>
  );
}
