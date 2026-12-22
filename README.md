# Harvester Upstream Milestone (Chrome extension)

Harvester and Longhorn: pick one or both orgs in Options. Both keep their issues and milestones in one main repo
(`harvester/harvester`, `longhorn/longhorn`); PRs in the other repos point at those issues.

Install: chrome://extensions → Developer mode → Load unpacked → pick this folder.
Update: `git pull` in this folder, then Reload (in the popup's update notice, or on chrome://extensions).
The extension checks every 6 hours whether `manifest.json` on `main` has a newer `version`; if so the toolbar
icon gets a `↑` badge and the popup says how to update. (Copies pulled before the update check was added don't check: pull once by hand.)

Releasing: bump `version` in `manifest.json` (e.g. 0.1.0 → 0.2.0) in the commit you want users to pull, and push.
Commits that don't bump it (README, docs) don't notify anyone.
No token needed (public repos, unauthenticated REST API: 60 requests/hour, issue lookups cached 30 min).
If you hit the limit, add a token on the Options page — a fine-grained PAT with Public repositories (read-only) is enough.

- Popup: enter milestone (e.g. v1.10.0) + optional reviewer → PRs grouped by the milestone of their upstream issue.
  With both orgs: a milestone picker per org in the header (versions differ: Harvester v1.10.0 vs Longhorn v1.14.0),
  and the results in a tab per org (PR count, `● N` waiting on you); the last tab is remembered. The searches still take one query each (`org:harvester org:longhorn …` is OR'ed by GitHub).
  Order: target, other milestones (newest version first, then Planning etc.), "No milestone yet" last.
  Draft PRs are excluded. With a reviewer: `user-review-requested:<name>` + `reviewed-by:<name>`.
- PR page: badge at the end of the "X wants to merge … into …" line, e.g. `⬆ Upstream #12118 · v1.11.0`
  (green = matches the target milestone, gray = another milestone, yellow = no milestone / no issue).

Upstream issue lookup: linked issues (closingIssuesReferences) → refs in the issue section → any ref in the body.
Issue section by template: "Related Issue(s)" (Harvester), "Which issue(s) this PR fixes" and "### Issue" (Longhorn).
Only issues in the PR's own org count; the first non-[EPIC] issue is the primary one. A bare `#N` in the issue section
of a repo with issues turned off (most sub-repos) means the main repo's issue; elsewhere, or as `PR #N`, it stays in
the PR's repo. Bare `#N` in bot PRs (release notes) are ignored.
- Issue page: a line above the issue body lists PRs whose body references this issue (search `org:<org> is:pr <N> in:body`),
  e.g. `⬇ PRs #12543 #12539 +1 mention` (green open, gray draft, purple merged, red closed).
  Listed = the issue is in the PR's Related Issue section (or anywhere in the body if it has none); PRs that only mention it in
  other text go into "+N mentions" (hover for the list). Uses the search quota, not the 60/hour core quota.
- With a reviewer set, each milestone group is ordered by what that reviewer needs to do:
  1. Waiting on you: `✗ Changes requested` + `🔄 Updated since your review` (head commit changed),
     `⊘ Approval dismissed` + `🔄 Updated since your review` (stale approval dismissed by a push), or
     `💬 Author replied` (you only commented, and the author wrote something after your latest comment)
  2. To review: new requests and `↻ Re-review`
  3. Done (dimmed): `✓ Approved`, `✗ Changes requested` with no new commits, or `💬 Commented`
  Approved PRs stay "done" even after new commits unless the review is requested again.
  Comment-only (token only): your latest review, thread reply or conversation comment is compared by time with the
  latest review request to you (or the team) and the author's latest review / comment. Requested again after it →
  `↻ Re-review`; author wrote after it → `💬 Author replied`; neither → `💬 Commented`. New pushes alone don't
  count. Not applied to your own PRs. Without a token, comment-only reviews don't count.
- Team requests: set a team per org (e.g. `harvester/dev`, `longhorn/dev`) in Options, then tick "Include dev team requests" in the popup to
  also list PRs whose review is requested from that team. They get a `👥 dev` tag and sort after personal requests.
  Requires a token with the `read:org` scope (GitHub search silently ignores teams it can't see); without a token
  the option is grayed out.
- Reviewers chip (popup rows), e.g. `✓ 1 · ✗ 1 · 2 stale · 💬 1`: people who submitted any review (approve,
  request changes, comment, inline comments), excluding bots and the PR author, counted by their latest state.
  `stale` = an approve / request changes that was dismissed (usually by a new push); zero counts are left out.
  Hover for names, e.g. `✓ alice (stale)` for a dismissed approval.
  Hidden when nobody reviewed yet, and without a token (needs GraphQL review data). Within each tier, PRs others
  already reviewed sort after the unreviewed ones: personal → personal reviewed → team → team reviewed.
- Background refresh (Options, on by default, token only): re-fetches the popup's last result every 20 minutes;
  turning it off removes the alarm.
- Text size (Options): two sliders, 80–150%, for the popup (fonts and width; next time it opens) and for the badges
  on GitHub pages (applied to open tabs right away). Every font size is `calc(Npx * var(--fs))`, so ratios stay.

## Speed (with a token)

A refresh is ~2–2.5 s when the previous result was for the same query, ~4–5 s otherwise (both orgs, ~230 PRs).
- Search pages carry ids only and are all requested at once: GitHub's cursors are `base64("cursor:<offset>")`, so
  pages 2–3 don't wait for page 1 (empty pages past the end are cheap). Fixed `sort:created-desc` keeps pages from overlapping.
- Details load 10 PRs per `nodes(ids:)` query, up to 40 queries in flight (latency grows with nodes per query).
- Each detail batch resolves its upstream issue refs right away instead of after all batches.
- Warm start: the previous result's PR ids and body refs (`pr.id`, `pr.refs`) start loading alongside the searches,
  so only PRs new since then wait for the search. The list is still exactly what the searches return.

## Code layout

```
manifest.json
src/
  lib/          GitHub data layer (ES modules, no DOM)
    config.js       orgs (main repos), cache TTL, concurrency, background refresh interval
    github.js       gql / rest helpers, rate-limit errors
    refs.js         find issue refs in a PR body
    upstream.js     PR -> upstream issue + milestone
    reviews.js      your review state, review tiers, reviewer summary
    pulls.js        list open PRs, single PR lookup
    issue-prs.js    issue -> PRs that fix or mention it
    milestones.js   milestone sorting, default target
    group.js        group PRs by milestone
    index.js        public API used by popup / background
  shared/       storage.js (settings + issue cache), tooltip.js
  background/   service worker answering the content script
  popup/        popup UI: state, render, chips, pickers, menu
  options/      options page
  content/      PR / issue page badges (classic scripts sharing window.HUM)
```
