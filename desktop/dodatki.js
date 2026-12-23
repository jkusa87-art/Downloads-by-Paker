'use strict';
/* Folder obserwowany, sprawdzanie gotowych plików w Windows Defenderze i to, co ma się stać po zakończeniu pobierania. */
const cp = require('child_process');

/* każdy nowy plik .torrent z folderu trafia na listę, a sam dostaje dopisek „.dodany” */
function createWatch({ fs, path, add }) {
  let dir = '', sizes = new Map(), bad = new Set(), busy = false;
  async function look() {
    if (!dir || busy) return; busy = true;
    try {
      const next = new Map();
      for (const n of (await fs.promises.readdir(dir)).filter((x) => /\.torrent$/i.test(x)).slice(0, 200)) {
        const p = path.join(dir, n), st = await fs.promises.stat(p).catch(() => null); if (!st || !st.isFile()) continue;
        const sig = st.size + '/' + st.mtimeMs; next.set(p, sig); if (sizes.get(p) !== sig || bad.has(p + sig)) continue; // czekamy, aż plik zapisze się do końca
        const r = add(p); if (r && (r.ok || r.error === 'dup')) await fs.promises.rename(p, p + '.dodany').catch(() => bad.add(p + sig)); else bad.add(p + sig);
      }
      sizes = next;
    } catch (e) { /* folder zniknął albo odłączono dysk */ } finally { busy = false; }
  }
  return { set: (d) => { if (d !== dir) { dir = d || ''; sizes = new Map(); bad = new Set(); } }, look };
}

function defender({ fs, path, env }) {
  const list = []; const base = path.join(env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows Defender', 'Platform');
  try { for (const d of fs.readdirSync(base).sort().reverse()) list.push(path.join(base, d, 'MpCmdRun.exe')); } catch (e) { /* starszy układ */ }
  list.push(path.join(env.ProgramFiles || 'C:\\Program Files', 'Windows Defender', 'MpCmdRun.exe'));
  return list.find((p) => { try { fs.accessSync(p); return true; } catch (e) { return false; } }) || '';
}
/* wynik: 'ok', 'bad' (znaleziono zagrożenie) albo '' (nie udało się sprawdzić); program niczego sam nie usuwa */
function scan(exe, file) {
  return new Promise((res) => {
    const c = cp.execFile(exe, ['-Scan', '-ScanType', '3', '-File', file, '-DisableRemediation'], { windowsHide: true, timeout: 30 * 60000, maxBuffer: 1 << 20 }, (e, out) => {
      if (!e) return res('ok'); res(e.code === 2 && /threat|found|zagro/i.test(String(out)) && !/failed|hr = 0x8/i.test(String(out)) ? 'bad' : '');
    });
    c.on('error', () => res(''));
  });
}

const POWER = {
  win32: { sleep: ['rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0']], off: ['shutdown.exe', ['/s', '/t', '0']] },
  linux: { sleep: ['systemctl', ['suspend']], off: ['systemctl', ['poweroff']] },
};
const power = (what) => { const c = (POWER[process.platform] || {})[what]; if (c) cp.execFile(c[0], c[1], { windowsHide: true }, () => {}); return !!c; };
/* odpala się raz, gdy wszystko, co pracowało, dobiegło końca */
function createAfter(fire) {
  let what = '', worked = false;
  return { get: () => what, set: (w) => { what = ['sleep', 'off', 'quit'].includes(w) ? w : ''; worked = false; }, tick: (items) => { if (!what) return; if (items.some((i) => ['downloading', 'probing', 'queued', 'verifying'].includes(i.status))) worked = true; else if (worked) { const w = what; what = ''; worked = false; fire(w); } } };
}
module.exports = { createWatch, defender, scan, power, createAfter };
