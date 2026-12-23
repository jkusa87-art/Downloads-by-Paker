/* Udostępnia jeden plik telefonowi (emulatorowi); wypisuje link magnet i sumę SHA-256 pliku. */
import fs from 'fs'; import os from 'os'; import path from 'path'; import crypto from 'crypto'; import { createRequire } from 'module';
const lib = createRequire(path.join(process.cwd(), 'x.js')).resolve('webtorrent');
const WebTorrent = (await import(lib)).default;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nadawca-')), f = path.join(dir, 'Proba Paker.bin'), data = crypto.randomBytes(6e6);
fs.writeFileSync(f, data);
const c = new WebTorrent({ utp: false, dht: false, tracker: false, lsd: false, natUpnp: false, natPmp: false });
c.on('error', (e) => { console.error(e); process.exit(1); });
c.seed(f, { announceList: [] }, (t) => {
  fs.writeFileSync(process.argv[2], `magnet:?xt=urn:btih:${t.infoHash}&dn=Proba+Paker&x.pe=10.0.2.2:${c.address().port}\n${crypto.createHash('sha256').update(data).digest('hex')}\n`);
});
