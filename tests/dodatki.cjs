'use strict';
/* Oglądanie w trakcie, kanały RSS, folder obserwowany, akcja po zakończeniu. */
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const core = require('../shared/core.js'), createPreview = require('../desktop/podglad.js'), { createFeeds, parseFeed, matches } = require('../desktop/kanaly.js'), X = require('../desktop/dodatki.js');
const get = (u, h, method) => new Promise((ok, no) => http.request(u, { headers: h || {}, method: method || 'GET' }, (r) => { const a = []; r.on('data', (d) => a.push(d)); r.on('end', () => ok({ code: r.statusCode, h: r.headers, body: Buffer.concat(a) })); }).on('error', no).end());
(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paker-dod-')), data = crypto.randomBytes(5000), f = path.join(root, 'film.mp4'); fs.writeFileSync(f, data);
  assert.deepStrictEqual(['Film.MKV', 'a.flac', 'x.pdf', 'setup.exe', 'q.7z', 'bez'].map(core.kindOf), ['video', 'audio', 'doc', 'app', 'zip', 'other']);
  const P = createPreview({ http, crypto, source: (id, n) => (id === 't1' && n === 0 ? { name: 'film #1.mp4', type: 'video/mp4', length: 5000, open: (start, end) => fs.createReadStream(f, { start, end }) } : null) });
  assert.strictEqual(await P.url('t2', 0), null); const u = await P.url('t1', 0);
  let r = await get(u); assert.strictEqual(r.code, 200); assert.ok(r.body.equals(data)); assert.strictEqual(r.h['content-type'], 'video/mp4');
  r = await get(u, { Range: 'bytes=100-199' }); assert.strictEqual(r.code, 206); assert.ok(r.body.equals(data.subarray(100, 200))); assert.strictEqual(r.h['content-range'], 'bytes 100-199/5000');
  r = await get(u, { Range: 'bytes=-10' }); assert.ok(r.body.equals(data.subarray(4990))); assert.strictEqual((await get(u, { Range: 'bytes=9000-' })).code, 416);
  assert.strictEqual((await get(u.replace(/\/[0-9a-f]{36}\//, '/' + 'a'.repeat(36) + '/'))).code, 404); assert.strictEqual((await get(u, { Host: 'zly.example' })).code, 404); assert.strictEqual((await get(u, {}, 'POST')).code, 405); P.stop();

  const H = 'c12fe1c06bba254a9dc9f519b335aa7c1367a88a', item = (n, x) => `<item><title><![CDATA[Odcinek ${n} & 1080p]]></title><guid>g${n}</guid><pubDate>Wed, 23 Dec 2026 10:0${n}:00 GMT</pubDate>${x}</item>`;
  let xml = `<?xml version="1.0"?><rss version="2.0"><channel><title>Kanał &amp; test</title>${item(1, `<link>magnet:?xt=urn:btih:${H}&amp;dn=a</link>`)}${item(2, '<link>https://a.pl/strona</link><enclosure url="/b.torrent?x=1&amp;y=2" type="application/x-bittorrent"/>')}${item(3, '<link>https://a.pl/bez-pliku</link>')}</channel></rss>`;
  let p = parseFeed(xml, core, 'https://a.pl/rss'); assert.strictEqual(p.title, 'Kanał & test'); assert.deepStrictEqual(p.items.map((i) => i.url), ['magnet:?xt=urn:btih:' + H + '&dn=a', 'https://a.pl/b.torrent?x=1&y=2']); assert.strictEqual(p.items[0].title, 'Odcinek 1 & 1080p'); assert.ok(p.items[1].torrent && p.items[1].date > 0);
  p = parseFeed('<feed xmlns="http://www.w3.org/2005/Atom"><title>Atom</title><entry><title>Audycja</title><id>1</id><link rel="alternate" href="https://a.pl/x"/><link rel="enclosure" type="audio/mpeg" href="https://a.pl/x.mp3"/></entry></feed>', core, 'https://a.pl/'); assert.strictEqual(p.items[0].url, 'https://a.pl/x.mp3'); assert.ok(!p.items[0].torrent);
  assert.strictEqual(parseFeed('<html>', core, 'https://a.pl/'), null); assert.ok(matches('Odcinek 2 1080p', '1080P odcinek -720')); assert.ok(!matches('Odcinek 2 720p', '-720p'));
  const took = [], F = createFeeds({ core, fs, path, file: path.join(root, 'kanaly.json'), get: async () => xml, download: async (i) => { took.push(i.key); return true; } });
  assert.strictEqual(await F.add('ftp://a'), 'badurl'); assert.strictEqual(await F.add('https://a.pl/rss'), ''); assert.strictEqual(await F.add('https://a.pl/rss'), 'dup');
  const id = F.list()[0].id; F.set(id, { auto: true, words: 'odcinek -4' }); await F.refresh(true); assert.deepStrictEqual(took, [], 'starych nie pobiera');
  xml = xml.replace('<item>', item(4, '<link>https://a.pl/4.torrent</link>') + item(5, '<link>https://a.pl/5.torrent</link>') + '<item>'); await F.refresh(true); await F.refresh(true); assert.deepStrictEqual(took, ['g5']);
  assert.ok(await F.take(id, 'g1')); assert.ok(F.list()[0].items.find((i) => i.key === 'g1').got); const F2 = createFeeds({ core, fs, path, file: path.join(root, 'kanaly.json'), get: async () => xml, download: async (i) => { took.push(i.key); return true; } }); await F2.refresh(true); assert.strictEqual(took.length, 2, 'po restarcie pamięta');

  const w = path.join(root, 'obserwowany'), added = []; fs.mkdirSync(w); const W = X.createWatch({ fs, path, add: (x) => { added.push(path.basename(x)); return { ok: !/zly/.test(x) }; } }); W.set(w);
  fs.writeFileSync(path.join(w, 'a.torrent'), 'x'); fs.writeFileSync(path.join(w, 'zly.torrent'), 'x'); fs.writeFileSync(path.join(w, 'b.txt'), 'x'); await W.look(); assert.deepStrictEqual(added, []); await W.look(); await W.look(); assert.deepStrictEqual(added.sort(), ['a.torrent', 'zly.torrent']); assert.ok(fs.existsSync(path.join(w, 'a.torrent.dodany')));

  const fired = [], A = X.createAfter((x) => fired.push(x)); A.set('off'); A.tick([{ status: 'done' }]); assert.deepStrictEqual(fired, []); A.tick([{ status: 'queued' }]); A.tick([{ status: 'done' }, { status: 'paused' }]); A.tick([]); assert.deepStrictEqual(fired, ['off']); A.set('format'); assert.strictEqual(A.get(), '');
  fs.rmSync(root, { recursive: true, force: true }); console.log('Dodatki OK');
})().catch((e) => { console.error(e); process.exit(1); });
