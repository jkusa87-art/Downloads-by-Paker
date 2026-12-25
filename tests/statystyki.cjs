'use strict';
/* Statystyki i przenoszenie torrentów z qBittorrenta (folder BT_backup jak w prawdziwym programie). */
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), { pathToFileURL } = require('url');
const core = require('../shared/core.js'), createTorrents = require('../desktop/torrent.js'), createStats = require('../desktop/statystyki.js'), Q = require('../desktop/przenoszenie.js');
const mod = (n) => import(pathToFileURL(path.join(__dirname, '../desktop/node_modules', n)).href), loadLib = async () => (await mod('webtorrent/index.js')).default, loadMaker = async () => ({ create: (await mod('create-torrent/index.js')).default, parse: (await mod('parse-torrent/index.js')).default });
const waitFor = async (fn, ms, what) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('timeout: ' + what); await new Promise((r) => setTimeout(r, 50)); } };
const enc = (v) => { if (typeof v === 'number') return Buffer.from('i' + v + 'e'); if (typeof v === 'string') v = Buffer.from(v); if (Buffer.isBuffer(v)) return Buffer.concat([Buffer.from(v.length + ':'), v]); if (Array.isArray(v)) return Buffer.concat([Buffer.from('l'), ...v.map(enc), Buffer.from('e')]); return Buffer.concat([Buffer.from('d'), ...Object.keys(v).sort().flatMap((k) => [enc(k), enc(v[k])]), Buffer.from('e')]); };
const OFF = { dht: false, tracker: false, lsd: false, natUpnp: false, natPmp: false, utPex: false };
(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paker-stat-'));
  /* statystyki */
  let t = new Date(2026, 11, 24, 23, 59).getTime(); const file = path.join(root, 's.json'), S = createStats({ fs, path, file, now: () => t });
  S.sample([{ id: '1', got: 500, added: 1 }], { down: 0, up: 0 }, 0); S.sample([{ id: '1', got: 800, added: 1 }], { down: 100, up: 40 }, 50); assert.deepStrictEqual(S.view().today, { down: 400, up: 40 });
  t += 120000; S.sample([{ id: '1', got: 800, added: 1 }, { id: '2', got: 70, added: t }], { down: 100, up: 40 }, 20); S.sample([], { down: 130, up: 40 }, 0); // nowy dzień, mały plik pobrany w całości
  let v = S.view(); assert.strictEqual(v.day, '2026-12-25'); assert.deepStrictEqual(v.today, { down: 100, up: 0 }); assert.deepStrictEqual(v.week, { down: 500, up: 40 }); assert.strictEqual(v.peak, 50); assert.strictEqual(v.best.day, '2026-12-24'); S.save();
  const S2 = createStats({ fs, path, file, now: () => t }); assert.deepStrictEqual(S2.view().all, { down: 500, up: 40 }); S2.sample([{ id: '1', got: 800, added: 1 }], { down: 0, up: 0 }, 0); assert.deepStrictEqual(S2.view().all, { down: 500, up: 40 }, 'po starcie nie liczymy starych plików'); S2.reset(); assert.strictEqual(S2.view().all.down, 0);
  fs.writeFileSync(file, '{zepsuty'); createStats({ fs, path, file }).view();
  /* bencode */
  assert.deepStrictEqual(Q.decode(Buffer.from('li-3e2:abe')).map(String), ['-3', 'ab']); for (const b of ['i5', '5:ab', 'd1:a', 'x', 'l'.repeat(200)]) assert.throws(() => Q.decode(Buffer.from(b)), b);

  /* qBittorrent */
  const WT = await loadLib(), lib = await loadMaker(), seeder = new WT(Object.assign({ utp: false }, OFF)), bt = path.join(root, 'qBittorrent', 'data', 'BT_backup'), save = path.join(root, 'Zapisane pliki'), out = path.join(root, 'pobrane'), src = path.join(root, 'zrodlo'); for (const d of [bt, save, out, src]) fs.mkdirSync(d, { recursive: true });
  const make = (n, files) => { for (const [f, s] of Object.entries(files)) { const p = path.join(src, n, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, crypto.randomBytes(s)); } return new Promise((r) => seeder.seed(path.join(src, n), { announceList: [], pieceLength: 16384 }, r)); };
  const put = (x, o, noTor) => { fs.writeFileSync(path.join(bt, x.infoHash + '.fastresume'), enc(Object.assign({ 'file-format': 'libtorrent resume file', total_uploaded: 5000, added_time: 1700000000, completed_time: 0, 'qBt-savePath': save.replace(/\\/g, '/'), save_path: save, pieces: Buffer.alloc(x.pieces.length, 1) }, o))); if (!noTor) fs.writeFileSync(path.join(bt, x.infoHash + '.torrent'), x.torrentFile); };
  const cp = (n) => fs.cpSync(path.join(src, n), path.join(save, n), { recursive: true });
  const A = await make('Gotowy ąę', { 'a.bin': 100000, 'pod/b.bin': 50000 }); cp('Gotowy ąę'); put(A, { completed_time: 1700000500 });
  /* zaczęty: połowa części, nazwa z dopiskiem .!qB */
  const C = await make('Zaczety', { 'c.mkv': 400000 }), full = fs.readFileSync(path.join(src, 'Zaczety', 'c.mkv')), n = C.pieces.length, half = Math.floor(n / 2), part = Buffer.alloc(400000); full.copy(part, 0, 0, half * 16384); fs.mkdirSync(path.join(save, 'Zaczety')); fs.writeFileSync(path.join(save, 'Zaczety', 'c.mkv.!qB'), part);
  put(C, { pieces: Buffer.from(Array.from({ length: n }, (x, k) => (k < half ? 1 : 0))), mapped_files: ['Zaczety/c.mkv.!qB'] });
  /* gotowy, ale bez folderu nadrzędnego i z pominiętym plikiem */
  const E = await make('Uklad', { 'e.bin': 60000, 'x.bin': 40000 }); fs.copyFileSync(path.join(src, 'Uklad', 'e.bin'), path.join(save, 'nowa nazwa.bin')); { const p = await lib.parse(E.torrentFile), k = p.files.findIndex((f) => /e\.bin$/.test(f.path)); put(E, { mapped_files: p.files.map((f, j) => (j === k ? 'nowa nazwa.bin' : 'x.bin')), file_priority: p.files.map((f, j) => (j === k ? 1 : 0)), completed_time: 1700000900 }); }
  const B = await make('Zniknal', { 'z.bin': 30000 }); put(B, {}); fs.writeFileSync(path.join(bt, 'a'.repeat(40) + '.fastresume'), 'smieci'); const M = await make('Magnet', { 'm.bin': 20000 }); put(M, {}, true);
  assert.deepStrictEqual(Q.locate(fs, path, root), { dir: bt, count: 6 }); assert.strictEqual(Q.locate(fs, path, src), null); assert.ok(Q.places({ path: path.win32, env: { LOCALAPPDATA: 'C:\\U\\AppData\\Local' }, platform: 'win32' })[0].endsWith('Local\\qBittorrent\\BT_backup'));
  const snap = () => { const o = {}; const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else o[p] = crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex'); } }; walk(bt); walk(save); return JSON.stringify(o); }, before = snap();
  const T = createTorrents({ core, fs, path, stateDir: path.join(root, 'stan'), getDir: () => out, loadLib, loadMaker, clientOpts: OFF, testPeers: ['127.0.0.1:' + seeder.address().port] });
  const r = await T.importQb(bt, { seed: true }); assert.deepStrictEqual([r.ok, r.found, r.done, r.part, r.dup], [true, 6, 2, 1, 0]); assert.deepStrictEqual(r.skipped.map((x) => x.why).sort(), ['desc', 'desc', 'files']); assert.strictEqual(snap(), before, 'pliki qBittorrenta bez zmian');
  const by = (x) => T.list().find((i) => i.name === x); let g = by('Gotowy ąę'); assert.strictEqual(g.status, 'done'); assert.strictEqual(g.path, path.join(save, 'Gotowy ąę')); assert.strictEqual(g.sent, 5000); assert.strictEqual(g.finished, 1700000500000);
  const c = by('Zaczety'); assert.strictEqual(c.status, 'paused'); assert.strictEqual(c.got, half * 16384); assert.strictEqual(by('Uklad').status, 'done'); assert.ok(fs.existsSync(path.join(out, 'Uklad', 'e.bin')));
  await waitFor(() => by('Gotowy ąę').seeding && by('Uklad').seeding, 20000, 'udostępnianie po kolei');
  assert.strictEqual((await T.importQb(bt)).dup, 3); const was = T.moved().down; T.act(c.id, 'resume'); await waitFor(() => by('Zaczety').status === 'done', 30000, 'dokończenie'); assert.ok(fs.readFileSync(path.join(out, 'Zaczety', 'c.mkv')).equals(full));
  const got = T.moved().down - was; assert.ok(got >= 400000 - half * 16384 && got < 400000 * 0.75, 'dociągnięta tylko brakująca część: ' + got);
  T.act(by('Gotowy ąę').id, 'remove'); await new Promise((x) => setTimeout(x, 500)); assert.ok(fs.existsSync(path.join(save, 'Gotowy ąę', 'a.bin')), 'usunięcie z listy nie kasuje plików');
  T.stopAll(); seeder.destroy(); fs.rmSync(root, { recursive: true, force: true }); console.log('Statystyki i przenoszenie OK'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
