import React from 'react';
import { highlightTerms } from '@harvester-milestone/core';
import { ExternalLink, MyReviewChips, ReReviewChip, ReviewersChip, shortRepo, TeamChip, UpstreamChip } from './Chips.jsx';

function ago(iso) {
  const d = (Date.now() - new Date(iso)) / 86400000;
  return d < 1 ? 'today' : d < 2 ? '1 day ago' : `${Math.floor(d)} days ago`;
}

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function Highlight({ text, terms }) {
  if (!text || !terms?.length) return text || null;
  const pattern = [...terms].sort((a, b) => b.length - a.length).map(escapeRe).join('|');
  if (!pattern) return text;
  const parts = String(text).split(new RegExp(`(${pattern})`, 'gi'));
  return parts.map((part, i) =>
    i % 2 === 1 ? <mark key={i} className="search-hl">{part}</mark> : part
  );
}

export function PrRow({ pr, target, team, searchTokens }) {
  const rv = pr.myReview;
  const titleTerms = highlightTerms(searchTokens, 'title');
  const authorTerms = highlightTerms(searchTokens, 'author');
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
        <Highlight text={pr.title} terms={titleTerms} />
      </ExternalLink>
      <div className="sub">
        <UpstreamChip pr={pr} target={target} />
        <MyReviewChips rv={rv} />
        <ReviewersChip reviewers={pr.reviewers} />
        <TeamChip pr={pr} team={team} />
        <ReReviewChip rv={rv} />
        <span>@<Highlight text={pr.author?.login} terms={authorTerms} /></span>
        <span>{ago(pr.updatedAt)}</span>
        {extra.map((x, i) => <span key={i}>{x}</span>)}
      </div>
    </li>
  );
}
