'use strict';
/* Przeniesienie torrentów z qBittorrenta. Czytamy jego folder BT_backup (pliki <skrót>.torrent i <skrót>.fastresume);
   niczego w nim nie zmieniamy. Gotowe pliki zostają na miejscu, a zaczęte dowiązujemy do naszego folderu. */
/* bencode → obiekt; klucze jako tekst, wartości tekstowe jako Buffer */
function decode(b) {
  let p = 0, deep = 0; const bad = () => { throw new Error('bencode'); };
  const until = (c) => { const e = b.indexOf(c, p); if (e < 0 || e - p > 24) bad(); const s = b.toString('latin1', p, e); p = e + 1; return s; };
  const str = () => { const s = until(58); if (!/^\d+$/.test(s)) bad(); const n = +s; if (p + n > b.length) bad(); p += n; return b.subarray(p - n, p); };
  const val = () => {
    const c = b[p]; if (c === undefined || deep > 60) bad();
    if (c === 105) { p++; const s = until(101); if (!/^-?\d+$/.test(s)) bad(); return +s; }
    if (c === 108 || c === 100) { p++; deep++; const list = c === 108, o = list ? [] : Object.create(null); while (b[p] !== 101) { if (p >= b.length) bad(); if (list) o.push(val()); else { const k = str().toString('utf8'); o[k] = val(); } } p++; deep--; return o; }
    return str();
  };
  return val();
}
const text = (v) => (Buffer.isBuffer(v) ? v.toString('utf8') : '');

/* gdzie qBittorrent trzyma swoją listę */
function places({ path, env, home, platform }) {
  if (platform === 'win32') return [env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'qBittorrent', 'BT_backup')].filter(Boolean);
  return [path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'qBittorrent', 'BT_backup'), path.join(home, '.local', 'share', 'data', 'qBittorrent', 'BT_backup'), path.join(home, '.var', 'app', 'org.qbittorrent.qBittorrent', 'data', 'qBittorrent', 'BT_backup')];
}
const hashes = (fs, dir) => { try { return Array.from(new Set(fs.readdirSync(dir).map((f) => (/^([0-9a-f]{40})\.(torrent|fastresume)$/i.exec(f) || [])[1]).filter(Boolean).map((x) => x.toLowerCase()))); } catch (e) { return []; } };
function find(o) { for (const dir of places(o)) { const n = hashes(o.fs, dir).length; if (n) return { dir, count: n }; } return null; }
/* wskazany ręcznie: sam BT_backup albo folder programu przenośnego nad nim */
function locate(fs, path, dir) { for (const d of [dir, path.join(dir, 'BT_backup'), path.join(dir, 'data', 'BT_backup'), path.join(dir, 'profile', 'qBittorrent', 'data', 'BT_backup'), path.join(dir, 'qBittorrent', 'data', 'BT_backup')]) { const n = hashes(fs, d).length; if (n) return { dir: d, count: n }; } return null; }

/* co wiadomo o jednym torrencie: skąd, gdzie są pliki, które wybrano i ile już jest */
function readResume(buf) {
  const r = decode(buf), dirs = [r['qBt-savePath'], r.save_path, r['qBt-downloadPath']].map(text).filter(Boolean);
  return { dirs, name: text(r['qBt-name']), mapped: Array.isArray(r.mapped_files) ? r.mapped_files.map(text) : [], prio: Array.isArray(r.file_priority) ? r.file_priority.map(Number) : [],
    have: Buffer.isBuffer(r.pieces) ? r.pieces : null, sent: Math.max(0, +r.total_uploaded || 0), added: (+r.added_time || 0) * 1000, finished: Math.max(0, +r.completed_time || 0) * 1000 };
}

module.exports = { decode, places, find, locate, hashes, readResume };
