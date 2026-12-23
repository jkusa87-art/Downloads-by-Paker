/* Pliki .torrent otwierane dwuklikiem w tym programie (Windows). Instalator zapisuje rodzaj pliku „PakerDownloads.torrent”,
   a program wpisuje siebie jako domyślny, gdy nikt inny się tym nie zajmuje albo gdy użytkownik zaznaczy to w ustawieniach.
   Wyboru zrobionego ręcznie w Windows (UserChoice) system nie pozwala zmienić programowi – wtedy otwieramy okno Windows. */
'use strict';
const { execFile } = require('child_process');
const TYPE = 'PakerDownloads.torrent', EXT = 'HKCU\\Software\\Classes\\.torrent';
const CHOICE = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.torrent\\UserChoice';
const value = (out) => { const m = /\sREG_(?:EXPAND_)?SZ\s+(.*?)\s*$/m.exec(String(out || '')); return m ? m[1].trim() : ''; };

module.exports = function createAssociation({ exe, platform = process.platform, run, openSettings = () => {} }) {
  const reg = run || ((args) => new Promise((ok) => execFile('reg.exe', args, { windowsHide: true, timeout: 8000 }, (err, out) => ok(err ? null : String(out)))));
  const read = async (key, name) => value(await reg(['query', key, ...(name ? ['/v', name] : ['/ve'])]));
  const write = async (key, data) => (await reg(['add', key, '/ve', '/t', 'REG_SZ', '/d', data, '/f'])) !== null;
  let on = false;
  async function look() {
    if (platform !== 'win32') return { on: false };
    const chosen = await read(CHOICE, 'ProgId'), type = chosen || await read('HKCR\\.torrent');
    const command = type ? await read(`HKCR\\${type}\\shell\\open\\command`) : '';
    on = type === TYPE && command.toLowerCase().includes(exe.toLowerCase());
    return { on, chosen, free: !chosen && !command };
  }
  async function take() {
    if (!(await write(`HKCU\\Software\\Classes\\${TYPE}`, 'Torrent'))) return false;
    await write(`HKCU\\Software\\Classes\\${TYPE}\\DefaultIcon`, `"${exe}",0`);
    await write(`HKCU\\Software\\Classes\\${TYPE}\\shell\\open\\command`, `"${exe}" "%1"`);
    return write(EXT, TYPE);
  }
  return {
    get on() { return on; },
    /** Przy starcie: bierzemy .torrent tylko wtedy, gdy żaden działający program go nie obsługuje. */
    async start(off) { const s = await look(); if (!s.on && s.free && !off && platform === 'win32') { await take(); await look(); } return on; },
    async set(want) {
      if (platform !== 'win32') return false;
      if (want) { await take(); const s = await look(); if (!s.on && s.chosen) openSettings(); }
      else { if (await read(EXT) === TYPE || on) await write(EXT, ''); await look(); }
      return on;
    },
  };
};
