import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrowserWindow, app, ipcMain, safeStorage, shell } from 'electron';
import {
  AUTO_FETCH_MINUTES,
  DEFAULTS,
  UPDATE_CHECK_HOURS,
  latestVersion,
  listPRs,
  rate,
  upgradeSetting,
} from '@harvester-milestone/core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
app.setName('Harvester Upstream Milestone');

// ---------- Local JSON store (with OS keychain/DPAPI encryption for GitHub token) ----------

function getStorePath() {
  return path.join(app.getPath('userData'), 'store.json');
}

function readRawStore() {
  try {
    return JSON.parse(fs.readFileSync(getStorePath(), 'utf8'));
  } catch {
    return {};
  }
}

function writeRawStore(data) {
  const file = getStorePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
  fs.renameSync(tmp, file);
}

function decryptToken(raw) {
  if (raw.tokenEncrypted && safeStorage.isEncryptionAvailable()) {
    try {
      return safeStorage.decryptString(Buffer.from(raw.tokenEncrypted, 'base64'));
    } catch {
      return '';
    }
  }
  return raw.token || '';
}

function getSettings(keys = Object.keys(DEFAULTS)) {
  const raw = readRawStore();
  return Object.fromEntries(
    keys.map(k => {
      if (k === 'token') return ['token', decryptToken(raw)];
      return [k, upgradeSetting(k, raw[k], raw) ?? DEFAULTS[k]];
    })
  );
}

function broadcastChanges(changes) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('store:changed', changes);
  }
}

function saveSettings(values) {
  const raw = readRawStore();
  const next = { ...raw };
  for (const [key, val] of Object.entries(values)) {
    if (key === 'token') {
      if (val && safeStorage.isEncryptionAvailable()) {
        next.tokenEncrypted = safeStorage.encryptString(val).toString('base64');
        delete next.token;
      } else {
        delete next.tokenEncrypted;
        next.token = val || '';
      }
    } else {
      next[key] = val;
    }
  }
  writeRawStore(next);
  broadcastChanges(values);
  if ('autoFetch' in values) syncAutoFetchTimer();
}

function loadRawIssueCache() {
  const raw = readRawStore();
  return raw.issueCache || {};
}

function saveRawIssueCache(obj) {
  const raw = readRawStore();
  raw.issueCache = obj;
  writeRawStore(raw);
}

// ---------- Background refresh timer ----------

let autoFetchTimer = null;

async function runAutoFetch() {
  const { token, last, autoFetch: on } = getSettings(['token', 'last', 'autoFetch']);
  if (!on || !token || !last) return;
  const { reviewer, orgs, teams } = last;
  try {
    const prs = await listPRs(token, { orgs, reviewer, teams, warm: last.prs });
    const { last: now } = getSettings(['last']);
    if (now && now.at > last.at) return;
    saveSettings({
      last: { prs, reviewer, orgs, teams, at: new Date().toISOString(), rate: { ...rate }, auto: true },
    });
  } catch (e) {
    console.warn('auto fetch failed:', e?.message || e);
  }
}

function syncAutoFetchTimer() {
  if (autoFetchTimer) {
    clearInterval(autoFetchTimer);
    autoFetchTimer = null;
  }
  const { autoFetch: on } = getSettings(['autoFetch']);
  if (on) {
    autoFetchTimer = setInterval(runAutoFetch, AUTO_FETCH_MINUTES * 60 * 1000);
  }
}

// ---------- Update check (GitHub Releases) ----------

let updateCheckTimer = null;

async function checkForUpdate({ force = false } = {}) {
  const { token, update } = getSettings(['token', 'update']);
  if (!force && update?.checkedAt && Date.now() - update.checkedAt < UPDATE_CHECK_HOURS * 3600 * 1000) return;
  try {
    saveSettings({ update: { latest: await latestVersion(token), checkedAt: Date.now() } });
  } catch (e) {
    console.warn('update check failed:', e?.message || e);
  }
}

function startUpdateCheckTimer() {
  checkForUpdate();
  updateCheckTimer = setInterval(() => checkForUpdate({ force: true }), UPDATE_CHECK_HOURS * 3600 * 1000);
}

// ---------- BrowserWindow ----------

function createWindow() {
  const iconPath = path.join(__dirname, 'icon.png');
  const win = new BrowserWindow({
    width: 920,
    height: 760,
    minWidth: 520,
    minHeight: 480,
    title: 'Harvester Upstream Milestone',
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      additionalArguments: [`--app-version=${app.getVersion()}`],
    },
  });

  // Always open external links in the user's default browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadFile(path.join(__dirname, '../dist-renderer/index.html'));
  }
}

// ---------- IPC registration ----------

ipcMain.handle('store:getSettings', (_e, keys) => getSettings(keys));
ipcMain.handle('store:saveSettings', (_e, values) => saveSettings(values));
ipcMain.handle('store:loadIssueCache', () => loadRawIssueCache());
ipcMain.handle('store:saveIssueCache', (_e, obj) => saveRawIssueCache(obj));
ipcMain.handle('app:openExternal', (_e, url) => {
  if (/^https?:\/\//i.test(url)) return shell.openExternal(url);
});

app.whenReady().then(() => {
  if (process.platform === 'darwin' && app.dock) {
    app.dock.setIcon(path.join(__dirname, 'icon.png'));
  }
  createWindow();
  syncAutoFetchTimer();
  startUpdateCheckTimer();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (autoFetchTimer) clearInterval(autoFetchTimer);
  if (updateCheckTimer) clearInterval(updateCheckTimer);
});
