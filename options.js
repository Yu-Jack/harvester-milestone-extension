const input = document.getElementById('token');
chrome.storage.local.get('token').then(({ token }) => { if (token) input.value = token; });
document.getElementById('save').onclick = async () => {
  await chrome.storage.local.set({ token: input.value.trim() });
  const s = document.getElementById('status');
  s.textContent = 'Saved';
  setTimeout(() => (s.textContent = ''), 1500);
};
