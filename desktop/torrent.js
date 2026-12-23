'use strict';
/* Torrenty (komputer): magnet i pliki .torrent. Biblioteka WebTorrent (MIT) ładuje się dopiero przy pierwszym torrencie.
   Najpierw pobieramy sam opis (lista plików), użytkownik wybiera pliki, dopiero potem coś trafia na dysk. */
module.exports = function createTorrents(deps) {
  const { core, fs, path, stateDir, getDir, loadLib, clientOpts, testPeers } = deps;
  const fsp = fs.promises, stateFile = path.join(stateDir, 'torrents.json');
  const opts = { upLimit: 262144, seed: false, limit: 0 };
  const items = new Map(), runs = new Map();
  let client = null, seq = 0, saveT = null;
  const exists = (p) => { try { fs.accessSync(p); return true; } catch (e) { return false; } };
  const descFile = (i) => path.join(stateDir, 'torrents', i.id + '.torrent');

  async function getClient() {
    if (!client) {
      client = (async () => {
        const WebTorrent = await loadLib(), c = new WebTorrent(Object.assign({ utp: false, maxConns: 55 }, clientOpts || {}));
        c.on('error', () => { /* pojedynczy błąd nie zamyka programu */ }); limits(c); return c;
      })();
      client.catch(() => { client = null; });
    }
    return client;
  }
  function limits(c) { c.throttleDownload(opts.limit > 0 ? opts.limit : -1); c.throttleUpload(opts.upLimit > 0 ? opts.upLimit : -1); }

  const FIELDS = ['id', 'url', 'hash', 'name', 'dir', 'root', 'size', 'got', 'status', 'error', 'files', 'pick', 'added', 'finished', 'path'];
  function saveNow() {
    clearTimeout(saveT);
    try {
      fs.mkdirSync(stateDir, { recursive: true });
      const data = { opts: { upLimit: opts.upLimit, seed: opts.seed }, items: Array.from(items.values()).map((i) => Object.fromEntries(FIELDS.map((k) => [k, i[k]]))) };
      fs.writeFileSync(stateFile + '.tmp', JSON.stringify(data)); fs.renameSync(stateFile + '.tmp', stateFile);
    } catch (e) { /* stan zapisujemy, gdy się da */ }
  }
  function save() { clearTimeout(saveT); saveT = setTimeout(saveNow, 300); if (saveT.unref) saveT.unref(); }
  function load() {
    let d; try { d = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch (e) { return; }
    if (d.opts) setOpts(d.opts);
    for (const i of Array.isArray(d.items) ? d.items : []) {
      if (!i || !/^t\d+$/.test(i.id)) continue;
      const it = Object.assign({ speed: 0, up: 0, peers: 0 }, Object.fromEntries(FIELDS.map((k) => [k, i[k]])));
      if (it.status !== 'done' && it.status !== 'error' && it.status !== 'choose') it.status = 'paused';
      items.set(it.id, it); seq = Math.max(seq, +it.id.slice(1) + 1);
    }
  }
  const pub = (i) => ({ id: i.id, kind: 'torrent', url: i.url, name: i.name, size: i.size, got: i.got, status: i.status, error: i.error, speed: i.speed || 0, up: i.up || 0, peers: i.peers || 0, seeding: i.status === 'done' && runs.has(i.id), added: i.added, finished: i.finished, path: i.path, files: i.status === 'choose' ? i.files : undefined });
  const list = () => Array.from(items.values()).map(pub);

  function stop(id) { // zatrzymuje wymianę, pobrane dane zostają na dysku
    const r = runs.get(id); if (!r) return Promise.resolve();
    runs.delete(id); r.stopped = true; const i = items.get(id); if (i) { i.speed = i.up = i.peers = 0; }
    return new Promise((res) => { if (!r.t || r.t.destroyed) return res(); r.t.destroy({ destroyStore: false }, () => res()); });
  }
  function fail(i, code) { stop(i.id); i.status = 'error'; i.error = code; save(); }
  const peersOf = (t) => t.wires.map((w) => (w.remoteAddress ? (w.remoteAddress.includes(':') ? '[' + w.remoteAddress + ']' : w.remoteAddress) + ':' + w.remotePort : '')).filter(Boolean);

  /* krok 1: opis torrenta; nic nie jest pobierane ani zapisywane w folderze użytkownika */
  async function describe(i, source) {
    const r = { stopped: false, t: null }; runs.set(i.id, r); i.status = 'probing'; i.error = ''; save();
    let c; try { c = await getClient(); } catch (e) { if (!r.stopped) fail(i, 'torrentlib'); return; }
    if (r.stopped) return;
    try { r.t = c.add(source, { path: path.join(stateDir, 'opis'), deselect: true }); } catch (e) { return fail(i, 'badtorrent'); }
    r.t.once('infoHash', () => { for (const p of testPeers || []) r.t.addPeer(p); });
    r.t.on('error', () => { if (!r.stopped) fail(i, 'badtorrent'); });
    r.t.on('ready', async () => {
      if (r.stopped) return;
      try {
        i.hash = r.t.infoHash; i.name = core.safeName(r.t.name, 'torrent');
        if (Array.from(items.values()).some((o) => o !== i && o.hash === i.hash && o.status !== 'done')) { await stop(i.id); items.delete(i.id); return save(); }
        i.files = r.t.files.map((f) => ({ name: f.path, size: f.length }));
        await fsp.mkdir(path.dirname(descFile(i)), { recursive: true }); await fsp.writeFile(descFile(i), r.t.torrentFile);
        const peers = peersOf(r.t); await stop(i.id);
        i.size = i.files.reduce((a, f) => a + f.size, 0); i.status = 'choose'; i.peersKnown = peers; save();
        if (i.files.length === 1) choose(i.id, [0]);
      } catch (e) { fail(i, 'disk'); }
    });
  }
  /* krok 2: pobieranie wybranych plików */
  async function start(i) {
    const r = { stopped: false, t: null }; runs.set(i.id, r); i.status = 'downloading'; i.error = ''; save();
    let buf, c;
    try { buf = await fsp.readFile(descFile(i)); } catch (e) { return fail(i, 'badtorrent'); }
    if (!i.root) { // nie nadpisujemy cudzych plików o tej samej nazwie
      const free = core.uniqueName(i.name, (n) => exists(path.join(i.dir, n)));
      i.root = free === i.name ? i.dir : path.join(i.dir, free.replace(/\.[^.]{1,5}$/, '') === free ? free : core.uniqueName(free.replace(/\.[^.]{1,5}$/, ''), (n) => exists(path.join(i.dir, n))));
    }
    try { await fsp.mkdir(i.root, { recursive: true }); c = await getClient(); } catch (e) { return fail(i, 'disk'); }
    if (r.stopped) return;
    try { r.t = c.add(buf, { path: i.root, deselect: true }); } catch (e) { return fail(i, 'badtorrent'); }
    r.t.on('error', () => { if (!r.stopped) fail(i, 'disk'); });
    r.t.on('ready', () => { if (r.stopped) return; for (const n of i.pick) r.t.files[n].select(); r.ready = true; });
    r.t.once('infoHash', () => { for (const p of (i.peersKnown || []).concat(testPeers || [])) r.t.addPeer(p); });
  }
  function choose(id, pick) {
    const i = items.get(id); if (!i || i.status !== 'choose' || !Array.isArray(pick)) return false;
    pick = Array.from(new Set(pick.map(Number))).filter((n) => Number.isInteger(n) && n >= 0 && n < i.files.length); if (!pick.length) return false;
    i.pick = pick; i.size = pick.reduce((a, n) => a + i.files[n].size, 0); i.got = 0; start(i); return true;
  }
  async function finish(i) {
    i.finishing = true; i.got = i.size; const only = i.files.length === 1;
    i.path = path.join(i.root, only ? i.files[0].name : i.files[i.pick[0]].name.split(/[\\/]/)[0]);
    if (!opts.seed) await stop(i.id);
    if (!opts.seed && i.pick.length < i.files.length) { // granice części zostawiają okruchy niewybranych plików
      for (let n = 0; n < i.files.length; n++) if (!i.pick.includes(n)) await fsp.rm(path.join(i.root, i.files[n].name), { force: true }).catch(() => {});
    }
    i.status = 'done'; i.finished = Date.now(); i.finishing = false; save();
  }
  const tick = setInterval(() => {
    for (const [id, r] of runs) {
      const i = items.get(id), t = r.t; if (!i || !t || t.destroyed) continue;
      i.peers = t.numPeers; i.up = t.uploadSpeed; i.speed = i.status === 'downloading' ? t.downloadSpeed : 0;
      if (i.status === 'downloading' && r.ready && !i.finishing) {
        i.got = i.pick.reduce((a, n) => a + Math.min(t.files[n].length, t.files[n].downloaded), 0);
        if (i.pick.every((n) => t.files[n].progress >= 1)) finish(i).catch(() => fail(i, 'disk'));
      }
    }
  }, 500);
  if (tick.unref) tick.unref();

  /* source: „magnet:…” albo zawartość pliku .torrent */
  function add(source) {
    const magnet = typeof source === 'string';
    if (magnet && !core.isMagnet(source)) return { ok: false, error: 'badurl' };
    if (!magnet && !(source && source.length > 20 && source.length <= 32 * 1024 * 1024)) return { ok: false, error: 'badtorrent' };
    const hash = magnet ? core.magnetHash(source) : '';
    if (hash && Array.from(items.values()).some((i) => i.hash === hash && i.status !== 'done' && i.status !== 'error')) return { ok: false, error: 'dup' };
    const id = 't' + (seq++), i = { id, url: magnet ? source : '', hash, name: magnet ? core.magnetName(source) : 'torrent', dir: getDir(), root: '', size: 0, got: 0, status: 'probing', error: '', files: [], pick: [], added: Date.now(), finished: 0, path: '', speed: 0, up: 0, peers: 0 };
    items.set(id, i); describe(i, source); return { ok: true, id };
  }
  function act(id, a) {
    const i = items.get(id); if (!i) return false;
    if (a === 'pause') { if (i.status === 'downloading' || i.status === 'probing') { stop(id); i.status = 'paused'; } }
    else if (a === 'resume') { if (i.status === 'paused' || i.status === 'error') { if (i.pick.length) start(i); else if (i.files.length) i.status = 'choose'; else if (i.url) describe(i, i.url); else return false; } }
    else if (a === 'unseed') stop(id);
    else if (a === 'cancel' || a === 'remove') {
      const drop = i.status !== 'done' && i.root; items.delete(id);
      stop(id).then(async () => {
        await fsp.rm(descFile(i), { force: true }).catch(() => {});
        if (!drop) return;
        for (const f of i.files) await fsp.rm(path.join(i.root, f.name), { force: true }).catch(() => {});
        const dirs = new Set(); for (const f of i.files) { let d = path.dirname(f.name); while (d && d !== '.' && d !== path.sep) { dirs.add(d); d = path.dirname(d); } }
        for (const d of Array.from(dirs).sort((x, y) => y.length - x.length)) await fsp.rmdir(path.join(i.root, d)).catch(() => {}); // tylko puste
        if (i.root !== i.dir) await fsp.rmdir(i.root).catch(() => {});
      });
    } else return false;
    save(); return true;
  }
  function setOpts(o) {
    if (!o || typeof o !== 'object') return;
    for (const k of ['upLimit', 'limit']) if (isFinite(+o[k]) && +o[k] >= 0 && +o[k] <= 1e10) opts[k] = Math.floor(+o[k]);
    if (typeof o.seed === 'boolean') { opts.seed = o.seed; if (!o.seed) for (const id of Array.from(runs.keys())) if (items.get(id) && items.get(id).status === 'done') stop(id); }
    if (client) client.then(limits).catch(() => {});
    save();
  }
  const clearDone = () => { for (const [id, i] of items) if (i.status === 'done' && !runs.has(id)) act(id, 'remove'); };
  const target = (id) => { const i = items.get(id); return i ? (i.path && exists(i.path) ? { file: i.path } : { dir: i.root || i.dir }) : null; };
  function stopAll() { for (const id of Array.from(runs.keys())) { const i = items.get(id); stop(id); if (i && i.status !== 'done') i.status = i.files.length && !i.pick.length ? 'choose' : 'paused'; } saveNow(); if (client) client.then((c) => c.destroy()).catch(() => {}); client = null; }

  load();
  return { add, act, choose, list, setOpts, clearDone, target, stopAll, opts, has: (id) => items.has(id) };
};
