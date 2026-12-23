'use strict';
/* Tworzenie torrenta, przypięcie do jednego połączenia (sprawdzane po adresie, z którego przychodzi ruch) i sterowanie z telefonu. */
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), http = require('http'), https = require('https'), net = require('net'), dgram = require('dgram'), vm = require('vm');
const { pathToFileURL } = require('url'), core = require('../shared/core.js'), createTorrents = require('../desktop/torrent.js'), createBinding = require('../desktop/wiazanie.js'), createPhone = require('../desktop/pilot.js');
const imp = (p) => import(pathToFileURL(path.join(__dirname, '../desktop/node_modules', p)).href);
const waitFor = async (fn, ms, what) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('timeout: ' + what); await new Promise((r) => setTimeout(r, 50)); } };
const OFF = { lsd: false, natUpnp: false, natPmp: false };
(async () => {
  const bind = createBinding({ net, dgram, http, https }), root = fs.mkdtempSync(path.join(os.tmpdir(), 'paker-tel-')), A = path.join(root, 'a'), B = path.join(root, 'b'); fs.mkdirSync(A); fs.mkdirSync(B);
  let addr = ''; const loadLib = async () => (await imp('webtorrent/index.js')).default, loadMaker = async () => ({ create: (await imp('create-torrent/index.js')).default, parse: (await imp('parse-torrent/index.js')).default });
  const make = (n, dir, o) => createTorrents(Object.assign({ core, fs, path, stateDir: path.join(root, n), getDir: () => dir, loadLib, loadMaker, netAddr: () => addr, bind, clientOpts: Object.assign({}, OFF, { dht: false }) }, o || {}));
  /* adres sieci po nazwie */
  assert.strictEqual(createBinding.address({ tun0: [{ family: 'IPv6', address: 'fe80::1' }, { family: 'IPv4', address: '10.8.0.2' }] }, 'tun0'), '10.8.0.2'); assert.strictEqual(createBinding.address({}, 'tun0'), ''); assert.strictEqual(createBinding.address({ x: [{ family: 'IPv4', address: '169.254.1.1' }] }, 'x'), '');

  /* trackery: zapisują, skąd przyszło zapytanie */
  const seen = { http: new Set(), udp: new Set(), peer: new Set() };
  const web = http.createServer((q, r) => { seen.http.add(q.socket.remoteAddress.replace('::ffff:', '')); if (q.url.startsWith('/stary')) { r.writeHead(302, { Location: q.url.replace('/stary', '') }); return r.end(); } r.end('d8:intervali60e5:peers0:e'); }); await new Promise((r) => web.listen(0, '0.0.0.0', r));
  const udp = dgram.createSocket('udp4'); udp.on('message', (m, i) => seen.udp.add(i.address)); await new Promise((r) => udp.bind(0, '127.0.0.1', r));
  const trackers = ['http://127.0.0.1:' + web.address().port + '/stary/announce', 'udp://127.0.0.1:' + udp.address().port, 'wss://zly.example', 'śmieć'];

  /* tworzenie */
  const src = path.join(root, 'Moja paczka'); fs.mkdirSync(path.join(src, 'ż'), { recursive: true }); const d1 = crypto.randomBytes(700000), d2 = crypto.randomBytes(90000); fs.writeFileSync(path.join(src, 'ż', 'film.mp4'), d1); fs.writeFileSync(path.join(src, 'b.txt'), d2);
  const E = make('s1', A); assert.strictEqual((await E.create(path.join(root, 'brak'), {})).error, 'disk'); assert.strictEqual((await E.create(src, { priv: true })).error, 'notracker');
  const c = await E.create(src, { trackers, comment: 'próba', seed: true }); assert.ok(c.ok, JSON.stringify(c)); assert.ok(core.isMagnet(c.magnet)); assert.strictEqual((c.magnet.match(/&tr=/g) || []).length, 2); assert.strictEqual(path.basename(c.file), 'Moja paczka.torrent');
  const buf = fs.readFileSync(c.file), info = await (await loadMaker()).parse(buf); assert.strictEqual(info.name, 'Moja paczka'); assert.strictEqual(info.comment, 'próba'); assert.strictEqual(info.announce.length, 2); assert.ok(!/webtorrent/i.test(buf.toString('latin1')));
  const one = await E.create(path.join(src, 'b.txt'), { trackers: [trackers[0]], priv: true }); const p1 = await (await loadMaker()).parse(fs.readFileSync(one.file)); assert.strictEqual(p1.private, true); assert.strictEqual(p1.name, 'b.txt'); assert.strictEqual(E.list().length, 1);
  await waitFor(() => E.list()[0].seeding && seen.http.has('127.0.0.1') && seen.udp.has('127.0.0.1'), 20000, 'udostępnianie i trackery');
  E.setOpts({ seed: false }); assert.ok(E.list()[0].seeding, 'własny torrent dalej się udostępnia'); assert.ok(E.act(c.id, 'unseed')); assert.ok(!E.list()[0].seeding); assert.ok(E.act(c.id, 'seed')); assert.ok(E.list()[0].seeding); assert.ok(E.media(c.id, info.files.findIndex((f) => /mp4$/.test(f.name))));

  /* zwykły klient udostępnia, a nasz ma łączyć się tylko z 127.0.0.9 */
  E.stopAll(); const E2 = make('s1', A); assert.ok(E2.list()[0].seeding || await waitFor(() => E2.list()[0].seeding, 5000, 'po ponownym starcie')); E2.stopAll();
  const WT = await loadLib(), DHT = (await imp('bittorrent-dht/index.js')).Client; const node = new DHT({ bootstrap: false }); await new Promise((r) => node.listen(0, '127.0.0.1', r)); const dhtSeen = new Set(); node._rpc.socket.socket.on('message', (m, i) => dhtSeen.add(i.address));
  const S = new WT(Object.assign({ utp: false, dht: false }, OFF)); S.on('error', (e) => { throw e; });
  const st = await new Promise((r) => S.seed(src, { announceList: [], name: 'Moja paczka' }, r)); st.on('wire', (w, a) => seen.peer.add(String(a).replace('::ffff:', '').split(':')[0]));
  seen.http.clear(); seen.udp.clear();
  const F = make('s2', B, { testPeers: ['127.0.0.1:' + S.address().port], clientOpts: Object.assign({}, OFF, { dht: { bootstrap: ['127.0.0.1:' + node.address().port] } }) });
  F.setOpts({ vpn: 'tun0' }); const x = F.add(buf, { all: true }); assert.ok(x.ok); await new Promise((r) => setTimeout(r, 2500));
  assert.strictEqual(F.list()[0].wait, 'vpn'); assert.deepStrictEqual([seen.http.size, seen.udp.size, seen.peer.size, dhtSeen.size], [0, 0, 0, 0], 'bez wybranego połączenia nic nie wychodzi');
  addr = '127.0.0.9'; F.vpnCheck(); await waitFor(() => F.list()[0].status === 'done', 30000, 'pobranie przez wybrane połączenie').catch((e) => { console.error(F.list()); throw e; });
  assert.ok(fs.readFileSync(path.join(B, 'Moja paczka', 'ż', 'film.mp4')).equals(d1)); await waitFor(() => seen.http.size && seen.udp.size && dhtSeen.size, 10000, 'trackery i DHT').catch(() => {});
  assert.deepStrictEqual([[...seen.peer], [...seen.http], [...seen.udp], [...dhtSeen]], [['127.0.0.9'], ['127.0.0.9'], ['127.0.0.9'], ['127.0.0.9']]);
  /* zmiana adresu tego samego połączenia i powrót do każdego połączenia */
  F.act(x.id, 'seed'); addr = '127.0.0.10'; F.vpnCheck(); seen.http.clear(); await waitFor(() => seen.http.has('127.0.0.10'), 15000, 'nowy adres'); assert.ok(!seen.http.has('127.0.0.1'));
  F.setOpts({ vpn: '' }); assert.strictEqual(bind.get(), ''); F.stopAll(); S.destroy(); node.destroy();

  /* ---------- telefon ---------- */
  const calls = [], file = path.join(root, 'telefon.json'), pages = { '/': 'strona' };
  const fakeOs = { networkInterfaces: () => ({ 'vEthernet (WSL)': [{ family: 'IPv4', address: '172.20.0.1' }], 'Wi-Fi': [{ family: 'IPv4', address: '192.168.1.5' }], lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }], pub: [{ family: 'IPv4', address: '8.8.8.8' }] }) };
  const mk = () => createPhone({ http, crypto, fs, os: fakeOs, file, run: async (q) => { calls.push(q); return { ok: q.do }; }, assets: (p) => (pages[p] ? { data: pages[p], type: 'text/html' } : null) });
  let P = mk(); assert.strictEqual(await P.start(), false, 'domyślnie wyłączone'); assert.strictEqual(P.pair(), null); let s = await P.set(true); assert.deepStrictEqual(s.addrs.map((a) => a.address), ['192.168.1.5', '172.20.0.1']);
  const port = s.port, base = 'http://127.0.0.1:' + port, link = P.pair(''), m = /^http:\/\/192\.168\.1\.5:(\d+)\/#([0-9a-f]{12})\.([0-9a-f]{32})$/.exec(link.url); assert.ok(m); assert.strictEqual(+m[1], port);
  const req = (method, p, h, body) => new Promise((ok, no) => { const r = http.request(base + p, { method, headers: h || {} }, (a) => { const l = []; a.on('data', (z) => l.push(z)); a.on('end', () => ok({ code: a.statusCode, h: a.headers, body: Buffer.concat(l).toString() })); }); r.on('error', no); r.end(body); });
  assert.strictEqual((await req('GET', '/')).body, 'strona'); assert.ok(/default-src 'none'/.test((await req('GET', '/')).h['content-security-policy'])); assert.strictEqual((await req('GET', '/../main.js')).code, 404); assert.strictEqual((await req('GET', '/', { Host: 'zly.example:1' })).code, 403); assert.strictEqual((await req('PUT', '/api')).code, 405);
  let boot = JSON.parse((await req('GET', '/hello')).body).boot; const sig = (key, n, body) => crypto.createHmac('sha256', Buffer.from(key, 'hex')).update(boot + '\n' + n + '\n' + body).digest('hex');
  const cmd = (q, n, o) => { const body = JSON.stringify(q); o = o || {}; return req('POST', '/api', { 'X-Id': o.id || m[2], 'X-Boot': o.boot || boot, 'X-N': n, 'X-Sign': o.sign || sig(o.key || m[3], n, body) }, o.body || body); };
  assert.strictEqual((await cmd({ do: 'list' }, 1, { key: '0'.repeat(32) })).code, 401); assert.strictEqual((await cmd({ do: 'list' }, 1, { id: 'a'.repeat(12) })).code, 401); assert.strictEqual(P.state().devices.length, 0);
  assert.deepStrictEqual(JSON.parse((await cmd({ do: 'list' }, 5)).body), { ok: 'list' }); assert.strictEqual(P.state().devices.length, 1); assert.strictEqual(P.state().waiting, false); assert.ok(!JSON.stringify(P.state()).includes(m[3]), 'klucz nie trafia do okna');
  assert.strictEqual((await cmd({ do: 'list' }, 5)).code, 409, 'powtórzone polecenie'); assert.strictEqual((await cmd({ do: 'list' }, 6, { body: '{"do":"act"}' })).code, 401, 'podmieniona treść'); assert.strictEqual((await cmd({ do: 'list' }, 7, { boot: 'x' })).code, 409); assert.strictEqual(calls.length, 1);
  P.stop(); P = mk(); await P.start(); const b1 = boot; boot = JSON.parse((await req('GET', '/hello')).body).boot; assert.notStrictEqual(boot, b1); assert.strictEqual((await cmd({ do: 'list' }, 8)).code, 200, 'telefon pamiętany po ponownym starcie'); assert.strictEqual((await cmd({ do: 'x' }, 9, { body: 'x'.repeat(7e6) }).catch(() => ({ code: 413 }))).code, 413);

  /* prawdziwa strona telefonu liczy te same podpisy co komputer */
  const txt = fs.readFileSync(path.join(__dirname, '../desktop/telefon/telefon.js'), 'utf8'), a = txt.indexOf('  const K = []'), z = txt.indexOf("  const m = /^#("); const h = vm.runInNewContext(txt.slice(a, z) + ';({hmac,hex,unhex})', { Uint8Array, Int32Array, DataView, Math, Array, parseInt });
  for (const n of [0, 1, 55, 56, 63, 64, 65, 1000, 70001]) { const k = crypto.randomBytes(16), v = crypto.randomBytes(n); assert.strictEqual(h.hex(h.hmac(h.unhex(k.toString('hex')), new Uint8Array(v))), crypto.createHmac('sha256', k).update(v).digest('hex'), 'HMAC ' + n); }
  assert.strictEqual(P.remove(m[2]).devices.length, 0); assert.strictEqual((await cmd({ do: 'list' }, 10)).code, 401, 'odłączony telefon'); assert.strictEqual((await P.set(false)).on, false); await assert.rejects(req('GET', '/'));
  web.close(); udp.close(); fs.rmSync(root, { recursive: true, force: true }); console.log('Tworzenie, VPN i telefon OK'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
