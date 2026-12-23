'use strict';
/* Sterowanie z telefonu w sieci domowej. Domyślnie wyłączone. Kod QR niesie klucz telefonu w części adresu po „#”,
   której przeglądarka nie wysyła; każde polecenie telefon podpisuje tym kluczem (HMAC-SHA256), a numer polecenia
   i losowy znak sesji nie pozwalają powtórzyć podsłuchanego. Sterować da się tylko z adresów prywatnych. */
const LOCAL = /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/, VIRTUAL = /vethernet|virtual|vmware|vbox|docker|wsl|hyper-v|loopback|tun|tap|wg|vpn|zerotier|tailscale|hamachi/i;
const PENDING = 5 * 60000, MAX = 6 * 1024 * 1024;
function createPhone({ http, crypto, fs, os, file, assets, run, onChange }) {
  const st = { on: false, port: 0, devices: [] }; let server = null, port = 0, error = '', pending = null, boot = '', last = new Map();
  try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); st.on = d.on === true; if (d.port > 1023 && d.port < 65536) st.port = Math.floor(d.port); for (const x of Array.isArray(d.devices) ? d.devices : []) if (x && /^[0-9a-f]{12}$/.test(x.id) && /^[0-9a-f]{32}$/.test(x.key)) st.devices.push({ id: x.id, key: x.key, name: String(x.name || '').slice(0, 60), seen: +x.seen || 0 }); } catch (e) { /* pierwszy raz */ }
  const save = () => { try { fs.writeFileSync(file + '.tmp', JSON.stringify(st), { mode: 0o600 }); fs.renameSync(file + '.tmp', file); } catch (e) { /* następnym razem */ } };
  const changed = () => { if (onChange) onChange(); };
  const addrs = () => { const out = []; for (const [n, l] of Object.entries(os.networkInterfaces())) for (const a of l || []) if ((a.family === 'IPv4' || a.family === 4) && !a.internal && LOCAL.test(a.address) && !/^169\.254\./.test(a.address)) out.push({ name: n, address: a.address, v: VIRTUAL.test(n) ? 1 : 0 }); return out.sort((a, b) => a.v - b.v).map(({ name, address }) => ({ name, address })); };
  const device = (ua) => { ua = String(ua || ''); const m = /Android [\d.]+; ([^;)]{2,40})/.exec(ua); return /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : m && !/^K$/.test(m[1].trim()) ? m[1].replace(/ Build.*/, '').trim() : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : 'Telefon'; };
  const HEAD = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" };
  function handle(req, res) {
    const end = (code, body, type) => { res.writeHead(code, Object.assign({ 'Content-Type': type || 'application/json; charset=utf-8' }, HEAD)); res.end(req.method === 'HEAD' ? '' : body || ''); };
    if (!LOCAL.test(String(req.socket.remoteAddress).replace(/^::ffff:/, '')) || !/^\d+\.\d+\.\d+\.\d+:\d+$/.test(req.headers.host || '')) return end(403);
    const p = String(req.url).split('?')[0];
    if (req.method === 'GET' || req.method === 'HEAD') { if (p === '/hello') return end(200, JSON.stringify({ boot })); const a = assets(p); return a ? end(200, a.data, a.type) : end(404); }
    if (req.method !== 'POST' || p !== '/api') return end(405);
    const id = String(req.headers['x-id'] || ''), n = +req.headers['x-n'], sign = String(req.headers['x-sign'] || '');
    if (pending && Date.now() > pending.exp) pending = null;
    const known = st.devices.find((d) => d.id === id), d = known || (pending && pending.id === id ? pending : null);
    if (!d || !Number.isSafeInteger(n) || !/^[0-9a-f]{64}$/.test(sign)) { req.resume(); return end(401); }
    if (req.headers['x-boot'] !== boot) { req.resume(); return end(409, JSON.stringify({ boot })); }
    const parts = []; let size = 0, dead = false;
    req.on('data', (c) => { size += c.length; if (size > MAX && !dead) { dead = true; end(413); req.destroy(); } else if (!dead) parts.push(c); });
    req.on('end', async () => {
      if (dead) return; const body = Buffer.concat(parts), want = crypto.createHmac('sha256', Buffer.from(d.key, 'hex')).update(boot + '\n' + n + '\n').update(body).digest();
      if (!crypto.timingSafeEqual(want, Buffer.from(sign, 'hex'))) return end(401);
      if (n <= (last.get(id) || 0)) return end(409, JSON.stringify({ boot })); last.set(id, n);
      const now = Date.now(); if (!known && !st.devices.includes(d)) { if (pending !== d) return end(401); pending = null; const x = { id: d.id, key: d.key, name: device(req.headers['user-agent']), seen: now }; st.devices.push(x); if (st.devices.length > 20) st.devices.shift(); save(); changed(); }
      else if (known && now - known.seen > 60000) { known.seen = now; save(); changed(); }
      let q; try { q = JSON.parse(body.toString('utf8')); } catch (e) { return end(400); }
      try { const r = await run(q && typeof q === 'object' ? q : {}); end(200, JSON.stringify(r === undefined ? null : r)); } catch (e) { end(500); }
    });
    req.on('error', () => {});
  }
  const listen = (p) => new Promise((ok) => { const s = http.createServer(handle); s.requestTimeout = 30000; s.maxConnections = 60; s.once('error', () => ok(null)); s.listen(p, '0.0.0.0', () => ok(s)); });
  async function start() {
    if (server) return true; boot = crypto.randomBytes(8).toString('hex'); last = new Map();
    server = (st.port ? await listen(st.port) : null) || await listen(47800 + crypto.randomInt(1000)) || await listen(0);
    if (!server) { error = 'port'; return false; } if (server.unref) server.unref(); error = ''; port = server.address().port; if (port !== st.port) { st.port = port; save(); } return true;
  }
  function stop() { pending = null; if (!server) return; server.close(); if (server.closeAllConnections) server.closeAllConnections(); server = null; port = 0; }
  const state = () => ({ on: st.on, error, port, addrs: addrs(), waiting: !!(pending && pending.exp > Date.now()), devices: st.devices.map(({ id, name, seen }) => ({ id, name, seen })) });
  async function set(on) { st.on = !!on; save(); if (st.on) await start(); else stop(); return state(); }
  function pair(address) {
    if (!server) return null; const l = addrs(), a = l.find((x) => x.address === address) || l[0]; if (!a) return null;
    pending = { id: crypto.randomBytes(6).toString('hex'), key: crypto.randomBytes(16).toString('hex'), exp: Date.now() + PENDING };
    return { address: a.address, url: 'http://' + a.address + ':' + port + '/#' + pending.id + '.' + pending.key };
  }
  const remove = (id) => { st.devices = st.devices.filter((d) => d.id !== id); save(); return state(); };
  return { start: () => (st.on ? start() : Promise.resolve(false)), stop, state, set, pair, remove, cancel: () => { pending = null; } };
}
module.exports = createPhone;
