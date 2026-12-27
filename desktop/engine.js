'use strict';
/* Silnik pobierania (komputer): wiele połączeń na plik, wznawianie (Range), kolejka, limit prędkości, SHA-256.
   Zależności są wstrzykiwane, żeby dało się go testować bez Electrona. */
const UA = 'PakerDownloads/0.2 (+https://pakersoft.com/)';
const KNOWN = new Set(['badurl', 'redirect', 'downgrade', 'timeout', 'disk', 'short', 'badresp', 'sha', 'toolarge']);

module.exports = function createEngine(deps) {
  const { core, fs, path, http, https, crypto, stateFile, defaultDir, onChange } = deps, place = deps.place || ((d) => d), retryMs = deps.retryMs || 30 * 60000;
  const fsp = fs.promises;
  const opts = { conns: 4, active: 3, limit: 0 };
  let dir = defaultDir;
  const items = new Map(), runs = new Map();
  let seq = 0, saveT = null, emitT = null, nextFree = 0;

  const err = (code) => { const e = new Error(code); e.code = code; return e; };
  const norm = (e) => (e && e.code && (KNOWN.has(e.code) || /^http\d{3}$/.test(e.code)) ? e.code : 'net');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const exists = (p) => { try { fs.accessSync(p); return true; } catch (e) { return false; } };

  /* ---------- zapis stanu ---------- */
  function save() {
    if (!stateFile) return;
    clearTimeout(saveT);
    saveT = setTimeout(() => {
      try {
        const data = { dir, opts, items: Array.from(items.values()).map((i) => ({ id: i.id, url: i.url, name: i.name, dir: i.dir, path: i.path, size: i.size, got: i.got, status: i.status, error: i.error, segs: i.segs, ranges: i.ranges, sha: i.sha, added: i.added, finished: i.finished, etag: i.etag })) };
        fs.mkdirSync(path.dirname(stateFile), { recursive: true });
        const tmp = stateFile + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(data)); fs.renameSync(tmp, stateFile);
      } catch (e) { /* zapis stanu jest best-effort */ }
    }, 300);
    if (saveT.unref) saveT.unref();
  }
  function load() {
    if (!stateFile) return;
    let d; try { d = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch (e) { return; }
    if (!d || typeof d !== 'object') return;
    if (typeof d.dir === 'string' && d.dir && d.dir !== deps.oldDir) dir = d.dir; // dawny domyślny folder (samo Pobrane) zmienia się na Pulpit/Paker/…
    if (d.opts) setOpts(d.opts);
    for (const i of Array.isArray(d.items) ? d.items : []) {
      if (!i || typeof i.id !== 'string' || !core.parseUrl(i.url)) continue;
      const it = { id: i.id, url: i.url, name: core.safeName(i.name), dir: String(i.dir || dir), path: String(i.path || ''), size: +i.size || 0, got: +i.got || 0, status: i.status, error: i.error || '', segs: Array.isArray(i.segs) ? i.segs.filter((g) => g && isFinite(g.s) && isFinite(g.pos)) : [], ranges: !!i.ranges, sha: i.sha || '', added: i.added || 0, finished: i.finished || 0, etag: i.etag || '', speed: 0 };
      if (['probing', 'downloading', 'verifying', 'queued'].indexOf(it.status) >= 0) it.status = 'paused';
      if (['paused', 'done', 'error'].indexOf(it.status) < 0) it.status = 'error';
      items.set(it.id, it); const n = parseInt(it.id.slice(1), 10); if (n >= seq) seq = n + 1;
    }
  }
  function pub(i) { return { id: i.id, url: i.url, name: i.name, size: i.size, got: i.got, status: i.status, error: i.error, speed: i.speed || 0, added: i.added, finished: i.finished, path: i.path, conns: i.segs ? i.segs.length : 0, ranges: i.ranges, sha: !!i.sha }; }
  function list() { return { items: Array.from(items.values()).map(pub), dir, opts: Object.assign({}, opts) }; }
  function emit() {
    save();
    if (!onChange || emitT) return;
    emitT = setTimeout(() => { emitT = null; try { onChange(list()); } catch (e) { /* odbiorca zniknął */ } }, 200);
    if (emitT.unref) emitT.unref();
  }

  /* ---------- HTTP z przekierowaniami ---------- */
  function open(url, headers, R, hops) {
    return new Promise((resolve, reject) => {
      const u = core.parseUrl(url); if (!u) return reject(err('badurl'));
      const lib = u.protocol === 'https:' ? https : http;
      let req;
      try {
        req = lib.request(u, { method: 'GET', headers: Object.assign({ 'User-Agent': UA, Accept: '*/*', 'Accept-Encoding': 'identity' }, headers), timeout: 20000 }, (res) => {
          const c = res.statusCode;
          if (c >= 300 && c < 400 && res.headers.location) {
            res.resume(); R.reqs.delete(req);
            if (hops >= 5) return reject(err('redirect'));
            let next; try { next = new URL(res.headers.location, u); } catch (e) { return reject(err('redirect')); }
            if (!core.parseUrl(next.href)) return reject(err('redirect'));
            if (u.protocol === 'https:' && next.protocol === 'http:') return reject(err('downgrade'));
            return open(next.href, headers, R, hops + 1).then(resolve, reject);
          }
          resolve({ res, req, url: u.href });
        });
      } catch (e) { return reject(err('badurl')); }
      R.reqs.add(req);
      req.on('timeout', () => req.destroy(err('timeout')));
      req.on('error', reject);
      req.end();
    });
  }

  async function probe(item, R) {
    const { res, url } = await open(item.url, { Range: 'bytes=0-0' }, R, 0);
    const c = res.statusCode, h = res.headers;
    res.destroy();
    if (c >= 400) throw err('http' + c);
    const out = { name: core.fileNameFrom(url, h['content-disposition']), etag: String(h.etag || h['last-modified'] || ''), size: 0, ranges: false };
    if (c === 206) { const cr = core.parseContentRange(h['content-range']); if (cr && cr.total > 0) { out.size = cr.total; out.ranges = true; } }
    else if (c === 200) out.size = parseInt(h['content-length'], 10) || 0;
    else if (c !== 416) throw err('badresp');
    return out;
  }

  function bump(item, n) { item.got += n; }
  function segOnce(item, g, R) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const fin = (e) => { if (settled) return; settled = true; e ? reject(e) : resolve(); };
      open(item.url, item.ranges ? { Range: 'bytes=' + g.pos + '-' + g.e } : {}, R, 0).then(({ res }) => {
        const c = res.statusCode;
        if (item.ranges ? c !== 206 : c !== 200) {
          res.destroy(); const e = err(c >= 400 ? 'http' + c : 'badresp'); e.fatal = c >= 400 && c < 500 && c !== 408 && c !== 429; return fin(e);
        }
        let off = g.pos;
        res.on('data', (buf) => {
          res.pause();
          let b = buf; const remain = g.e - off + 1;
          if (b.length > remain) b = b.subarray(0, Math.max(0, remain));
          const at = off; off += b.length;
          const next = () => {
            if (R.stop || settled) return;
            if (g.pos > g.e) { res.destroy(); return fin(); }
            let wait = 0;
            if (opts.limit > 0) { const t = Date.now(); nextFree = Math.max(nextFree, t) + b.length / opts.limit * 1000; wait = nextFree - t; }
            if (wait > 20) setTimeout(() => { if (!R.stop && !settled) res.resume(); }, Math.min(wait, 5000)); else res.resume();
          };
          if (!b.length) return next();
          R.fd.write(b, 0, b.length, at).then(() => { g.pos = at + b.length; bump(item, b.length); next(); },
            () => { res.destroy(); const e = err('disk'); e.fatal = true; fin(e); });
        });
        res.on('end', () => { if (g.pos > g.e || !item.size) { if (!item.size) g.pos = g.e + 1; fin(); } else fin(err('short')); });
        res.on('error', (e) => fin(e));
        res.on('close', () => { if (!settled) fin(err('net')); });
      }, fin);
    });
  }
  async function runSeg(item, g, R) {
    /* Liczą się tylko nieudane próby z rzędu: przy wielkim pliku połączenie może się zrywać dziesiątki razy, a każde dokłada kolejny kawałek.
       Brak sieci trzymamy do pół godziny, błędy serwera krócej. */
    let tries = 0, since = 0;
    while (!R.stop && !core.segDone(g)) {
      if (!item.ranges && g.pos > g.s) { bump(item, g.s - g.pos); g.pos = g.s; } // serwer bez wznawiania wysyła plik zawsze od początku
      const at = g.pos;
      try { await segOnce(item, g, R); }
      catch (e) {
        if (R.stop) return; if (e.fatal) throw e;
        if (item.ranges && g.pos > at) { tries = 0; since = 0; } since = since || Date.now(); tries++;
        const net = !/^(http\d{3}|badresp|redirect|downgrade|toolarge)$/.test(e.code || '');
        if (item.ranges && net ? tries > 8 && Date.now() - since > retryMs : tries > (net ? 4 : 8)) throw e;
        for (let w = Math.min(15000, 600 * tries); w > 0 && !R.stop; w -= 300) await sleep(Math.min(300, w));
      }
    }
  }
  function hashFile(p) {
    return new Promise((resolve, reject) => {
      const h = crypto.createHash('sha256'), s = fs.createReadStream(p);
      s.on('data', (d) => h.update(d)); s.on('error', reject); s.on('end', () => resolve(h.digest('hex')));
    });
  }

  async function run(item) {
    const R = { reqs: new Set(), stop: false, fd: null }; runs.set(item.id, R);
    item.status = 'probing'; item.error = ''; item.speed = 0; emit();
    try {
      const p = await probe(item, R);
      if (R.stop) return;
      let fresh = !item.segs.length || !item.path || !item.ranges;
      if (!fresh && (p.size !== item.size || (item.etag && p.etag && item.etag !== p.etag) || !exists(item.path + '.part'))) fresh = true;
      if (fresh) {
        try { await fsp.rm(item.path + '.part', { force: true }); } catch (e) { /* brak */ }
        const to = place(dir, core.kindOf(p.name));
        try { await fsp.mkdir(to, { recursive: true }); } catch (e) { throw err('disk'); }
        item.dir = to;
        const taken = (n) => exists(path.join(to, n)) || exists(path.join(to, n) + '.part') || Array.from(items.values()).some((o) => o !== item && o.dir === to && o.name === n && o.status !== 'error');
        item.name = core.uniqueName(p.name, taken); item.path = path.join(to, item.name);
        item.size = p.size; item.ranges = p.ranges; item.etag = p.etag; item.got = 0;
        item.segs = p.ranges ? core.planSegments(p.size, opts.conns) : [{ s: 0, e: p.size > 0 ? p.size - 1 : Number.MAX_SAFE_INTEGER, pos: 0 }];
      }
      try { R.fd = await fsp.open(item.path + '.part', fresh ? 'w' : 'r+'); } catch (e) { throw err('disk'); }
      if (fresh && item.size > 0) { try { await R.fd.truncate(item.size); } catch (e) { throw err('disk'); } }
      item.got = core.segGot(item.segs);
      item.status = 'downloading'; emit();
      await Promise.all(item.segs.filter((g) => !core.segDone(g)).map((g) => runSeg(item, g, R)));
      if (R.stop) return;
      if (!item.size) item.size = item.got;
      try { await R.fd.close(); } catch (e) { /* zamknięty */ } R.fd = null;
      if (item.sha) {
        item.status = 'verifying'; emit();
        const h = await hashFile(item.path + '.part');
        if (h !== item.sha) { try { await fsp.rm(item.path + '.part', { force: true }); } catch (e) { /* brak */ } item.segs = []; item.got = 0; throw err('sha'); }
      }
      if (exists(item.path)) { item.name = core.uniqueName(item.name, (n) => exists(path.join(item.dir, n))); item.path = path.join(item.dir, item.name); }
      await fsp.rename(item.path + '.part', item.path);
      item.status = 'done'; item.finished = Date.now(); item.speed = 0; item.segs = []; item.got = item.size; item.error = '';
    } catch (e) {
      if (!R.stop) { item.status = 'error'; item.error = norm(e); item.speed = 0; }
    } finally {
      if (R.fd) { try { await R.fd.close(); } catch (e) { /* zamknięty */ } R.fd = null; }
      runs.delete(item.id);
      if (item.removed && item.path) { try { await fsp.rm(item.path + '.part', { force: true }); } catch (e) { /* brak */ } }
      emit(); pump();
    }
  }

  function pump() {
    let active = 0; for (const i of items.values()) if (runs.has(i.id)) active++;
    for (const i of items.values()) { if (active >= opts.active) break; if (i.status === 'queued' && !runs.has(i.id)) { active++; run(i); } }
  }

  /* ---------- API ---------- */
  function add(urls, shaText) {
    const sha = core.parseSha256(shaText);
    if (sha === null) return urls.map(() => ({ ok: false, error: 'badsha' }));
    const out = [];
    for (const raw of urls) {
      const u = core.parseUrl(raw);
      if (!u) { out.push({ ok: false, error: 'badurl' }); continue; }
      if (Array.from(items.values()).some((i) => i.url === u.href && i.status !== 'error' && i.status !== 'done')) { out.push({ ok: false, error: 'dup' }); continue; }
      const id = 'd' + (seq++);
      items.set(id, { id, url: u.href, name: core.fileNameFrom(u.href, ''), dir, path: '', size: 0, got: 0, status: 'queued', error: '', segs: [], ranges: false, sha: urls.length === 1 ? sha : '', added: Date.now(), finished: 0, etag: '', speed: 0 });
      out.push({ ok: true, id });
    }
    emit(); pump(); return out;
  }
  function stopRun(id) { const R = runs.get(id); if (R) { R.stop = true; for (const r of R.reqs) { try { r.destroy(); } catch (e) { /* zamknięte */ } } } }
  function act(id, a) {
    const i = items.get(id); if (!i) return false;
    if (a === 'pause') { if (i.status === 'queued' || runs.has(id)) { stopRun(id); i.status = 'paused'; i.speed = 0; } }
    else if (a === 'resume') { if (i.status === 'paused' || i.status === 'error') { i.status = 'queued'; i.error = ''; } }
    else if (a === 'cancel' || a === 'remove') {
      i.removed = a === 'cancel' || i.status !== 'done'; stopRun(id); items.delete(id);
      if (i.removed && i.path && !runs.has(id)) fsp.rm(i.path + '.part', { force: true }).catch(() => {});
    }
    else return false;
    emit(); pump(); return true;
  }
  function clearDone() { for (const [id, i] of items) if (i.status === 'done') items.delete(id); emit(); }
  function setOpts(o) {
    if (!o || typeof o !== 'object') return;
    if ([1, 2, 4, 8].indexOf(+o.conns) >= 0) opts.conns = +o.conns;
    if ([1, 2, 3, 5].indexOf(+o.active) >= 0) opts.active = +o.active;
    if (isFinite(+o.limit) && +o.limit >= 0 && +o.limit <= 1e10) opts.limit = Math.floor(+o.limit);
    emit(); pump();
  }
  function setDir(d) { if (typeof d === 'string' && d && path.isAbsolute(d)) { dir = d; emit(); return true; } return false; }
  function target(id) { const i = items.get(id); return i ? (i.status === 'done' && i.path && exists(i.path) ? { file: i.path } : { dir: i.dir || dir }) : null; }
  function stopAll() { for (const id of Array.from(runs.keys())) { const i = items.get(id); stopRun(id); if (i && i.status !== 'done') i.status = 'paused'; } clearTimeout(saveT); saveNow(); }
  function saveNow() { const t = saveT; clearTimeout(t); if (!stateFile) return; try {
    const data = { dir, opts, items: Array.from(items.values()).map((i) => ({ id: i.id, url: i.url, name: i.name, dir: i.dir, path: i.path, size: i.size, got: i.got, status: i.status, error: i.error, segs: i.segs, ranges: i.ranges, sha: i.sha, added: i.added, finished: i.finished, etag: i.etag })) };
    fs.mkdirSync(path.dirname(stateFile), { recursive: true }); fs.writeFileSync(stateFile, JSON.stringify(data)); } catch (e) { /* best-effort */ } }

  /* prędkość: co sekundę z różnicy pobranych bajtów (wygładzona) */
  const lastGot = new Map();
  const tick = setInterval(() => {
    for (const i of items.values()) {
      if (i.status === 'downloading') { const p = lastGot.get(i.id) || i.got; const v = Math.max(0, i.got - p); i.speed = i.speed ? i.speed * 0.5 + v * 0.5 : v; lastGot.set(i.id, i.got); }
      else { i.speed = 0; lastGot.delete(i.id); }
    }
    if (runs.size) emit();
  }, 1000);
  if (tick.unref) tick.unref();

  load();
  /* plik pobrany przez okno serwisu: gotowy wpis na liście */
  function addDone(d) { const id = 'd' + (seq++); items.set(id, { id, url: d.url, name: d.name, dir: path.dirname(d.path), path: d.path, size: d.size, got: d.size, status: 'done', error: '', segs: [], ranges: false, sha: '', added: d.added, finished: Date.now(), etag: '', speed: 0 }); emit(); return id; }
  return { addDone, add, act, list, clearDone, setOpts, setDir, target, stopAll, load, _items: items, _runs: runs };
};
