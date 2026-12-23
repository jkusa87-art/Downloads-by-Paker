'use strict';
/* Oglądanie w trakcie pobierania: mały serwer tylko dla tego komputera (127.0.0.1), z losowym kluczem w adresie.
   Podaje wyłącznie filmy i nagrania z torrentów, które użytkownik sam pobiera. */
module.exports = function createPreview({ http, crypto, source }) {
  const key = crypto.randomBytes(18).toString('hex'); let server = null, port = 0;
  function handle(req, res) {
    const end = (code, h) => { res.writeHead(code, h || {}); res.end(); };
    const m = /^\/([0-9a-f]+)\/(t\d+)\/(\d+)\//.exec(req.url || '');
    if (!m || m[1] !== key || req.headers.host !== '127.0.0.1:' + port) return end(404);
    if (req.method !== 'GET' && req.method !== 'HEAD') return end(405);
    const f = source(m[2], +m[3]); if (!f) return end(404);
    let s = 0, e = f.length - 1; const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (r && (r[1] || r[2])) { if (r[1]) { s = +r[1]; if (r[2]) e = Math.min(e, +r[2]); } else s = Math.max(0, f.length - +r[2]); if (s > e) return end(416, { 'Content-Range': 'bytes */' + f.length }); }
    const h = { 'Content-Type': f.type, 'Accept-Ranges': 'bytes', 'Content-Length': e - s + 1, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (r) h['Content-Range'] = 'bytes ' + s + '-' + e + '/' + f.length;
    res.writeHead(r ? 206 : 200, h); if (req.method === 'HEAD') return res.end();
    const st = f.open(s, e); st.on('error', () => res.destroy()); res.on('close', () => st.destroy()); st.pipe(res);
  }
  async function url(id, n) {
    const f = source(id, n); if (!f) return null;
    if (!server) await new Promise((ok, no) => { server = http.createServer(handle); server.once('error', (x) => { server = null; no(x); }); server.listen(0, '127.0.0.1', () => { port = server.address().port; ok(); }); if (server.unref) server.unref(); });
    return 'http://127.0.0.1:' + port + '/' + key + '/' + id + '/' + n + '/' + encodeURIComponent(f.name);
  }
  return { url, stop: () => { if (server) { server.close(); if (server.closeAllConnections) server.closeAllConnections(); server = null; } } };
};
