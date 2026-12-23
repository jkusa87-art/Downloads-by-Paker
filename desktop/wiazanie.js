'use strict';
/* Przypięcie torrentów do jednego połączenia (np. VPN). Wszystkie gniazda biblioteki torrentów wychodzą z podanego adresu:
   połączenia z innymi, nasłuch, DHT, trackery i źródła WWW. Zwykłe pobieranie w programie korzysta z innych funkcji i zostaje bez zmian. */
module.exports = function createBinding({ net, dgram, http, https }) {
  let addr = '';
  const connect = net.connect, createServer = net.createServer, createSocket = dgram.createSocket;
  net.connect = function (o, ...rest) { return connect.call(net, addr && o && typeof o === 'object' ? Object.assign({}, o, { localAddress: addr }) : o, ...rest); };
  net.createServer = function (...a) {
    const s = createServer.apply(net, a), listen = s.listen;
    s.listen = function (port, ...rest) { return addr && typeof port === 'number' ? listen.call(s, { port, host: addr }, rest.find((x) => typeof x === 'function')) : listen.call(s, port, ...rest); };
    return s;
  };
  dgram.createSocket = function (...a) {
    const s = createSocket.apply(dgram, a), bind = s.bind;
    /* gniazdo bez jawnego „bind” Node wiąże sam tą samą metodą, więc obejmuje to też trackery UDP */
    s.bind = function (p, ...rest) { if (!addr) return bind.call(s, p, ...rest); return bind.call(s, { port: typeof p === 'number' ? p : (p && p.port) || 0, address: addr, exclusive: true }, rest.concat(p).find((x) => typeof x === 'function')); };
    return s;
  };
  const real = globalThis.fetch;
  async function boundFetch(url, o, hop) {
    o = o || {}; if (!addr) { const { agent, dispatcher, ...x } = o; return real(url, x); }
    const u = new URL(url); if (!/^https?:$/.test(u.protocol)) throw new TypeError('fetch failed');
    const headers = o.headers && typeof o.headers.entries === 'function' ? Object.fromEntries(o.headers.entries()) : o.headers || {};
    const res = await new Promise((ok, no) => { const r = (u.protocol === 'https:' ? https : http).request(u, { method: o.method || 'GET', headers, localAddress: addr, family: 4, agent: false, signal: o.signal }, ok); r.on('error', no); r.end(); });
    if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) { res.resume(); if ((hop || 0) >= 5) throw new TypeError('fetch failed'); return boundFetch(new URL(res.headers.location, u).href, o, (hop || 0) + 1); }
    const h = new Headers(); for (const [k, v] of Object.entries(res.headers)) h.set(k, Array.isArray(v) ? v.join(', ') : v);
    return new Response([204, 205, 304].includes(res.statusCode) ? null : require('stream').Readable.toWeb(res), { status: res.statusCode, headers: h });
  }
  /* biblioteka zapamiętuje „fetch” w chwili wczytania */
  async function load(fn) { globalThis.fetch = (u, o) => boundFetch(u, o); try { return await fn(); } finally { globalThis.fetch = real; } }
  return { set: (a) => { addr = a || ''; }, get: () => addr, load, fetch: boundFetch };
};
/* adres IPv4 połączenia o tej nazwie; bez adresu połączenie traktujemy jak nieobecne */
module.exports.address = (nets, name) => { const a = (nets[name] || []).find((x) => (x.family === 'IPv4' || x.family === 4) && !/^169\.254\./.test(x.address)); return a ? a.address : ''; };
