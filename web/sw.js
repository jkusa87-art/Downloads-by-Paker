if ('serviceWorker' in navigator && window.isSecureContext && !window.PakerAndroid && !window.paker) navigator.serviceWorker.register('sw.js').catch(() => {});
const C = 'paker-downloads-v10', F = ['./', "app.js", "core.js", "i18n.js", "index.html", "paker-ads.js", "paker-theme.js", "register-sw.js", "style.css", "icon.png", 'manifest.webmanifest'];
const urls = new Set(F.map(f => new URL(f, self.registration.scope).href));
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(F)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => /^paker-downloads-v\d+$/.test(k) && k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  u.search = ''; u.hash = '';
  if (!urls.has(u.href)) return;
  e.respondWith(caches.open(C).then(async c => {
    // z pamięci od razu, a w tle pobieramy nową wersję – pojawi się przy następnym otwarciu
    const cached = await c.match(u.href), net = fetch(e.request).then(r => { if (r.ok) c.put(u.href, r.clone()); return r; });
    if (!cached) return net;
    e.waitUntil(net.catch(() => {}));
    return cached;
  }));
});
