const $ = id => document.getElementById(id);
chrome.storage.local.get(['token', 'defaultReviewer', 'team']).then(({ token, defaultReviewer, team }) => {
  if (team) $('team').value = team;
  if (token) $('token').value = token;
  if (defaultReviewer) $('defaultReviewer').value = defaultReviewer;
});
$('save').onclick = async () => {
  const defaultReviewer = $('defaultReviewer').value.trim().replace(/^@/, '');
  const team = $('team').value.trim().replace(/^@/, '').replace(/^https:\/\/github\.com\/orgs\/([^/]+)\/teams\/([^/]+).*/, '$1/$2');
  if (team && !/^[\w.-]+\/[\w.-]+$/.test(team)) { $('status').textContent = 'Team must look like org/team-slug'; return; }
  $('team').value = team;
  await chrome.storage.local.set({ team, token: $('token').value.trim(), defaultReviewer, ...(defaultReviewer && { reviewer: defaultReviewer }) });
  $('status').textContent = 'Saved';
  setTimeout(() => ($('status').textContent = ''), 1500);
};
