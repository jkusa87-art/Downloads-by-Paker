'use strict';
/* Torrenty bez internetu: jeden klient udostępnia folder, silnik programu pobiera od niego wybrane pliki. */
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const core = require('../shared/core.js'), createTorrents = require('../desktop/torrent.js');
const { pathToFileURL } = require('url');
const loadLib = async () => (await import(pathToFileURL(path.join(__dirname, '../desktop/node_modules/webtorrent/index.js')).href)).default;
const waitFor = async (fn, ms, what) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('timeout: ' + what); await new Promise((r) => setTimeout(r, 50)); } };
let nets = ['eth0'];
const netAddr = (n) => (nets.includes(n) ? '127.0.0.1' : '');
const OFF = { dht: false, tracker: false, lsd: false, natUpnp: false, natPmp: false, utPex: false };
(async () => {
  const H = 'c12fe1c06bba254a9dc9f519b335aa7c1367a88a';
  assert.ok(core.isMagnet('magnet:?xt=urn:btih:' + H + '&dn=Test+plik')); assert.strictEqual(core.magnetName('magnet:?xt=urn:btih:' + H + '&dn=Test+plik'), 'Test plik');
  for (const bad of ['magnet:?dn=x', 'magnet:?xt=urn:btih:123', 'https://a.pl', 'magnet:?xt=urn:btih:' + H + ' x']) assert.ok(!core.isMagnet(bad), bad);
  assert.deepStrictEqual(core.parseList('https://a.com/1\nmagnet:?xt=urn:btih:' + H).urls.length, 2);

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paker-tor-')), src = path.join(root, 'Paczka'), out = path.join(root, 'pobrane');
  fs.mkdirSync(path.join(src, 'b'), { recursive: true }); fs.mkdirSync(out);
  const a = crypto.randomBytes(900000), b = crypto.randomBytes(2500000), c = crypto.randomBytes(40000);
  fs.writeFileSync(path.join(src, 'a.bin'), a); fs.writeFileSync(path.join(src, 'b', 'b.bin'), b); fs.writeFileSync(path.join(src, 'z.bin'), c);
  const WT = await loadLib(), seeder = new WT(Object.assign({ utp: false }, OFF));
  const t = await new Promise((res) => seeder.seed(src, { announceList: [] }, res)), port = seeder.address().port;
  const make = () => createTorrents({ core, fs, path, stateDir: path.join(root, 'stan'), getDir: () => out, loadLib, netAddr, clientOpts: OFF, testPeers: ['127.0.0.1:' + port] });

  /* magnet → lista plików → wybór jednego → tylko on zostaje na dysku */
  const E = make(); const m = 'magnet:?xt=urn:btih:' + t.infoHash;
  assert.strictEqual(E.add('magnet:?xt=zle').error, 'badurl');
  const r = E.add(m); assert.ok(r.ok); assert.strictEqual(E.add(m).error, 'dup');
  let i = await waitFor(() => E.list().find((x) => x.id === r.id && x.status === 'choose'), 20000, 'lista plików');
  assert.strictEqual(i.name, 'Paczka'); assert.strictEqual(i.files.length, 3); assert.deepStrictEqual(fs.readdirSync(out), [], 'przed wyborem nic nie zapisano');
  const n = i.files.findIndex((f) => /b\.bin$/.test(f.name));
  assert.strictEqual(E.choose(r.id, []), false); assert.strictEqual(E.choose(r.id, [99]), false); assert.ok(E.choose(r.id, [n]));
  i = await waitFor(() => E.list().find((x) => x.id === r.id && x.status === 'done'), 30000, 'pobranie');
  assert.ok(fs.readFileSync(path.join(out, 'Paczka', 'b', 'b.bin')).equals(b)); assert.ok(!fs.existsSync(path.join(out, 'Paczka', 'a.bin'))); assert.ok(!fs.existsSync(path.join(out, 'Paczka', 'z.bin')));
  assert.strictEqual(i.seeding, false, 'domyślnie nie udostępniamy po pobraniu');

  /* ten sam torrent drugi raz: nie nadpisuje pierwszego folderu; wstrzymanie i wznowienie po ponownym starcie */
  E.setOpts({ limit: 700000, auto: false });
  const r2 = E.add(Buffer.from(t.torrentFile)); assert.ok(r2.ok);
  await waitFor(() => E.list().find((x) => x.id === r2.id && x.status === 'choose'), 20000, 'lista z pliku'); E.choose(r2.id, [0, 1, 2]);
  await waitFor(() => E.list().find((x) => x.id === r2.id && x.got > 200000), 20000, 'początek'); E.stopAll();
  const F = make(); assert.strictEqual(F.list().find((x) => x.id === r2.id).status, 'paused'); F.act(r2.id, 'resume');
  i = await waitFor(() => F.list().find((x) => x.id === r2.id && x.status === 'done'), 40000, 'wznowienie');
  assert.notStrictEqual(i.path, path.join(out, 'Paczka')); assert.ok(fs.readFileSync(path.join(i.path, 'a.bin')).equals(a)); assert.ok(fs.readFileSync(path.join(i.path, 'z.bin')).equals(c));

  /* anulowanie sprząta tylko swoje pliki */
  F.setOpts({ limit: 300000 }); const before = fs.readdirSync(out).sort(); const r3 = F.add(m);
  await waitFor(() => F.list().find((x) => x.id === r3.id && x.status === 'choose'), 20000, 'trzeci'); F.choose(r3.id, [0, 1, 2]);
  await waitFor(() => F.list().find((x) => x.id === r3.id && x.got > 50000), 20000, 'trzeci start'); F.act(r3.id, 'cancel');
  await waitFor(() => JSON.stringify(fs.readdirSync(out).sort()) === JSON.stringify(before), 10000, 'sprzątanie'); assert.ok(fs.existsSync(path.join(out, 'Paczka', 'b', 'b.bin')));

  /* kolejka: przy jednym naraz drugi czeka, a po anulowaniu pierwszego rusza sam */
  fs.mkdirSync(path.join(root, 'Druga')); fs.writeFileSync(path.join(root, 'Druga', 'd.bin'), crypto.randomBytes(700000));
  const t2 = await new Promise((res) => seeder.seed(path.join(root, 'Druga'), { announceList: [] }, res));
  F.setOpts({ torActive: 1, limit: 200000, ratio: 0, port: 99999, conns: 3 }); assert.strictEqual(F.opts.torActive, 1); assert.strictEqual(F.opts.port, 0); assert.strictEqual(F.opts.conns, 10);
  const q1 = F.add(m); await waitFor(() => F.list().find((x) => x.id === q1.id && x.status === 'choose'), 20000, 'q1'); F.choose(q1.id, [0, 1, 2]);
  const q2 = F.add(Buffer.from(t2.torrentFile)); await waitFor(() => F.list().find((x) => x.id === q2.id && x.status === 'queued'), 20000, 'w kolejce');
  F.setOpts({ limit: 0 }); F.act(q1.id, 'cancel'); await waitFor(() => F.list().find((x) => x.id === q2.id && x.status === 'done'), 40000, 'drugi z kolejki');
  /* zniknięcie wybranego połączenia zatrzymuje torrenty, powrót je wznawia; po ponownym uruchomieniu wracają same */
  nets = ['tun0']; F.setOpts({ vpn: 'tun0', limit: 250000, auto: true });
  const v = F.add(m); await waitFor(() => F.list().find((x) => x.id === v.id && x.status === 'choose'), 20000, 'v'); F.choose(v.id, [0, 1, 2]);
  await waitFor(() => F.list().find((x) => x.id === v.id && x.got > 50000), 20000, 'v start');
  nets = ['eth0']; F.vpnCheck(); let w = F.list().find((x) => x.id === v.id); assert.strictEqual(w.status, 'queued'); assert.strictEqual(w.wait, 'vpn'); assert.strictEqual(w.speed, 0);
  nets = ['eth0', 'tun0']; F.vpnCheck(); assert.strictEqual(F.list().find((x) => x.id === v.id).status, 'downloading');
  await new Promise((r) => setTimeout(r, 700)); F.stopAll(); const G = make(); G.setOpts({ limit: 0, vpn: '', encrypt: false }); // zmiana szyfrowania zakłada nowego klienta
  await waitFor(() => G.list().find((x) => x.id === v.id && x.status === 'done'), 40000, 'sam wrócił');
  assert.strictEqual(core.speedNow({ schedDays: 1, sched: true, schedFrom: 1320, schedTo: 360, altLimit: 5, altUp: 6, limit: 1, upLimit: 2 }, new Date(2024, 0, 2, 5)).limit, 5); // poniedziałek 22:00–6:00
  for (const [d, h, x] of [[1, 5, false], [1, 23, true], [2, 7, false], [2, 23, false]]) assert.strictEqual(core.speedNow({ schedDays: 1, sched: true, schedFrom: 1320, schedTo: 360 }, new Date(2024, 0, d, h)).slow, x);
  G.stopAll();

  /* zepsuty plik */
  const r4 = F.add(Buffer.from('to nie jest torrent, tylko zwykły tekst')); await waitFor(() => F.list().find((x) => x.id === r4.id && x.status === 'error'), 10000, 'błąd opisu');
  F.stopAll(); seeder.destroy(); fs.rmSync(root, { recursive: true, force: true });
  console.log('Torrenty OK'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
