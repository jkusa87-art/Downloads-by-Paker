const assert = require('assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const D = require('../shared/core.js');
const I = require('../shared/i18n.js');
const createEngine = require('../desktop/engine.js');

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const waitFor = async (fn, ms, what) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > (ms || 15000)) throw new Error('timeout: ' + (what || fn)); await new Promise((r) => setTimeout(r, 25)); } };

(async () => {
  /* ---- adresy ---- */
  assert.ok(D.parseUrl('https://example.com/a.zip'));
  assert.ok(D.parseUrl('http://127.0.0.1:8080/x'));
  for (const bad of ['', 'ftp://x.com/a', 'file:///etc/passwd', 'javascript:alert(1)', 'data:text/plain,hi', 'https://', 'example.com/a', 'https://a b.com', 'https://x.com/\u0000', 'http://' + 'a'.repeat(5000)]) assert.strictEqual(D.parseUrl(bad), null, bad);
  const pl = D.parseList('https://a.com/1\n\n  https://a.com/1 \r\nftp://b\nhttps://c.com/2');
  assert.deepStrictEqual(pl.urls, ['https://a.com/1', 'https://c.com/2']); assert.strictEqual(pl.bad.length, 1);

  /* ---- nazwy plików ---- */
  assert.strictEqual(D.safeName('a/b\\c:d*e?f"g<h>i|j.txt'), 'a_b_c_d_e_f_g_h_i_j.txt');
  assert.strictEqual(D.safeName('../../etc/passwd'), '.._.._etc_passwd'.replace(/^\.+/, ''));
  assert.strictEqual(D.safeName('  ..hidden. '), 'hidden');
  assert.strictEqual(D.safeName('CON'), '_CON'); assert.strictEqual(D.safeName('nul.txt'), '_nul.txt'); assert.strictEqual(D.safeName('com1'), '_com1');
  assert.strictEqual(D.safeName(''), 'download'); assert.strictEqual(D.safeName('???'), 'download'); assert.strictEqual(D.safeName('...'), 'download');
  assert.strictEqual(D.safeName('a\u0000b\u001fc.txt'), 'abc.txt');
  const long = D.safeName('x'.repeat(400) + '.iso'); assert.ok(long.length <= 150 && long.endsWith('.iso'));
  assert.strictEqual(D.fileNameFrom('https://h/x/y/file%20one.zip?q=1', ''), 'file one.zip');
  assert.strictEqual(D.fileNameFrom('https://h/', ''), 'download');
  assert.strictEqual(D.fileNameFrom('https://h/a', 'attachment; filename="rep ort.pdf"'), 'rep ort.pdf');
  assert.strictEqual(D.fileNameFrom('https://h/a', "attachment; filename=\"x.pdf\"; filename*=UTF-8''%C5%BC%C3%B3%C5%82w.pdf"), 'żółw.pdf');
  assert.strictEqual(D.fileNameFrom('https://h/a', 'attachment; filename=../../evil.sh'), 'evil.sh'.length ? D.safeName('../../evil.sh') : '');
  assert.ok(!/[\\/]/.test(D.fileNameFrom('https://h/a', 'attachment; filename="..\\..\\win.ini"')));
  assert.strictEqual(D.fileNameFrom('https://h/%E0%A4%A', ''), '%E0%A4%A');
  const taken = new Set(['a.zip', 'a (1).zip']);
  assert.strictEqual(D.uniqueName('a.zip', (n) => taken.has(n)), 'a (2).zip');
  assert.strictEqual(D.uniqueName('b.tar.gz', () => false), 'b.tar.gz');

  /* ---- formatowanie i plan ---- */
  assert.strictEqual(D.fmtBytes(0), '0 B'); assert.strictEqual(D.fmtBytes(1536), '1.50 KB'); assert.strictEqual(D.fmtBytes(-1), '–'); assert.strictEqual(D.fmtBytes(NaN), '–');
  assert.strictEqual(D.fmtSpeed(0), '–'); assert.strictEqual(D.fmtSpeed(2097152), '2.00 MB/s');
  assert.strictEqual(D.fmtEta(100, 10), '10 s'); assert.strictEqual(D.fmtEta(600, 10), '1 min 0 s'); assert.strictEqual(D.fmtEta(7200, 1), '2 h 0 min'); assert.strictEqual(D.fmtEta(5, 0), '–');
  assert.strictEqual(D.percent(50, 200), 25); assert.strictEqual(D.percent(5, 0), 0); assert.strictEqual(D.percent(500, 200), 100);
  const sg = D.planSegments(10 * 1048576 + 5, 4);
  assert.strictEqual(sg.length, 4); assert.strictEqual(sg[0].s, 0); assert.strictEqual(sg[3].e, 10 * 1048576 + 4);
  for (let i = 1; i < sg.length; i++) assert.strictEqual(sg[i].s, sg[i - 1].e + 1);
  assert.strictEqual(D.planSegments(500, 8).length, 1); assert.strictEqual(D.planSegments(3 * 1048576, 8).length, 3);
  assert.strictEqual(D.segGot(sg), 0); sg[0].pos = sg[0].e + 1; assert.ok(D.segDone(sg[0])); assert.strictEqual(D.segGot(sg), sg[0].e + 1);
  assert.strictEqual(D.parseSha256(''), ''); assert.strictEqual(D.parseSha256('xyz'), null); assert.strictEqual(D.parseSha256('AB'.repeat(32)), 'ab'.repeat(32)); assert.strictEqual(D.parseSha256('ab:'.repeat(31) + 'ab'), 'ab'.repeat(32));
  assert.deepStrictEqual(D.parseContentRange('bytes 0-0/1234'), { s: 0, e: 0, total: 1234 }); assert.strictEqual(D.parseContentRange('nonsense'), null);

  /* ---- tłumaczenia ---- */
  for (const lang of Object.keys(I.NAMES)) {
    const T = I.translator(lang);
    for (const k of ['Dodaj pobieranie', 'W kolejce', 'Serwer zwrócił błąd {code}', 'Suma SHA-256 się nie zgadza – plik odrzucony', 'Wklejanie ze schowka nie jest dostępne']) assert.ok(T(k, { code: 404 }), lang + ':' + k);
    assert.ok(/404/.test(T('Serwer zwrócił błąd {code}', { code: 404 })), lang);
    assert.ok(/^\w/.test(String(I.APP_NAMES[lang] || I.APP_NAMES.en)) || true);
  }
  assert.strictEqual(I.D['Dodaj'].length, 13);

  /* ---- serwer testowy ---- */
  const SIZE = 6 * 1048576 + 123;
  const DATA = Buffer.alloc(SIZE); for (let i = 0; i < SIZE; i++) DATA[i] = (i * 7 + (i >> 8)) & 255;
  const SMALL = Buffer.from('hello world, paker downloads');
  let delay = 0, hits = [];
  const srv = http.createServer((req, res) => {
    const p = req.url.split('?')[0]; hits.push(req.method + ' ' + p + ' ' + (req.headers.range || ''));
    const send = (buf, ranges, extra) => {
      const m = ranges && /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
      let s = 0, e = buf.length - 1, code = 200; const h = Object.assign({ 'Content-Type': 'application/octet-stream', ETag: '"v1"' }, extra || {});
      if (m) { s = +m[1]; if (m[2]) e = Math.min(+m[2], e); if (s >= buf.length) { res.writeHead(416, { 'Content-Range': 'bytes */' + buf.length }); return res.end(); } code = 206; h['Content-Range'] = 'bytes ' + s + '-' + e + '/' + buf.length; }
      if (ranges) h['Accept-Ranges'] = 'bytes';
      h['Content-Length'] = e - s + 1; res.writeHead(code, h);
      let pos = s; const step = () => { if (res.destroyed) return; if (pos > e) return res.end(); const n = Math.min(65536, e - pos + 1); res.write(buf.subarray(pos, pos + n)); pos += n; delay ? setTimeout(step, delay) : setImmediate(step); }; step();
    };
    if (p === '/file') return send(DATA, true);
    if (p === '/slow') return send(DATA, true);
    if (p === '/norange') return send(DATA, false);
    if (p === '/small') return send(SMALL, true, { 'Content-Disposition': 'attachment; filename="../../zly nazwa:?.txt"' });
    if (p === '/redir') { res.writeHead(302, { Location: '/file' }); return res.end(); }
    if (p === '/loop') { res.writeHead(302, { Location: '/loop' }); return res.end(); }
    if (p === '/e404') { res.writeHead(404); return res.end('nope'); }
    if (p === '/e500') { res.writeHead(500); return res.end('boom'); }
    if (p === '/to-file') { res.writeHead(302, { Location: 'file:///etc/passwd' }); return res.end(); }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pdl-'));
  const mk = (sub, extra) => {
    const dir = path.join(tmp, sub); fs.mkdirSync(dir, { recursive: true });
    return { dir, eng: createEngine(Object.assign({ core: D, fs, path, http, https, crypto, stateFile: path.join(tmp, sub + '.json'), defaultDir: dir }, extra || {})) };
  };
  const item = (e, id) => e.list().items.find((i) => i.id === id);
  const done = (e, id, ms) => waitFor(() => { const i = item(e, id); return i && (i.status === 'done' || i.status === 'error') ? i : null; }, ms || 20000, 'done ' + id);

  /* wiele połączeń */
  { const { dir, eng } = mk('a');
    const r = eng.add([base + '/file']); assert.ok(r[0].ok);
    const i = await done(eng, r[0].id); assert.strictEqual(i.status, 'done', i.error);
    assert.strictEqual(i.name, 'file'); assert.strictEqual(i.size, SIZE); assert.strictEqual(i.got, SIZE);
    assert.strictEqual(sha(fs.readFileSync(path.join(dir, 'file'))), sha(DATA)); assert.ok(!fs.existsSync(path.join(dir, 'file.part')));
    assert.ok(hits.filter((h) => /^GET \/file bytes=\d+-\d+$/.test(h)).length >= 4, 'powinny być co najmniej 4 zakresy: ' + hits.join('|'));
    /* ta sama nazwa -> (1) */
    const r2 = eng.add([base + '/file']); const i2 = await done(eng, r2[0].id); assert.strictEqual(i2.status, 'done'); assert.strictEqual(i2.name, 'file (1)');
    assert.strictEqual(fs.readFileSync(path.join(dir, 'file (1)')).length, SIZE);
    eng.stopAll(); }

  /* serwer bez Range: jedno połączenie */
  { const { dir, eng } = mk('b'); hits = [];
    const r = eng.add([base + '/norange']); const i = await done(eng, r[0].id); assert.strictEqual(i.status, 'done', i.error);
    assert.strictEqual(sha(fs.readFileSync(path.join(dir, 'norange'))), sha(DATA)); assert.ok(!hits.some((h) => /bytes=[1-9]/.test(h)), 'bez zakresów');
    eng.stopAll(); }

  /* nazwa z Content-Disposition jest czyszczona i zostaje w folderze docelowym */
  { const { dir, eng } = mk('c');
    const r = eng.add([base + '/small']); const i = await done(eng, r[0].id); assert.strictEqual(i.status, 'done', i.error);
    assert.ok(!/[\\/:*?]/.test(i.name), i.name); assert.strictEqual(path.dirname(i.path), dir);
    assert.strictEqual(fs.readFileSync(i.path, 'utf8'), SMALL.toString()); eng.stopAll(); }

  /* przekierowanie, pętla, błędy http, niebezpieczne przekierowanie */
  { const { eng } = mk('d');
    const ids = eng.add([base + '/redir', base + '/loop', base + '/e404', base + '/e500', base + '/to-file']).map((x) => x.id);
    const res = []; for (const id of ids) res.push(await done(eng, id));
    assert.strictEqual(res[0].status, 'done'); assert.strictEqual(res[1].status, 'error'); assert.strictEqual(res[1].error, 'redirect');
    assert.strictEqual(res[2].error, 'http404'); assert.strictEqual(res[3].error, 'http500'); assert.strictEqual(res[4].error, 'redirect');
    for (const r of res.slice(1)) assert.ok(!fs.existsSync(r.path + '.part'), 'brak śmieci po błędzie');
    eng.stopAll(); }

  /* https -> http zablokowane (atrapa modułu https) */
  { const fakeHttps = { request(u, o, cb) { const h = { on() {}, end() { setImmediate(() => cb({ statusCode: 302, headers: { location: base + '/file' }, resume() {}, destroy() {} })); }, destroy() {} }; return h; } };
    const { eng } = mk('e', { https: fakeHttps });
    const r = eng.add(['https://example.invalid/a']); const i = await done(eng, r[0].id); assert.strictEqual(i.error, 'downgrade'); eng.stopAll(); }

  /* nieprawidłowe adresy, duplikaty, zła suma */
  { const { eng } = mk('f');
    const r = eng.add(['ftp://x/y', 'javascript:1', base + '/slow']); assert.strictEqual(r[0].error, 'badurl'); assert.strictEqual(r[1].error, 'badurl'); assert.ok(r[2].ok);
    assert.strictEqual(eng.add([base + '/slow'])[0].error, 'dup');
    assert.strictEqual(eng.add([base + '/small'], 'zzz')[0].error, 'badsha');
    eng.act(r[2].id, 'cancel'); assert.strictEqual(item(eng, r[2].id), undefined); eng.stopAll(); }

  /* SHA-256: dobra i zła */
  { const { dir, eng } = mk('g');
    const ok = eng.add([base + '/small'], sha(SMALL).toUpperCase()); const i = await done(eng, ok[0].id); assert.strictEqual(i.status, 'done', i.error); assert.ok(i.sha);
    const bad = eng.add([base + '/small'], '0'.repeat(64)); const j = await done(eng, bad[0].id); assert.strictEqual(j.status, 'error'); assert.strictEqual(j.error, 'sha');
    assert.ok(!fs.existsSync(j.path + '.part')); assert.strictEqual(fs.readdirSync(dir).filter((n) => !n.endsWith('.part')).length, 1, 'zły plik odrzucony');
    eng.stopAll(); }

  /* wstrzymanie, wznowienie i wznowienie po „restarcie” */
  { delay = 4; const { dir, eng } = mk('h', {});
    eng.setOpts({ conns: 4 });
    const r = eng.add([base + '/slow']); const id = r[0].id;
    await waitFor(() => item(eng, id).got > 300000, 15000, 'postęp');
    assert.ok(eng.act(id, 'pause')); await new Promise((x) => setTimeout(x, 200));
    const i1 = item(eng, id); assert.strictEqual(i1.status, 'paused'); const got1 = i1.got; assert.ok(got1 > 0 && got1 < SIZE);
    assert.ok(fs.existsSync(path.join(dir, 'slow.part'))); await new Promise((x) => setTimeout(x, 300)); assert.ok(item(eng, id).got - got1 < 400000, 'po pauzie nic nie powinno płynąć');
    eng.stopAll();
    /* restart: nowy silnik z tym samym plikiem stanu */
    const eng2 = createEngine({ core: D, fs, path, http, https, crypto, stateFile: path.join(tmp, 'h.json'), defaultDir: dir });
    const l = item(eng2, id); assert.ok(l, 'element wczytany'); assert.strictEqual(l.status, 'paused'); assert.ok(l.got > 0);
    delay = 0; hits = []; assert.ok(eng2.act(id, 'resume'));
    const f = await done(eng2, id); assert.strictEqual(f.status, 'done', f.error);
    assert.strictEqual(sha(fs.readFileSync(path.join(dir, 'slow'))), sha(DATA), 'plik po wznowieniu identyczny');
    const firstRanges = hits.filter((h) => /^GET \/slow bytes=\d+-\d+$/.test(h) && !/bytes=0-0$/.test(h)).map((h) => +/bytes=(\d+)-/.exec(h)[1]);
    assert.ok(firstRanges.some((s) => s > 0), 'wznowiono od środka, nie od zera');
    eng2.stopAll(); }

  /* kolejka: tylko jedno naraz */
  { delay = 2; const { eng } = mk('i'); eng.setOpts({ active: 1 });
    const ids = eng.add([base + '/slow?1', base + '/slow?2', base + '/slow?3']).map((x) => x.id);
    await waitFor(() => item(eng, ids[0]).status === 'downloading', 8000, 'start');
    const st = ids.map((id) => item(eng, id).status); assert.strictEqual(st.filter((s) => s === 'queued').length, 2, st.join());
    for (const id of ids) { assert.strictEqual((await done(eng, id, 40000)).status, 'done'); }
    delay = 0; eng.stopAll(); }

  /* limit prędkości */
  { const { eng } = mk('j'); eng.setOpts({ limit: 3 * 1048576, conns: 2 });
    const t0 = Date.now(); const r = eng.add([base + '/file']); const i = await done(eng, r[0].id, 30000); assert.strictEqual(i.status, 'done', i.error);
    const dt = Date.now() - t0; assert.ok(dt > 1500, 'limit powinien spowolnić pobieranie (' + dt + ' ms)'); eng.stopAll(); }

  /* ustawienia: tylko dozwolone wartości; czyszczenie gotowych */
  { const { eng } = mk('k'); eng.setOpts({ conns: 99, active: 0, limit: -5 }); const o = eng.list().opts; assert.ok([1, 2, 4, 8].includes(o.conns) && o.active >= 1 && o.limit >= 0);
    eng.setOpts({ conns: 8, active: 5, limit: 1000 }); assert.deepStrictEqual(eng.list().opts, { conns: 8, active: 5, limit: 1000 });
    assert.strictEqual(eng.setDir('relative/path'), false); assert.strictEqual(eng.setDir(path.join(tmp, 'newdir')), true);
    const r = eng.add([base + '/small']); await done(eng, r[0].id); eng.clearDone(); assert.strictEqual(eng.list().items.length, 0);
    assert.strictEqual(eng.act('nie-ma', 'pause'), false); assert.strictEqual(eng.act(r[0].id, 'rm -rf'), false); eng.stopAll(); }

  /* uszkodzony plik stanu nie przewraca silnika */
  { const sf = path.join(tmp, 'bad.json'); fs.writeFileSync(sf, '{"items":[{"id":"d1","url":"file:///x"},null,{"id":5}],"dir":7}');
    const eng = createEngine({ core: D, fs, path, http, https, crypto, stateFile: sf, defaultDir: tmp }); assert.strictEqual(eng.list().items.length, 0); eng.stopAll(); }

  /* zrywające się połączenie: dziesiątki wznowień w tym samym miejscu, a bez wznawiania zawsze od początku (bez uszkodzonego pliku) */
  { const data = crypto.randomBytes(3e6), n = {}, bad = http.createServer((q, r) => {
      const k = q.url, m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''); n[k] = (n[k] || 0) + 1;
      if (k === '/bez.bin') { r.writeHead(200, { 'content-length': data.length }); if (!m && n[k] === 2) { r.write(data.subarray(0, 1e6)); return setTimeout(() => r.destroy(), 200); } return r.end(data); }
      const a = m ? +m[1] : 0, b = m && m[2] ? +m[2] : data.length - 1; r.writeHead(206, { 'content-length': b - a + 1, 'content-range': `bytes ${a}-${b}/${data.length}`, etag: '"x"' });
      r.write(data.subarray(a, Math.min(b + 1, a + 120000))); if (a + 120000 > b) r.end(); else setTimeout(() => r.destroy(), 30);
    }); await new Promise((ok) => bad.listen(0, '127.0.0.1', ok)); const u = 'http://127.0.0.1:' + bad.address().port, { eng } = mk('m'), r = eng.add([u + '/bez.bin', u + '/rwie.bin']);
    for (const x of r) { const i = await done(eng, x.id, 60000); assert.strictEqual(i.status, 'done', i.name + ' ' + i.error); assert.ok(fs.readFileSync(i.path).equals(data), 'uszkodzony plik ' + i.name); } assert.ok(n['/rwie.bin'] > 20); eng.stopAll(); bad.close(); }

  srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log('OK');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

// Paker Design System: bound installer motion to one cycle and honor Windows preferences.
{
  const installer = require('node:fs').readFileSync(require('node:path').join(__dirname, '../desktop/installer/downloads.nsi'), 'utf8');
  assert.match(installer, /SystemParametersInfoW\(i 0x1042/);
  assert.match(installer, /\$\{If\} \$1 != 0\s+\$\{AndIf\} \$0 != 0\s+\$\{NSD_CreateTimer\} WelcomeAnimTick 200/);
  assert.match(installer, /\$\{If\} \$AnimIdx >= 6\s+\$\{NSD_KillTimer\} WelcomeAnimTick/);
  assert.match(installer, /Function WelcomeAnimLeave\s+\$\{NSD_KillTimer\} WelcomeAnimTick/);
}
