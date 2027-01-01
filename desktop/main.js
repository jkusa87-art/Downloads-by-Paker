const { app, BrowserWindow, ipcMain, Menu, shell, dialog, session, net, WebContentsView } = require('electron');
require('./menu-pol.js'); // Wklej pod prawym przyciskiem
const idle = require('./zajete.js'); // przed pierwszym ipcMain.handle
const path = require('path');
let engineDir = null;
const saveDir = require('./paker-folder')('Pobieranie i Torrent', 'Downloader and Torrent', { get: () => (engineDir ? engineDir.get() : ''), set: (d) => engineDir.set(d) }); // Pulpit/Paker/<nazwa>, do zmiany w ustawieniach
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const B = require('./app/core.js');
const createEngine = require('./engine.js');
const createTorrents = require('./torrent.js');
const createServices = require('./serwisy.js');
const { Icons } = require('./icons.js');
const createPreview = require('./podglad.js');
const { createFeeds } = require('./kanaly.js');
const X = require('./dodatki.js');
const createBinding = require('./wiazanie.js');
const createPhone = require('./pilot.js');
const createStats = require('./statystyki.js');
const Q = require('./przenoszenie.js');
const os = require('os');
const http = require('http');
const https = require('https');
const bind = createBinding({ net: require('net'), dgram: require('dgram'), http, https });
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
    width: 1180, height: 780, minWidth: 700, minHeight: 520, backgroundColor: '#0b101b',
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
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(saveDir(), name), filters: [{ name: ext.toUpperCase(), extensions: [ext] }, { name: '*', extensions: ['*'] }] });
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
  let dlEngine = null, torrents = null, services = null, icons = null, preview = null, feeds = null;
  /* ustawienia samego programu na komputerze: porządek w folderach, folder obserwowany, skanowanie */
  const progFile = path.join(app.getPath('userData'), 'program.json');
  const prog = { sort: false, watch: '', scan: true, lang: '', scans: {}, noTor: false };
  try { const p = JSON.parse(fs.readFileSync(progFile, 'utf8')); for (const k of Object.keys(prog)) if (typeof p[k] === typeof prog[k] && p[k] !== null) prog[k] = p[k]; } catch (err) { /* pierwsze uruchomienie */ }
  const saveProg = () => { try { fs.writeFileSync(progFile + '.tmp', JSON.stringify(prog)); fs.renameSync(progFile + '.tmp', progFile); } catch (err) { /* następnym razem */ } };
  const tell = (st) => { if (win && !win.isDestroyed()) win.webContents.send('svcState', st); };
  const DIRS = { video: 'Filmy', audio: 'Muzyka', image: 'Zdjęcia', doc: 'Dokumenty', app: 'Programy', zip: 'Archiwa', other: 'Inne' };
  function placeFor(dir, kind) { if (!prog.sort) return dir; const I = require(path.join(__dirname, 'app', 'i18n.js')); return path.join(dir, B.safeName(I.translator(I.pick(prog.lang, [app.getLocale()]))(DIRS[kind] || DIRS.other))); }
  const SITES = { mega: 'https://mega.io/', chomikuj: 'https://chomikuj.pl/', dropbox: 'https://www.dropbox.com/', onedrive: 'https://onedrive.live.com/', mediafire: 'https://www.mediafire.com/', pcloud: 'https://www.pcloud.com/', wetransfer: 'https://wetransfer.com/', archive: 'https://archive.org/' };
  const getIcons = () => { if (!icons) { const ses = session.fromPartition('ikony'); ses.setUserAgent(ses.getUserAgent().replace(/ (Electron|downloads-by-paker|Downloads by Paker)\/[\d.]+/gi, '')); icons = new Icons(path.join(app.getPath('userData'), 'ikony'), (u, o) => ses.fetch(u, o), () => { if (win && !win.isDestroyed()) win.webContents.send('svcState', { icons: true }); }, SITES); } return icons; };
  const getTorrents = () => torrents || (torrents = createTorrents({ core: B, fs, path, stateDir: path.join(app.getPath('userData'), 'torrenty'), getDir: () => getEngine().list().dir, place: placeFor, bind, netAddr: (n) => createBinding.address(os.networkInterfaces(), n), loadLib: async () => (await import('webtorrent')).default, loadMaker: async () => ({ create: (await import('create-torrent')).default, parse: (await import('parse-torrent')).default }) }));
  engineDir = { get: () => getEngine().list().dir, set: (d) => getEngine().setDir(d || saveDir.standard()) };
  const getServices = () => services || (services = createServices({ win, WebContentsView, session, shell, core: B, fs, path, getDir: (name) => placeFor(getEngine().list().dir, B.kindOf(name)), onDone: (d) => getEngine().addDone(d), onState: (st) => { if (win && !win.isDestroyed()) win.webContents.send('svcState', st); } }));
  const engineOf = (id) => (id[0] === 't' ? getTorrents() : id[0] === 'w' ? getServices() : getEngine());
  const assoc = require('./kojarzenie.js')({ exe: process.execPath, openSettings: () => shell.openExternal('ms-settings:defaultapps').catch(() => {}) });
  if (app.isPackaged) assoc.start(prog.noTor).catch(() => {});
  /* „Otwórz za pomocą” na pliku .torrent i kliknięty link magnet */
  function addTorrentFile(p) { try { const st = fs.statSync(p); if (!st.isFile() || st.size > 32 * 1024 * 1024) return { ok: false, error: 'badtorrent' }; return getTorrents().add(fs.readFileSync(p)); } catch (err) { return { ok: false, error: 'badtorrent' }; } }
  function takeArgs(argv) { for (const a of (argv || []).slice(1, 20)) { if (B.isMagnet(a)) getTorrents().add(a); else if (/\.torrent$/i.test(a) && path.isAbsolute(a)) addTorrentFile(a); } }
  const getEngine = () => {
    if (dlEngine) return dlEngine;
    dlEngine = createEngine({ core: B, fs, path, http, https, crypto, stateFile: path.join(app.getPath('userData'), 'downloads.json'), defaultDir: saveDir.standard(), oldDir: app.getPath('downloads'), place: placeFor });
    return dlEngine;
  };
  /* ---------- oglądanie w trakcie, kanały RSS, folder obserwowany, skan i zakończenie ---------- */
  const getPreview = () => preview || (preview = createPreview({ http, crypto, source: (id, n) => getTorrents().media(id, n) }));
  async function fetchLimited(u, max) { const r = await net.fetch(u, { signal: AbortSignal.timeout(30000), credentials: 'omit' }); if (!r.ok || !r.body) throw new Error('http' + r.status); const out = []; let n = 0; for await (const c of r.body) { n += c.length; if (n > max) throw new Error('size'); out.push(Buffer.from(c)); } return Buffer.concat(out); }
  const text = (b) => { const m = /encoding=["']([\w-]+)/i.exec(b.subarray(0, 200).toString('latin1')); try { return new TextDecoder(m ? m[1] : 'utf-8').decode(b); } catch (err) { return b.toString('utf8'); } };
  async function takeItem(i) {
    if (B.isMagnet(i.url)) { const r = getTorrents().add(i.url, { all: true }); return r.ok || r.error === 'dup'; }
    if (i.torrent) { const r = getTorrents().add(await fetchLimited(i.url, 32 * 1024 * 1024), { all: true }); return r.ok || r.error === 'dup'; }
    const r = getEngine().add([i.url], '')[0]; return !!r && (r.ok || r.error === 'dup');
  }
  const getFeeds = () => feeds || (feeds = createFeeds({ core: B, fs, path, file: path.join(app.getPath('userData'), 'kanaly.json'), get: async (u) => text(await fetchLimited(u, 8 * 1024 * 1024)), download: takeItem }));
  const watch = X.createWatch({ fs, path, add: addTorrentFile });
  const after = X.createAfter((what) => tell({ after: what }));
  const everything = () => getEngine().list().items.concat(getTorrents().list(), services ? services.list() : []);
  /* statystyki: co 2 sekundy dopisujemy to, co przybyło */
  const stats = createStats({ fs, path, file: path.join(app.getPath('userData'), 'statystyki.json') });
  const measure = () => { const web = getEngine().list().items.concat(services ? services.list() : []), tor = getTorrents().list(); stats.sample(web, getTorrents().moved(), web.concat(tor).reduce((a, i) => a + (i.status === 'downloading' ? i.speed || 0 : 0), 0)); };
  app.whenReady().then(() => { measure(); setInterval(measure, 2000); });
  ipcMain.handle('stats', (e, a) => { if (!trusted(e)) return null; if (a === 'reset') stats.reset(); return stats.view(); });
  /* przeniesienie z qBittorrenta: folder znaleziony samodzielnie albo wskazany w oknie systemowym */
  let qb = null;
  ipcMain.handle('qbFind', (e, ask) => { if (!trusted(e)) return null; if (!ask) { qb = Q.find({ fs, path, env: process.env, home: os.homedir(), platform: process.platform }); return qb; } return askDir(qb ? qb.dir : app.getPath('home')).then((d) => { if (!d) return qb; qb = Q.locate(fs, path, d) || { dir: d, count: 0 }; return qb; }); });
  ipcMain.handle('qbGo', async (e, seed) => { if (!trusted(e) || !qb || !qb.count) return null; return getTorrents().importQb(qb.dir, { seed: seed === true }); });
  let scanning = false, scanner = null; const began = Date.now();
  async function scanDone() {
    if (process.platform !== 'win32' || !prog.scan || scanning) return;
    if (scanner == null) scanner = X.defender({ fs, path, env: process.env }); if (!scanner) return;
    const i = everything().find((x) => x.status === 'done' && x.finished > began && prog.scans[x.id + ':' + x.finished] === undefined), t = i && engineOf(i.id).target(i.id); if (!i) return;
    scanning = true; const k = i.id + ':' + i.finished; prog.scans[k] = t && t.file ? await X.scan(scanner, t.file) : '';
    const keep = Object.keys(prog.scans).slice(-500); prog.scans = Object.fromEntries(keep.map((x) => [x, prog.scans[x]])); saveProg(); scanning = false;
    if (prog.scans[k] === 'bad') tell({ threat: i.name });
  }
  app.whenReady().then(() => {
    watch.set(prog.watch);
    setInterval(() => { watch.look(); after.tick(everything()); scanDone().catch(() => { scanning = false; }); }, 3000);
    setTimeout(() => getFeeds().refresh(), 15000); setInterval(() => getFeeds().refresh(), 5 * 60000);
  });
  ipcMain.handle('media', async (e, id, n) => { if (!trusted(e) || typeof id !== 'string' || !Number.isInteger(n)) return null; return getPreview().url(id, n).catch(() => null); });
  /* zewnętrzny odtwarzacz: gotowy plik wprost, a pobierany przez krótką listę odtwarzania z adresem podglądu */
  ipcMain.handle('mediaOpen', async (e, id, n) => {
    if (!trusted(e) || typeof id !== 'string' || !Number.isInteger(n)) return false; const m = getTorrents().media(id, n); if (!m) return false;
    if (m.path) return !(await shell.openPath(m.path)); const u = await getPreview().url(id, n).catch(() => null); if (!u) return false;
    const f = path.join(app.getPath('temp'), 'paker-podglad.m3u8'); await fs.promises.writeFile(f, '#EXTM3U\n#EXTINF:-1,' + m.name.replace(/[\r\n]/g, ' ') + '\n' + u + '\n'); return !(await shell.openPath(f));
  });
  ipcMain.handle('feeds', async (e, a, x, y) => {
    if (!trusted(e)) return null; const F = getFeeds();
    if (a === 'add') return typeof x === 'string' && x.length <= 4096 ? F.add(x) : 'badurl';
    if (a === 'remove') F.remove(x); else if (a === 'set') F.set(x, y); else if (a === 'take') return F.take(x, y); else if (a === 'refresh') await F.refresh(true);
    return F.list();
  });
  const picked = new Set(); // foldery, które użytkownik sam wskazał w oknie systemowym
  const askDir = async (from) => { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], defaultPath: from }); return r.canceled || !r.filePaths[0] ? '' : r.filePaths[0]; };
  ipcMain.handle('progOpts', async (e, o) => {
    if (!trusted(e) || !o || typeof o !== 'object') return false;
    if (typeof o.sort === 'boolean') prog.sort = o.sort;
    if (typeof o.scan === 'boolean') prog.scan = o.scan;
    if (typeof o.lang === 'string') prog.lang = o.lang.slice(0, 5);
    if (o.watch === false) prog.watch = ''; else if (o.watch === true) prog.watch = (await askDir(prog.watch || app.getPath('downloads'))) || prog.watch;
    if (typeof o.after === 'string') after.set(o.after);
    watch.set(prog.watch); saveProg(); return true;
  });
  ipcMain.handle('pickDir', async (e) => { if (!trusted(e)) return ''; const d = await askDir(getEngine().list().dir); if (d) picked.add(d); return d; });
  ipcMain.handle('afterGo', (e, what) => { if (!trusted(e)) return false; if (what === 'quit') { app.quit(); return true; } return X.power(what); });
  app.whenReady().then(() => { getEngine(); if (!getTorrents().hadLimit()) getTorrents().setOpts({ limit: getEngine().list().opts.limit }); speed(); setInterval(speed, 5000); takeArgs(process.argv); });
  /* zwykłe pobierania i torrenty mają te same limity, także te z harmonogramu */
  let sped = -1; const speed = (force) => { const n = getTorrents().speedNow().limit; if (n !== sped || force === true) { sped = n; getEngine().setOpts({ limit: n }); } };
  ipcMain.handle('dlList', (e) => {
    if (!trusted(e)) return null;
    const l = getEngine().list(); l.items = l.items.concat(getTorrents().list(), services ? services.list() : []); for (const i of l.items) if (i.status === 'done') i.scan = prog.scans[i.id + ':' + i.finished];
    Object.assign(l.opts, getTorrents().opts, { conns: l.opts.conns, torConns: getTorrents().opts.conns, slow: getTorrents().speedNow().slow, nets: Object.entries(os.networkInterfaces()).filter(([n, l]) => l.some((a) => !a.internal)).map(([n]) => n), magnet: app.isDefaultProtocolClient('magnet'), torFile: process.platform === 'win32' ? assoc.on : null, sort: prog.sort, watch: prog.watch, scan: prog.scan, canScan: process.platform === 'win32', canPower: ['win32', 'linux'].includes(process.platform), after: after.get() }); return l;
  });
  ipcMain.handle('dlTorrents', async (e) => {
    if (!trusted(e)) return [];
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Torrent', extensions: ['torrent'] }] });
    return r.canceled ? [] : r.filePaths.slice(0, 20).map(addTorrentFile);
  });
  ipcMain.handle('dlTorrentData', (e, data) => (trusted(e) && data instanceof Uint8Array && data.length <= 32 * 1024 * 1024 ? getTorrents().add(Buffer.from(data)) : null));
  /* ---------- tworzenie torrenta: ścieżkę źródła wskazuje tylko okno systemowe albo upuszczenie pliku ---------- */
  let source = '';
  const src = (p) => { source = p; try { return { name: path.basename(p), dir: fs.statSync(p).isDirectory() }; } catch (err) { source = ''; return null; } };
  ipcMain.handle('makePick', async (e, dir) => { if (!trusted(e)) return null; const r = await dialog.showOpenDialog(win, { properties: [dir ? 'openDirectory' : 'openFile'], defaultPath: source ? path.dirname(source) : getEngine().list().dir }); return r.canceled || !r.filePaths[0] ? null : src(r.filePaths[0]); });
  ipcMain.handle('makeGo', async (e, o) => { if (!trusted(e) || !source || !o || typeof o !== 'object') return null; const r = await getTorrents().create(source, { trackers: o.trackers, priv: o.priv === true, comment: typeof o.comment === 'string' ? o.comment : '', seed: o.seed === true }); if (r.ok) made = r.file; return r; });
  ipcMain.handle('makeState', (e) => (trusted(e) ? getTorrents().making() : null));
  let made = ''; ipcMain.handle('makeShow', (e) => { if (trusted(e) && made) shell.showItemInFolder(made); return true; });
  /* ---------- sterowanie z telefonu ---------- */
  const PAGES = { '/': ['telefon/index.html', 'text/html; charset=utf-8'], '/telefon.js': ['telefon/telefon.js', 'text/javascript; charset=utf-8'], '/telefon.css': ['telefon/telefon.css', 'text/css; charset=utf-8'], '/style.css': ['app/style.css', 'text/css; charset=utf-8'], '/core.js': ['app/core.js', 'text/javascript; charset=utf-8'], '/i18n.js': ['app/i18n.js', 'text/javascript; charset=utf-8'], '/paker-theme.js': ['app/paker-theme.js', 'text/javascript; charset=utf-8'], '/icon.png': ['app/icon.png', 'image/png'] };
  const allItems = () => everything().map((i) => ({ id: i.id, kind: i.kind, name: i.name, size: i.size, got: i.got, status: i.status, speed: i.speed, wait: i.wait, seeding: i.seeding, added: i.added }));
  const setAll = (o) => { const { limit, ...web } = o; getEngine().setOpts(web); const { conns, torConns, ...tor } = o; getTorrents().setOpts(torConns == null ? tor : { ...tor, conns: torConns }); speed(true); };
  const fromPhone = (q) => {
    const id = typeof q.id === 'string' && /^[a-z]?\d+$/.test(q.id) ? q.id : '';
    if (q.do === 'list') return { items: allItems(), slow: getTorrents().speedNow().slow };
    if (q.do === 'add') return addUrls(q.urls, '');
    if (q.do === 'torrent') return typeof q.data === 'string' ? [getTorrents().add(Buffer.from(q.data, 'base64'))] : [];
    if (q.do === 'act') return id && ['pause', 'resume', 'cancel', 'remove', 'unseed'].includes(q.a) ? engineOf(id).act(id, q.a) : false;
    if (q.do === 'files') { const i = getTorrents().list().find((x) => x.id === id); return (i && i.files) || []; }
    if (q.do === 'choose') return id ? getTorrents().choose(id, q.pick, '') : false;
    if (q.do === 'slow') { setAll({ altOn: q.on === true }); return true; }
    return null;
  };
  const phone = createPhone({ http, crypto, fs, os, file: path.join(app.getPath('userData'), 'telefon.json'), run: fromPhone, onChange: () => tell({ phone: true }), assets: (p) => { const a = Object.prototype.hasOwnProperty.call(PAGES, p) && PAGES[p]; return a ? { data: fs.readFileSync(path.join(__dirname, a[0])), type: a[1] } : null; } });
  app.whenReady().then(() => phone.start());
  ipcMain.handle('phone', (e, a, x) => { if (!trusted(e)) return null; if (a === 'set') return phone.set(x === true); if (a === 'pair') return phone.pair(String(x || '')); if (a === 'cancel') { phone.cancel(); return true; } if (a === 'remove') return phone.remove(String(x)); return phone.state(); });
  ipcMain.handle('dlChoose', (e, id, pick, dir) => (trusted(e) && typeof id === 'string' ? getTorrents().choose(id, pick, picked.has(dir) ? dir : '') : false));
  ipcMain.handle('dlTorFile', async (e, on) => { if (!trusted(e)) return false; prog.noTor = on !== true; saveProg(); return assoc.set(on === true); });
  ipcMain.handle('dlMagnet', (e, on) => { if (!trusted(e)) return false; return on ? app.setAsDefaultProtocolClient('magnet') : app.removeAsDefaultProtocolClient('magnet'); });
  ipcMain.handle('svcOpen', (e, url) => (trusted(e) && typeof url === 'string' ? getServices().open(url) : false));
  ipcMain.on('svcPlace', (e, b) => { if (trusted(e) && services) services.place(b); });
  ipcMain.handle('svcNav', (e, a) => (trusted(e) && services ? services.nav(a) : false));
  ipcMain.handle('svcLogout', (e) => (trusted(e) ? getServices().logout() : false));
  function addUrls(urls, sha) {
    if (!Array.isArray(urls) || urls.length > 200 || urls.some((u) => typeof u !== 'string' || u.length > 16384)) return [];
    const web = urls.filter((u) => !B.isMagnet(u));
    return urls.filter((u) => B.isMagnet(u)).map((u) => getTorrents().add(u)).concat(web.length ? getEngine().add(web, typeof sha === 'string' ? sha.slice(0, 200) : '') : []);
  }
  ipcMain.handle('dlAdd', (e, urls, sha) => (trusted(e) ? addUrls(urls, sha) : []));
  ipcMain.handle('dlAct', (e, id, a) => {
    if (!trusted(e) || typeof id !== 'string' || typeof a !== 'string') return false;
    if (id === 'dir' && a === 'show') { shell.openPath(getEngine().list().dir).catch(() => {}); return true; }
    if (a === 'show') { const x = engineOf(id), t = x.target ? x.target(id) : null; if (!t) return false; if (t.file) shell.showItemInFolder(t.file); else shell.openPath(t.dir).catch(() => {}); return true; }
    return engineOf(id).act(id, a);
  });
  ipcMain.handle('dlOpts', (e, o) => { if (!trusted(e)) return false; if (!o || typeof o !== 'object') return false; setAll(o); return true; });
  ipcMain.handle('svcIcons', (e) => { if (!trusted(e)) return {}; getIcons().refresh(); return getIcons().list(); });
  ipcMain.handle('dlClear', (e) => { if (!trusted(e)) return false; getEngine().clearDone(); getTorrents().clearDone(); return true; });
  ipcMain.handle('dlPickDir', async (e) => {
    if (!trusted(e)) return false;
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], defaultPath: getEngine().list().dir });
    if (r.canceled || !r.filePaths[0]) return false;
    return getEngine().setDir(r.filePaths[0]);
  });
  const bye = () => { try { phone.stop(); if (preview) preview.stop(); if (services) services.stopAll(); if (torrents) { torrents.stopAll(); measure(); } stats.save(); if (dlEngine) dlEngine.stopAll(); } catch (x) { /* zamykanie */ } };
  app.on('before-quit', bye);

  /* ---------- aktualizacja otwartego programu (wznowienie.js): pobierania stają, a po aktualizacji ruszają od tego samego miejsca ---------- */
  const resumeFile = path.join(app.getPath('userData'), 'wznow.json'), ACTIVE = ['queued', 'probing', 'downloading', 'verifying'];
  const draft = (d) => win.webContents.executeJavaScript(`window.pakerSzkic ? window.pakerSzkic(${JSON.stringify(d || null)}) : null`);
  async function saveWork() {
    if (!win || win.isDestroyed()) return true;
    const eng = getEngine(), tor = getTorrents(), web = eng.list().items.filter((i) => ACTIVE.includes(i.status));
    // plik ze strony serwisu i plik z serwera bez wznawiania zaczęłyby się od zera, więc najpierw muszą się skończyć
    const mayStop = () => !(services && services.list().some((i) => i.status !== 'error')) && !web.some((i) => i.status === 'downloading' && !i.ranges && i.got > 0) && !tor.making() && !scanning;
    if (!mayStop() || !(await idle())) return false;
    const text = await draft(); if (!text) return false; // otwarte okienko z niedokończonym torrentem
    win.webContents.session.flushStorageData(); await new Promise((r) => setTimeout(r, 1000)); // Chromium zapisuje localStorage na dysk w osobnym procesie
    if (!mayStop() || !(await idle(0))) return false;
    const w = { at: Date.now(), web: web.map((i) => i.id), tor: tor.list().filter((i) => ACTIVE.includes(i.status)).map((i) => i.id), after: after.get(), draft: text };
    after.set(''); // zatrzymanie pobierań to nie ich koniec: komputer nie może się teraz wyłączyć
    for (const i of [...web].sort((a, b) => (b.status === 'queued') - (a.status === 'queued'))) eng.act(i.id, 'pause'); // najpierw kolejka, żeby nic nowego nie ruszyło
    for (let n = 0; n < 60 && eng._runs.size; n++) await new Promise((r) => setTimeout(r, 100));
    fs.writeFileSync(resumeFile, JSON.stringify(w)); bye();
    await new Promise((r) => setTimeout(r, 500));
    return true;
  }
  function resumeWork() {
    let w; try { w = JSON.parse(fs.readFileSync(resumeFile, 'utf8')); fs.unlinkSync(resumeFile); } catch (x) { return; } // zwykłe uruchomienie
    if (!(Date.now() - w.at < 86400000)) return;
    for (const id of w.web) getEngine().act(id, 'resume');
    if (!getTorrents().opts.auto) for (const id of w.tor) getTorrents().act(id, 'resume'); // zwykle torrenty wracają same
    after.set(w.after); win.webContents.once('did-finish-load', () => draft(w.draft).catch(() => {}));
  }

  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => { cb(false) });
    session.defaultSession.setPermissionCheckHandler((wc, permission, origin, details) => { return false; });
    createWindow(); resumeWork();
    require('./wznowienie.js')(app, saveWork);
  });
  app.on('window-all-closed', () => app.quit());
}
