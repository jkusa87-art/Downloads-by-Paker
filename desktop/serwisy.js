'use strict';
/* Okno serwisu wewnątrz programu: użytkownik loguje się na stronie serwisu, a pobierane pliki trafiają na wspólną listę.
   Strony serwisów są odizolowane: osobna sesja, piaskownica, bez dostępu do programu i jego danych. Haseł nie czytamy ani nie zapisujemy. */
module.exports = function createServices(deps) {
  const { win, WebContentsView, session, shell, core, fs, path, getDir, onDone, onState } = deps;
  const ses = session.fromPartition('persist:serwisy'), live = new Map();
  let view = null, seq = 0, shown = false;
  const exists = (p) => { try { fs.accessSync(p); return true; } catch (e) { return false; } };
  ses.setUserAgent(ses.getUserAgent().replace(/ (Electron|downloads-by-paker|Downloads by Paker)\/[\d.]+/gi, ''));
  ses.setPermissionRequestHandler((wc, p, cb) => cb(p === 'clipboard-sanitized-write' || p === 'fullscreen'));
  ses.setPermissionCheckHandler((wc, p) => p === 'clipboard-sanitized-write');

  ses.on('will-download', (e, d, wc) => {
    const dir = getDir(d.getFilename()); try { fs.mkdirSync(dir, { recursive: true }); } catch (x) { /* błąd pokaże pobieranie */ }
    const busy = new Set(Array.from(live.values()).map((i) => i.path));
    const name = core.uniqueName(core.safeName(d.getFilename(), 'download'), (n) => exists(path.join(dir, n)) || busy.has(path.join(dir, n)));
    const page = core.parseUrl(d.getURL()) ? d.getURL() : (wc && !wc.isDestroyed() && core.parseUrl(wc.getURL()) ? wc.getURL() : 'https://pakersoft.com/');
    const i = { id: 'w' + (seq++), d, name, path: path.join(dir, name), url: page, status: 'downloading', added: Date.now(), speed: 0, last: 0 };
    d.setSavePath(i.path); live.set(i.id, i);
    d.on('done', (ev, st) => {
      if (st === 'completed') { live.delete(i.id); onDone({ url: page, name, path: i.path, size: d.getReceivedBytes(), added: i.added }); }
      else if (st === 'cancelled') live.delete(i.id);
      else { i.status = 'error'; i.error = 'net'; }
    });
    onState({ download: name });
  });
  const tick = setInterval(() => { for (const i of live.values()) if (i.status !== 'error') { const g = i.d.getReceivedBytes(); i.speed = Math.max(0, g - i.last); i.last = g; i.status = i.d.isPaused() ? 'paused' : i.d.getState() === 'interrupted' ? 'paused' : 'downloading'; } }, 1000);
  if (tick.unref) tick.unref();
  const list = () => Array.from(live.values()).map((i) => ({ id: i.id, kind: 'web', url: i.url, name: i.name, size: i.d.getTotalBytes(), got: i.d.getReceivedBytes(), status: i.status, error: i.error || '', speed: i.status === 'downloading' ? i.speed : 0, added: i.added, finished: 0, path: i.path }));
  function act(id, a) {
    const i = live.get(id); if (!i) return false;
    if (a === 'pause') i.d.pause(); else if (a === 'resume') { if (i.d.canResume()) i.d.resume(); else return false; }
    else if (a === 'cancel' || a === 'remove') { live.delete(id); if (i.status !== 'error') i.d.cancel(); } else return false;
    return true;
  }

  const web = (u) => { const x = core.parseUrl(u); return x && !x.username && !x.password ? x.href : null; };
  function guard(wc) {
    wc.on('will-navigate', (e, u) => { if (!web(u)) e.preventDefault(); });
    wc.on('will-redirect', (e, u) => { if (!web(u)) e.preventDefault(); });
    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (url !== 'about:blank' && !web(url)) return { action: 'deny' };
      if (disposition === 'new-window') return { action: 'allow', overrideBrowserWindowOptions: { parent: win, width: 620, height: 720, autoHideMenuBar: true, webPreferences: { partition: 'persist:serwisy', sandbox: true, contextIsolation: true, nodeIntegration: false, preload: undefined } } };
      if (web(url) && view) view.webContents.loadURL(url).catch(() => {});
      return { action: 'deny' };
    });
    wc.on('did-create-window', (w) => guard(w.webContents));
  }
  const report = () => { if (view) onState({ url: view.webContents.getURL(), title: view.webContents.getTitle(), back: view.webContents.navigationHistory.canGoBack(), loading: view.webContents.isLoading() }); };
  function open(url) {
    const u = web(url); if (!u) return false;
    if (!view) {
      view = new WebContentsView({ webPreferences: { partition: 'persist:serwisy', sandbox: true, contextIsolation: true, nodeIntegration: false } });
      guard(view.webContents);
      for (const n of ['did-start-loading', 'did-stop-loading', 'did-navigate', 'did-navigate-in-page', 'page-title-updated']) view.webContents.on(n, report);
      view.webContents.on('did-fail-load', (e, code, desc, u2, main) => { if (main && code !== -3) onState({ failed: true, url: u2 }); });
    }
    view.webContents.loadURL(u).catch(() => {}); return true;
  }
  function place(b) { // null = schowaj (inna zakładka albo otwarte okno ustawień)
    if (!view) return;
    const ok = b && ['x', 'y', 'width', 'height'].every((k) => isFinite(+b[k]) && +b[k] >= 0) && b.width > 50 && b.height > 50;
    if (ok) { view.setBounds({ x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }); if (!shown) { win.contentView.addChildView(view); shown = true; } }
    else if (shown) { win.contentView.removeChildView(view); shown = false; }
  }
  function nav(a) {
    if (!view) return false; const wc = view.webContents;
    if (a === 'back') { if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); }
    else if (a === 'reload') wc.reload();
    else if (a === 'close') { place(null); wc.close(); view = null; }
    else if (a === 'browser') { const u = web(wc.getURL()); if (u) shell.openExternal(u).catch(() => {}); }
    return true;
  }
  async function logout() { nav('close'); await ses.clearStorageData(); await ses.clearCache(); return true; }
  const stopAll = () => { for (const i of live.values()) { try { i.d.cancel(); } catch (e) { /* zamykanie */ } } };
  return { open, place, nav, list, act, logout, stopAll, _view: () => view };
};
