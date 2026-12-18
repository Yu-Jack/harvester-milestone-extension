const $ = id => document.getElementById(id);
chrome.storage.local.get(['token', 'defaultReviewer']).then(({ token, defaultReviewer }) => {
  if (token) $('token').value = token;
  if (defaultReviewer) $('defaultReviewer').value = defaultReviewer;
});
$('save').onclick = async () => {
  const defaultReviewer = $('defaultReviewer').value.trim().replace(/^@/, '');
  await chrome.storage.local.set({ token: $('token').value.trim(), defaultReviewer, ...(defaultReviewer && { reviewer: defaultReviewer }) });
  $('status').textContent = 'Saved';
  setTimeout(() => ($('status').textContent = ''), 1500);
};
