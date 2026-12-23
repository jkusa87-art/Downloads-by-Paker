'use strict';
/* Torrenty (komputer): magnet i pliki .torrent. Biblioteka WebTorrent (MIT) ładuje się dopiero przy pierwszym torrencie.
   Najpierw pobieramy sam opis (lista plików), użytkownik wybiera pliki, dopiero potem coś trafia na dysk. */
module.exports = function createTorrents(deps) {
  const { core, fs, path, stateDir, getDir, loadLib, clientOpts, testPeers } = deps;
  const fsp = fs.promises, stateFile = path.join(stateDir, 'torrents.json');
  /* limity w bajtach na sekundę, 0 = bez limitu; sched*: minuty od północy, dni: bit 0 = poniedziałek */
  const opts = { limit: 0, upLimit: 262144, altOn: false, altLimit: 524288, altUp: 65536, sched: false, schedFrom: 480, schedTo: 1020, schedDays: 31,
    torActive: 3, seed: false, ratio: 1, seedMin: 0, conns: 55, port: 0, upnp: true, dht: true, encrypt: true, inOrder: false, auto: true, vpn: '' };
  const place = deps.place || ((d) => d), freeSpace = deps.freeSpace || (async (d) => { try { const s = await fsp.statfs(d); return s.bavail * s.bsize; } catch (e) { return Infinity; } });
  const MIME = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', mkv: 'video/x-matroska', webm: 'video/webm', ogv: 'video/ogg', mp3: 'audio/mpeg', m4a: 'audio/mp4', m4b: 'audio/mp4', flac: 'audio/flac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', aac: 'audio/aac' };
  const playable = (f) => ['video', 'audio'].includes(core.kindOf(f.name));
  const NUM = { limit: 1e10, upLimit: 1e10, altLimit: 1e10, altUp: 1e10, schedFrom: 1439, schedTo: 1439, schedDays: 127, seedMin: 1e6, port: 65535 }, MIN = { torActive: [1, 50], conns: [10, 500] }, BOOL = ['altOn', 'sched', 'seed', 'upnp', 'dht', 'encrypt', 'inOrder', 'auto'];
  /* adres wybranego połączenia; „” = nie ma go teraz */
  const netAddr = deps.netAddr || (() => ''), bind = deps.bind || { set() {}, load: (f) => f() };
  const items = new Map(), runs = new Map();
  let client = null, seq = 0, saveT = null, applied = '', vpnDown = false, bound = '', vpnAt = 0, crashes = 0, hadLimit = false;
  const exists = (p) => { try { fs.accessSync(p); return true; } catch (e) { return false; } };
  const descFile = (i) => path.join(stateDir, 'torrents', i.id + '.torrent');

  /* skąd wziąć opis: link magnet albo zapisany plik .torrent */
  const origin = (i) => { if (i.url) return i.url; try { return fs.readFileSync(descFile(i)); } catch (e) { return null; } };
  async function getClient() {
    if (!client) {
      client = (async () => {
        const WebTorrent = await bind.load(loadLib);
        const c = new WebTorrent(Object.assign({ utp: false, maxConns: opts.conns, torrentPort: crashes ? 0 : opts.port, natUpnp: opts.upnp && !bound, natPmp: opts.upnp && !bound, secure: opts.encrypt ? 1 : 0 }, opts.dht ? {} : { dht: false, utPex: false, lsd: false }, bound ? { lsd: false, tracker: { wrtc: false } } : {}, clientOpts || {}));
        c.on('error', () => { if (c.destroyed && crashes < 3) { crashes++; reconnect(); } }); // np. zajęty port: próbujemy na wolnym
        limits(c, true); return c;
      })();
      client.catch(() => { client = null; });
    }
    return client;
  }
  const speedNow = () => core.speedNow(opts, new Date());
  function limits(c, force) {
    const s = speedNow(), k = s.limit + '/' + s.up; if (!force && k === applied) return; applied = k;
    c.throttleDownload(s.limit > 0 ? s.limit : -1); c.throttleUpload(s.up > 0 ? s.up : -1);
  }
  /* zmiana portu, szyfrowania albo sposobu szukania źródeł wymaga nowego klienta; torrenty wracają same */
  function reconnect() {
    const back = Array.from(runs.keys()).map((id) => items.get(id)).filter(Boolean), old = client; client = null;
    Promise.all(back.map((i) => stop(i.id))).then(() => { if (old) old.then((c) => { if (!c.destroyed) c.destroy(); }).catch(() => {}); for (const i of back) if (items.has(i.id)) again(i); });
  }
  function again(i) { if (i.status === 'done') start(i); else if (i.status === 'probing') describe(i, origin(i)); else if (i.pick.length) begin(i); }
  /* kolejka: naraz pracuje najwyżej tyle torrentów, ile ustawiono */
  const working = () => Array.from(runs.keys()).filter((id) => { const i = items.get(id); return i && i.status === 'downloading'; }).length;
  function begin(i) { if (vpnDown || working() >= opts.torActive) { i.status = 'queued'; i.error = ''; save(); } else start(i); }
  function pump() { if (vpnDown) return; for (const i of Array.from(items.values()).sort((a, b) => a.added - b.added)) { if (working() >= opts.torActive) return; if (i.status === 'queued') start(i); } }
  /* Wybrane połączenie (np. VPN) zniknęło: wszystko staje, a po jego powrocie rusza dalej.
     Gdy jest, torrenty łączą się wyłącznie z jego adresu; po zmianie adresu potrzebny jest nowy klient. */
  function vpnCheck() {
    const addr = opts.vpn ? netAddr(opts.vpn) : '', down = !!opts.vpn && !addr, moved = !down && addr !== bound;
    if (down === vpnDown && !moved) return; const was = vpnDown; vpnDown = down; crashes = 0;
    if (down) {
      bound = ''; for (const id of Array.from(runs.keys())) { const i = items.get(id); stop(id); if (!i) continue; if (i.status === 'downloading') i.status = 'queued'; else if (i.status === 'probing') i.hold = true; else i.reseed = true; }
      const old = client; client = null; if (old) old.then((c) => { if (!c.destroyed) c.destroy(); }).catch(() => {}); bind.set('127.0.0.1'); return; // nic nie wyjdzie inną drogą
    }
    bound = addr; bind.set(addr); if (client) reconnect();
    if (was) { for (const i of items.values()) { if (i.hold) { i.hold = false; if (i.status === 'probing') describe(i, origin(i)); } if (i.reseed) { i.reseed = false; if (i.status === 'done') start(i); } } pump(); }
  }

  const FIELDS = ['id', 'url', 'hash', 'name', 'dir', 'root', 'size', 'got', 'status', 'error', 'files', 'pick', 'added', 'finished', 'path', 'sent', 'auto', 'kindName', 'all', 'own'];
  function saveNow() {
    clearTimeout(saveT);
    try {
      fs.mkdirSync(stateDir, { recursive: true });
      const data = { opts, items: Array.from(items.values()).map((i) => Object.assign(Object.fromEntries(FIELDS.map((k) => [k, i[k]])), { auto: !!(i.auto || i.hold || i.reseed || runs.has(i.id) || i.status === 'queued') })) };
      fs.writeFileSync(stateFile + '.tmp', JSON.stringify(data)); fs.renameSync(stateFile + '.tmp', stateFile);
    } catch (e) { /* stan zapisujemy, gdy się da */ }
  }
  function save() { clearTimeout(saveT); saveT = setTimeout(saveNow, 300); if (saveT.unref) saveT.unref(); }
  function load() {
    let d; try { d = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch (e) { return; }
    if (d.opts) { hadLimit = 'limit' in d.opts; readOpts(d.opts); }
    for (const i of Array.isArray(d.items) ? d.items : []) {
      if (!i || !/^t\d+$/.test(i.id)) continue;
      const it = Object.assign({ speed: 0, up: 0, peers: 0 }, Object.fromEntries(FIELDS.map((k) => [k, i[k]])));
      it.sent = +it.sent || 0; if (it.status !== 'done' && it.status !== 'error' && it.status !== 'choose') it.status = 'paused';
      items.set(it.id, it); seq = Math.max(seq, +it.id.slice(1) + 1);
    }
  }
  const pub = (i) => ({ id: i.id, kind: 'torrent', url: i.url, name: i.name, size: i.size, got: i.got, status: i.status, error: i.error, speed: i.speed || 0, up: i.up || 0, sent: i.sent || 0, peers: i.peers || 0, wait: vpnDown && (i.status === 'queued' || i.status === 'probing' || i.reseed) ? 'vpn' : '', seeding: i.status === 'done' && runs.has(i.id), added: i.added, finished: i.finished, path: i.path, files: i.status === 'choose' ? i.files : undefined, kindName: i.kindName, play: i.status === 'downloading' || i.status === 'done' ? i.pick.filter((n) => playable(i.files[n])).slice(0, 200).map((n) => ({ n, name: path.basename(i.files[n].name) })) : undefined });
  const list = () => Array.from(items.values()).map(pub);

  function stop(id) { // zatrzymuje wymianę, pobrane dane zostają na dysku
    const r = runs.get(id); if (!r) return Promise.resolve();
    runs.delete(id); r.stopped = true; const i = items.get(id); if (i) { i.speed = i.up = i.peers = 0; if (r.t && r.base != null) i.sent = r.base + (r.t.uploaded || 0); }
    return new Promise((res) => { if (!r.t || r.t.destroyed) return res(); r.t.destroy({ destroyStore: false }, () => res()); });
  }
  function fail(i, code) { stop(i.id); i.status = 'error'; i.error = code; save(); pump(); }
  const peersOf = (t) => t.wires.map((w) => (w.remoteAddress ? (w.remoteAddress.includes(':') ? '[' + w.remoteAddress + ']' : w.remoteAddress) + ':' + w.remotePort : '')).filter(Boolean);

  /* krok 1: opis torrenta; nic nie jest pobierane ani zapisywane w folderze użytkownika */
  async function describe(i, source) {
    if (vpnDown) { i.status = 'probing'; i.hold = true; return save(); } // bez wybranego połączenia nic nie wychodzi
    const r = { stopped: false, t: null }; runs.set(i.id, r); i.status = 'probing'; i.error = ''; save();
    if (!source) return fail(i, 'badtorrent');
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
        if (i.files.length === 1 || i.all) choose(i.id, i.files.map((f, n) => n));
      } catch (e) { fail(i, 'disk'); }
    });
  }
  /* krok 2: pobieranie wybranych plików */
  async function start(i) {
    const seeding = i.status === 'done', r = { stopped: false, t: null, base: i.sent || 0 }; runs.set(i.id, r); if (!seeding) i.status = 'downloading'; i.error = ''; save();
    let buf, c;
    try { buf = await fsp.readFile(descFile(i)); } catch (e) { return fail(i, 'badtorrent'); }
    if (!i.root) { // nie nadpisujemy cudzych plików o tej samej nazwie
      const free = core.uniqueName(i.name, (n) => exists(path.join(i.dir, n)));
      i.root = free === i.name ? i.dir : path.join(i.dir, free.replace(/\.[^.]{1,5}$/, '') === free ? free : core.uniqueName(free.replace(/\.[^.]{1,5}$/, ''), (n) => exists(path.join(i.dir, n))));
    }
    try { await fsp.mkdir(i.root, { recursive: true }); } catch (e) { return fail(i, 'disk'); }
    if (!seeding && await freeSpace(i.root) < i.size - (i.got || 0)) { if (!r.stopped) fail(i, 'space'); return; }
    try { c = await getClient(); } catch (e) { return fail(i, 'torrentlib'); }
    if (r.stopped) return;
    try { r.t = c.add(buf, { path: i.root, deselect: true, strategy: opts.inOrder ? 'sequential' : 'rarest' }); } catch (e) { return fail(i, 'badtorrent'); }
    r.t.on('error', () => { if (!r.stopped) fail(i, 'disk'); });
    r.t.on('ready', () => { if (r.stopped) return; for (const n of i.pick) r.t.files[n].select(); r.ready = true; });
    r.t.once('infoHash', () => { for (const p of (i.peersKnown || []).concat(testPeers || [])) r.t.addPeer(p); });
  }
  /* największy z wybranych plików mówi, czy to film, muzyka czy program */
  const kindFrom = (i) => { const big = i.pick.slice().sort((a, b) => i.files[b].size - i.files[a].size)[0]; return core.kindOf(i.files[big].name); };
  /* plik do obejrzenia: z trwającego pobierania albo gotowy z dysku */
  function media(id, n) {
    const i = items.get(id), f = i && i.pick.includes(n) && i.files[n]; if (!f || !playable(f)) return null;
    const name = path.basename(f.name), type = MIME[name.split('.').pop().toLowerCase()] || 'application/octet-stream', r = runs.get(id), full = path.join(i.root, f.name), rel = path.relative(i.root, full);
    if (i.status === 'done' && !rel.startsWith('..') && exists(full)) return { name, type, length: f.size, path: full, open: (start, end) => fs.createReadStream(full, { start, end }) };
    if (r && r.ready && r.t && !r.t.destroyed && r.t.files[n]) return { name, type, length: f.size, open: (start, end) => r.t.files[n].createReadStream({ start, end }) };
    return null;
  }
  function choose(id, pick, dir) {
    const i = items.get(id); if (!i || i.status !== 'choose' || !Array.isArray(pick)) return false;
    pick = Array.from(new Set(pick.map(Number))).filter((n) => Number.isInteger(n) && n >= 0 && n < i.files.length); if (!pick.length) return false;
    i.pick = pick; i.size = pick.reduce((a, n) => a + i.files[n].size, 0); i.got = 0; i.kindName = kindFrom(i); if (dir && path.isAbsolute(dir)) i.dir = dir; else i.dir = place(i.dir, i.kindName); begin(i); return true;
  }
  async function finish(i) {
    i.finishing = true; i.got = i.size; const only = i.files.length === 1;
    i.path = path.join(i.root, only ? i.files[0].name : i.files[i.pick[0]].name.split(/[\\/]/)[0]);
    if (!opts.seed) await stop(i.id);
    if (!opts.seed && i.pick.length < i.files.length) { // granice części zostawiają okruchy niewybranych plików
      for (let n = 0; n < i.files.length; n++) if (!i.pick.includes(n)) await fsp.rm(path.join(i.root, i.files[n].name), { force: true }).catch(() => {});
    }
    i.status = 'done'; i.finished = Date.now(); i.finishing = false; save(); pump();
  }
  const tick = setInterval(() => {
    if (Date.now() - vpnAt > 2000) { vpnAt = Date.now(); vpnCheck(); if (client) client.then((c) => limits(c)).catch(() => {}); }
    for (const [id, r] of runs) {
      const i = items.get(id), t = r.t; if (!i || !t || t.destroyed) continue;
      i.peers = t.numPeers; i.up = t.uploadSpeed; i.speed = i.status === 'downloading' ? t.downloadSpeed : 0; if (r.base != null) i.sent = r.base + (t.uploaded || 0);
      if (i.status === 'done' && !i.own && ((opts.ratio > 0 && i.sent >= i.size * opts.ratio) || (opts.seedMin > 0 && Date.now() - i.finished >= opts.seedMin * 60000))) { stop(id); save(); continue; }
      if (i.status === 'downloading' && r.ready && !i.finishing) {
        i.got = i.pick.reduce((a, n) => a + Math.min(t.files[n].length, t.files[n].downloaded), 0);
        if (i.pick.every((n) => t.files[n].progress >= 1)) finish(i).catch(() => fail(i, 'disk'));
      }
    }
  }, 500);
  if (tick.unref) tick.unref();

  /* source: „magnet:…” albo zawartość pliku .torrent */
  function add(source, o) {
    const magnet = typeof source === 'string';
    if (magnet && !core.isMagnet(source)) return { ok: false, error: 'badurl' };
    if (!magnet && !(source && source.length > 20 && source.length <= 32 * 1024 * 1024)) return { ok: false, error: 'badtorrent' };
    const hash = magnet ? core.magnetHash(source) : '';
    if (hash && Array.from(items.values()).some((i) => i.hash === hash && i.status !== 'done' && i.status !== 'error')) return { ok: false, error: 'dup' };
    const id = 't' + (seq++), i = { id, url: magnet ? source : '', hash, name: magnet ? core.magnetName(source) : 'torrent', dir: getDir(), root: '', size: 0, got: 0, status: 'probing', error: '', files: [], pick: [], added: Date.now(), finished: 0, path: '', speed: 0, up: 0, peers: 0, all: !!(o && o.all) };
    if (!magnet) try { fs.mkdirSync(path.dirname(descFile(i)), { recursive: true }); fs.writeFileSync(descFile(i), source); } catch (e) { return { ok: false, error: 'disk' }; }
    items.set(id, i); describe(i, source); return { ok: true, id };
  }
  /* nowy torrent z pliku albo folderu na dysku; plik .torrent trafia do folderu programu, a dane zostają na miejscu */
  let making = null;
  async function create(src, o) {
    o = o || {}; if (making) return { ok: false, error: 'busy' };
    const name = path.basename(src); if (!name || !exists(src)) return { ok: false, error: 'disk' };
    const trackers = Array.from(new Set((Array.isArray(o.trackers) ? o.trackers : []).map((x) => String(x).trim()).filter((x) => x.length < 500 && /^(udp|https?):\/\/[^\s/]+/i.test(x)))).slice(0, 50);
    if (o.priv && !trackers.length) return { ok: false, error: 'notracker' };
    making = { name, p: 0 };
    try {
      const lib = await bind.load(deps.loadMaker), buf = Buffer.from(await new Promise((ok, no) => lib.create(src, { name, announceList: trackers.map((t) => [t]), private: o.priv ? true : undefined, comment: o.comment ? String(o.comment).slice(0, 500) : undefined, createdBy: 'PakerSoft.com', onProgress: (n, all) => { making.p = all > 0 ? Math.min(1, n / all) : 0; } }, (e, b) => (e ? no(e) : ok(b)))));
      const t = await lib.parse(buf), hash = t.infoHash, dir = o.dir || getDir(); await fsp.mkdir(dir, { recursive: true });
      const file = path.join(dir, core.uniqueName(core.safeName(name, 'torrent') + '.torrent', (n) => exists(path.join(dir, n)))); await fsp.writeFile(file, buf);
      const magnet = 'magnet:?xt=urn:btih:' + hash + '&dn=' + encodeURIComponent(name) + trackers.map((x) => '&tr=' + encodeURIComponent(x)).join('');
      let id = '';
      if (o.seed) {
        const old = Array.from(items.values()).find((x) => x.hash === hash);
        if (old) { id = old.id; if (old.status === 'done') act(id, 'seed'); }
        else {
          const files = t.files.map((f) => ({ name: f.path, size: f.length })), now = Date.now(); id = 't' + (seq++);
          const i = { id, url: magnet, hash, name: core.safeName(name, 'torrent'), dir: path.dirname(src), root: path.dirname(src), size: t.length, got: t.length, status: 'done', error: '', files, pick: files.map((f, n) => n), added: now, finished: now, path: src, speed: 0, up: 0, peers: 0, sent: 0, own: true };
          i.kindName = kindFrom(i); await fsp.mkdir(path.dirname(descFile(i)), { recursive: true }); await fsp.writeFile(descFile(i), buf); items.set(id, i); if (vpnDown) i.reseed = true; else start(i); save();
        }
      }
      return { ok: true, file, magnet, hash, id, size: t.length };
    } catch (e) { return { ok: false, error: 'disk' }; } finally { making = null; }
  }
  function act(id, a) {
    const i = items.get(id); if (!i) return false;
    if (a === 'pause') { if (i.status === 'downloading' || i.status === 'probing' || i.status === 'queued') { stop(id); i.hold = false; i.status = 'paused'; pump(); } }
    else if (a === 'resume') { if (i.status === 'paused' || i.status === 'error') { if (i.pick.length) begin(i); else if (i.files.length) i.status = 'choose'; else if (origin(i)) describe(i, origin(i)); else return false; } }
    else if (a === 'unseed') { i.reseed = false; i.own = false; stop(id); }
    else if (a === 'seed') { if (i.status !== 'done' || runs.has(id) || !i.path || !exists(i.path)) return false; i.own = true; if (vpnDown) i.reseed = true; else start(i); }
    else if (a === 'cancel' || a === 'remove') {
      const drop = i.status !== 'done' && i.root; items.delete(id); pump();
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
  function readOpts(o) {
    for (const [k, max] of Object.entries(NUM)) if (o[k] != null && isFinite(+o[k]) && +o[k] >= 0 && +o[k] <= max) opts[k] = Math.floor(+o[k]);
    for (const [k, [lo, hi]] of Object.entries(MIN)) if (o[k] != null && isFinite(+o[k])) opts[k] = Math.min(hi, Math.max(lo, Math.floor(+o[k])));
    for (const k of BOOL) if (typeof o[k] === 'boolean') opts[k] = o[k];
    if (o.ratio != null && isFinite(+o.ratio) && +o.ratio >= 0 && +o.ratio <= 1000) opts.ratio = Math.round(+o.ratio * 100) / 100;
    if (typeof o.vpn === 'string' && o.vpn.length <= 200) opts.vpn = o.vpn;
  }
  function setOpts(o) {
    if (!o || typeof o !== 'object') return;
    const key = () => [opts.port, opts.upnp, opts.dht, opts.encrypt].join(), was = key(); readOpts(o);
    if (!opts.seed) for (const id of Array.from(runs.keys())) if (items.get(id) && items.get(id).status === 'done' && !items.get(id).own) stop(id);
    if (client) { if (key() !== was) { crashes = 0; reconnect(); } else client.then((c) => { c.maxConns = opts.conns; limits(c); }).catch(() => {}); }
    vpnCheck(); pump(); save();
  }
  const clearDone = () => { for (const [id, i] of items) if (i.status === 'done' && !runs.has(id)) act(id, 'remove'); };
  const target = (id) => { const i = items.get(id); return i ? (i.path && exists(i.path) ? { file: i.path } : { dir: i.root || i.dir }) : null; };
  function stopAll() { for (const i of items.values()) i.auto = runs.has(i.id) || i.status === 'queued' || !!i.hold || !!i.reseed; for (const i of items.values()) if (i.status === 'queued') i.status = 'paused'; for (const id of Array.from(runs.keys())) { const i = items.get(id); stop(id); if (i && i.status !== 'done') i.status = i.files.length && !i.pick.length ? 'choose' : 'paused'; } saveNow(); if (client) client.then((c) => c.destroy()).catch(() => {}); client = null; }

  load(); vpnCheck();
  /* po uruchomieniu wraca to, co pracowało przy zamykaniu */
  if (opts.auto) for (const i of items.values()) if (i.auto) { if (i.status === 'done') { if (opts.seed || i.own) { if (vpnDown) i.reseed = true; else start(i); } } else if (i.status === 'paused') { if (i.pick.length) begin(i); else if (!i.files.length && origin(i)) describe(i, origin(i)); } }
  for (const i of items.values()) i.auto = false;
  return { create, making: () => making, media, add, act, choose, list, setOpts, clearDone, target, stopAll, opts, speedNow, hadLimit: () => hadLimit, vpnCheck, has: (id) => items.has(id) };
};
