const { app, BrowserWindow, ipcMain, Menu, shell, dialog, session, WebContentsView } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const B = require('./app/core.js');
const createEngine = require('./engine.js');
const createTorrents = require('./torrent.js');
const createServices = require('./serwisy.js');
const { Icons } = require('./icons.js');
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
  catch { return 'Downloader and Torrent by Paker'; }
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
/* próba w budowaniu: czy spakowany program potrafi uruchomić torrenty (natywne dodatki potrafią wywrócić Electrona) */
if (process.argv.includes('--proba-torrentow')) {
  app.whenReady().then(async () => {
    try { const W = (await import('webtorrent')).default, c = new W({ utp: false }); await new Promise((r, x) => { c.on('listening', r); setTimeout(() => x(new Error('czas')), 8000); }); app.exit(0); }
    catch (err) { console.error(err); app.exit(3); }
  });
} else
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (e, argv) => { takeArgs(argv); if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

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
  let dlEngine = null, torrents = null, services = null, icons = null;
  const SITES = { mega: 'https://mega.io/', chomikuj: 'https://chomikuj.pl/', dropbox: 'https://www.dropbox.com/', onedrive: 'https://onedrive.live.com/', mediafire: 'https://www.mediafire.com/', pcloud: 'https://www.pcloud.com/', wetransfer: 'https://wetransfer.com/', archive: 'https://archive.org/' };
  const getIcons = () => { if (!icons) { const ses = session.fromPartition('ikony'); ses.setUserAgent(ses.getUserAgent().replace(/ (Electron|downloads-by-paker|Downloads by Paker)\/[\d.]+/gi, '')); icons = new Icons(path.join(app.getPath('userData'), 'ikony'), (u, o) => ses.fetch(u, o), () => { if (win && !win.isDestroyed()) win.webContents.send('svcState', { icons: true }); }, SITES); } return icons; };
  const getTorrents = () => torrents || (torrents = createTorrents({ core: B, fs, path, stateDir: path.join(app.getPath('userData'), 'torrenty'), getDir: () => getEngine().list().dir, loadLib: async () => (await import('webtorrent')).default }));
  const getServices = () => services || (services = createServices({ win, WebContentsView, session, shell, core: B, fs, path, getDir: () => getEngine().list().dir, onDone: (d) => getEngine().addDone(d), onState: (st) => { if (win && !win.isDestroyed()) win.webContents.send('svcState', st); } }));
  const engineOf = (id) => (id[0] === 't' ? getTorrents() : id[0] === 'w' ? getServices() : getEngine());
  /* „Otwórz za pomocą” na pliku .torrent i kliknięty link magnet */
  function addTorrentFile(p) { try { const st = fs.statSync(p); if (!st.isFile() || st.size > 32 * 1024 * 1024) return { ok: false, error: 'badtorrent' }; return getTorrents().add(fs.readFileSync(p)); } catch (err) { return { ok: false, error: 'badtorrent' }; } }
  function takeArgs(argv) { for (const a of (argv || []).slice(1, 20)) { if (B.isMagnet(a)) getTorrents().add(a); else if (/\.torrent$/i.test(a) && path.isAbsolute(a)) addTorrentFile(a); } }
  const getEngine = () => {
    if (dlEngine) return dlEngine;
    dlEngine = createEngine({ core: B, fs, path, http, https, crypto, stateFile: path.join(app.getPath('userData'), 'downloads.json'), defaultDir: app.getPath('downloads') });
    return dlEngine;
  };
  app.whenReady().then(() => { getEngine(); if (!getTorrents().hadLimit()) getTorrents().setOpts({ limit: getEngine().list().opts.limit }); speed(); setInterval(speed, 5000); takeArgs(process.argv); });
  /* zwykłe pobierania i torrenty mają te same limity, także te z harmonogramu */
  let sped = -1; const speed = (force) => { const n = getTorrents().speedNow().limit; if (n !== sped || force === true) { sped = n; getEngine().setOpts({ limit: n }); } };
  ipcMain.handle('dlList', (e) => {
    if (!trusted(e)) return null;
    const l = getEngine().list(); l.items = l.items.concat(getTorrents().list(), services ? services.list() : []);
    Object.assign(l.opts, getTorrents().opts, { conns: l.opts.conns, torConns: getTorrents().opts.conns, slow: getTorrents().speedNow().slow, nets: Object.keys(require('os').networkInterfaces()), magnet: app.isDefaultProtocolClient('magnet') }); return l;
  });
  ipcMain.handle('dlTorrents', async (e) => {
    if (!trusted(e)) return [];
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Torrent', extensions: ['torrent'] }] });
    return r.canceled ? [] : r.filePaths.slice(0, 20).map(addTorrentFile);
  });
  ipcMain.handle('dlTorrentData', (e, data) => (trusted(e) && data instanceof Uint8Array && data.length <= 32 * 1024 * 1024 ? getTorrents().add(Buffer.from(data)) : null));
  ipcMain.handle('dlChoose', (e, id, pick) => (trusted(e) && typeof id === 'string' ? getTorrents().choose(id, pick) : false));
  ipcMain.handle('dlMagnet', (e, on) => { if (!trusted(e)) return false; return on ? app.setAsDefaultProtocolClient('magnet') : app.removeAsDefaultProtocolClient('magnet'); });
  ipcMain.handle('svcOpen', (e, url) => (trusted(e) && typeof url === 'string' ? getServices().open(url) : false));
  ipcMain.on('svcPlace', (e, b) => { if (trusted(e) && services) services.place(b); });
  ipcMain.handle('svcNav', (e, a) => (trusted(e) && services ? services.nav(a) : false));
  ipcMain.handle('svcLogout', (e) => (trusted(e) ? getServices().logout() : false));
  ipcMain.handle('dlAdd', (e, urls, sha) => {
    if (!trusted(e) || !Array.isArray(urls) || urls.length > 200 || urls.some((u) => typeof u !== 'string' || u.length > 16384)) return [];
    const web = urls.filter((u) => !B.isMagnet(u));
    return urls.filter((u) => B.isMagnet(u)).map((u) => getTorrents().add(u)).concat(web.length ? getEngine().add(web, typeof sha === 'string' ? sha.slice(0, 200) : '') : []);
  });
  ipcMain.handle('dlAct', (e, id, a) => {
    if (!trusted(e) || typeof id !== 'string' || typeof a !== 'string') return false;
    if (id === 'dir' && a === 'show') { shell.openPath(getEngine().list().dir).catch(() => {}); return true; }
    if (a === 'show') { const x = engineOf(id), t = x.target ? x.target(id) : null; if (!t) return false; if (t.file) shell.showItemInFolder(t.file); else shell.openPath(t.dir).catch(() => {}); return true; }
    return engineOf(id).act(id, a);
  });
  ipcMain.handle('dlOpts', (e, o) => { if (!trusted(e)) return false; if (!o || typeof o !== 'object') return false; const { limit, ...web } = o; getEngine().setOpts(web); const { conns, torConns, ...tor } = o; getTorrents().setOpts(torConns == null ? tor : { ...tor, conns: torConns }); speed(true); return true; });
  ipcMain.handle('svcIcons', (e) => { if (!trusted(e)) return {}; getIcons().refresh(); return getIcons().list(); });
  ipcMain.handle('dlClear', (e) => { if (!trusted(e)) return false; getEngine().clearDone(); getTorrents().clearDone(); return true; });
  ipcMain.handle('dlPickDir', async (e) => {
    if (!trusted(e)) return false;
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], defaultPath: getEngine().list().dir });
    if (r.canceled || !r.filePaths[0]) return false;
    return getEngine().setDir(r.filePaths[0]);
  });
  app.on('before-quit', () => { try { if (services) services.stopAll(); if (torrents) torrents.stopAll(); if (dlEngine) dlEngine.stopAll(); } catch (x) { /* zamykanie */ } });

  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => { cb(false) });
    session.defaultSession.setPermissionCheckHandler((wc, permission, origin, details) => { return false; });
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
