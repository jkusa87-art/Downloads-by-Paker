const { app, BrowserWindow, ipcMain, Menu, shell, dialog, session } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const B = require('./app/core.js');
const createEngine = require('./engine.js');
const http = require('http');
const https = require('https');
const APP_URL = pathToFileURL(path.join(__dirname, 'app', 'index.html')).href;
let win = null;
const trusted = e => win && !win.isDestroyed() && e.sender === win.webContents && e.senderFrame === win.webContents.mainFrame && e.senderFrame.url === APP_URL;
const trustedWC = wc => win && !win.isDestroyed() && wc === win.webContents && wc.getURL() === APP_URL;

/* Pliki wybrane przez użytkownika w oknach dialogowych dostają krótkotrwały żeton; zapis „w to samo miejsce”
   jest możliwy wyłącznie dla żetonów, które wydał program (strona nigdy nie podaje ścieżki). */
const tokens = new Map();
function grant(p) { const t = crypto.randomBytes(12).toString('hex'); tokens.set(t, p); if (tokens.size > 200) tokens.delete(tokens.keys().next().value); return t; }
const BAD_EXT = /\.(exe|bat|cmd|com|msi|scr|ps1|vbs|lnk|dll|reg|jar|pif|hta|cpl)$/i;
const okName = n => typeof n === 'string' && n.length > 0 && n.length <= 100 && !/[\\/:*?"<>|\u0000-\u001f]/.test(n) && !/^[. ]|[. ]$/.test(n) && /\.[A-Za-z0-9]{1,8}$/.test(n) && !BAD_EXT.test(n);
function decodeB64(data, max) {
  if (typeof data !== 'string' || data.length > max * 1.4 + 8) return null;
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data)) return null;
  const bytes = Buffer.from(data, 'base64');
  return bytes.length <= max ? bytes : null;
}
const MAX_SAVE = 64 * 1024 * 1024;

/* tytuł okna w języku systemu (14 języków, inaczej angielski) – strona i tak ustawia go po wybraniu języka */
function appTitle() {
  try { const I = require(path.join(__dirname, 'app', 'i18n.js')); return I.APP_NAMES[I.pick('', [app.getLocale()])]; }
  catch { return 'Downloads by Paker'; }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1180, height: 780, minWidth: 700, minHeight: 520, backgroundColor: '#0f1420',
    title: appTitle(), icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { try { const u = new URL(url); if (['http:', 'https:'].includes(u.protocol) && u.hostname && !u.username && !u.password) shell.openExternal(u.href).catch(() => {}); } catch (e) { /* zły adres */ } return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (url !== APP_URL) e.preventDefault(); });
}

Menu.setApplicationMenu(null);
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

  /* open({ filters:[{name,extensions}], multi, maxMB }) -> [{ name, token, data }] */
  ipcMain.handle('open', async (e, o) => {
    if (!trusted(e)) return [];
    o = o && typeof o === 'object' ? o : {};
    const filters = (Array.isArray(o.filters) ? o.filters : []).slice(0, 8).map(f => ({ name: String(f && f.name || '').slice(0, 60), extensions: (Array.isArray(f && f.extensions) ? f.extensions : []).filter(x => typeof x === 'string' && /^[A-Za-z0-9*]{1,10}$/.test(x)).slice(0, 40) })).filter(f => f.extensions.length);
    const max = Math.min(Math.max(+o.maxMB || 20, 1), 400) * 1024 * 1024;
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'].concat(o.multi ? ['multiSelections'] : []), filters });
    if (r.canceled) return [];
    const out = [];
    for (const p of r.filePaths.slice(0, 50)) {
      try {
        const st = await fs.promises.stat(p);
        if (!st.isFile() || st.size > max) { out.push({ name: path.basename(p), tooBig: true }); continue; }
        out.push({ name: path.basename(p), token: grant(p), data: (await fs.promises.readFile(p)).toString('base64') });
      } catch (err) { out.push({ name: path.basename(p), error: true }); }
    }
    return out;
  });

  ipcMain.handle('saveAs', async (e, name, data) => {
    if (!trusted(e) || !okName(name)) return null;
    const bytes = decodeB64(data, MAX_SAVE); if (!bytes) return null;
    const ext = path.extname(name).slice(1);
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), name), filters: [{ name: ext.toUpperCase(), extensions: [ext] }, { name: '*', extensions: ['*'] }] });
    if (r.canceled || !r.filePath || BAD_EXT.test(r.filePath)) return null;
    await fs.promises.writeFile(r.filePath, bytes);
    return { token: grant(r.filePath), name: path.basename(r.filePath) };
  });

  ipcMain.handle('write', async (e, token, data) => {
    if (!trusted(e) || typeof token !== 'string' || !tokens.has(token)) return null;
    const bytes = decodeB64(data, MAX_SAVE); if (!bytes) return null;
    const p = tokens.get(token);
    await fs.promises.writeFile(p, bytes);
    return { name: path.basename(p) };
  });

  /* ===================== pobieranie ===================== */
  let dlEngine = null;
  const getEngine = () => {
    if (dlEngine) return dlEngine;
    dlEngine = createEngine({ core: B, fs, path, http, https, crypto, stateFile: path.join(app.getPath('userData'), 'downloads.json'), defaultDir: app.getPath('downloads') });
    return dlEngine;
  };
  app.whenReady().then(() => { getEngine(); });
  ipcMain.handle('dlList', (e) => (trusted(e) ? getEngine().list() : null));
  ipcMain.handle('dlAdd', (e, urls, sha) => {
    if (!trusted(e) || !Array.isArray(urls) || urls.length > 200 || urls.some((u) => typeof u !== 'string' || u.length > 4096)) return [];
    return getEngine().add(urls, typeof sha === 'string' ? sha.slice(0, 200) : '');
  });
  ipcMain.handle('dlAct', (e, id, a) => {
    if (!trusted(e) || typeof id !== 'string' || typeof a !== 'string') return false;
    if (a === 'show') { const t = getEngine().target(id); if (!t) return false; if (t.file) shell.showItemInFolder(t.file); else shell.openPath(t.dir).catch(() => {}); return true; }
    return getEngine().act(id, a);
  });
  ipcMain.handle('dlOpts', (e, o) => { if (!trusted(e)) return false; getEngine().setOpts(o); return true; });
  ipcMain.handle('dlClear', (e) => { if (!trusted(e)) return false; getEngine().clearDone(); return true; });
  ipcMain.handle('dlPickDir', async (e) => {
    if (!trusted(e)) return false;
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], defaultPath: getEngine().list().dir });
    if (r.canceled || !r.filePaths[0]) return false;
    return getEngine().setDir(r.filePaths[0]);
  });
  app.on('before-quit', () => { try { if (dlEngine) dlEngine.stopAll(); } catch (x) { /* zamykanie */ } });

  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => { cb(false) });
    session.defaultSession.setPermissionCheckHandler((wc, permission, origin, details) => { return false; });
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
