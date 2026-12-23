'use strict';
/* Kanały RSS i Atom: program zagląda pod adresy, które dodał użytkownik, i pokazuje nowości albo pobiera je sam. */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (m, t) => t.replace(/&/g, '&amp;')).replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, k) => { if (k[0] !== '#') return ENT[k.toLowerCase()] || m; const n = /^#x/i.test(k) ? parseInt(k.slice(2), 16) : +k.slice(1); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }).trim();
const plain = (s) => decode(s).replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f\s]+/g, ' ').trim().slice(0, 300);
const tag = (x, n) => { const m = new RegExp('<' + n + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + n + '>', 'i').exec(x); return m ? m[1] : ''; };
const attrs = (s) => { const o = {}; for (const m of s.matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) o[m[1].toLowerCase()] = decode(m[3] != null ? m[3] : m[4]); return o; };

function parseFeed(xml, core, base) {
  xml = String(xml || ''); if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(xml.slice(0, 4000))) return null;
  const abs = (u) => { u = String(u || '').trim(); if (!u) return ''; if (core.isMagnet(u)) return u; try { u = new URL(u, base).href; } catch (e) { return ''; } return core.parseUrl(u) ? u : ''; };
  const head = xml.split(/<(?:item|entry)[\s>]/i)[0], items = [];
  for (const m of xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)) {
    if (items.length >= 200) break; const x = m[2], links = Array.from(x.matchAll(/<(?:link|enclosure|media:content)\s([^>]*?)\/?>/gi)).map((l) => attrs(l[1])), text = decode(tag(x, 'link'));
    const tor = (l) => /bittorrent/i.test(l.type || '') || /\.torrent(\?|$)/i.test(l.url || l.href || '') || /^magnet:/i.test(l.url || l.href || '');
    const best = links.find(tor) || links.find((l) => l.url || l.rel === 'enclosure');
    const url = abs(decode(tag(x, 'torrent:magnetURI'))) || (best ? abs(best.url || best.href) : '') || (/^magnet:|\.torrent(\?|$)/i.test(text) ? abs(text) : '');
    if (!url) continue;
    const title = plain(tag(x, 'title')) || core.fileNameFrom(url, ''), date = Date.parse(decode(tag(x, 'pubDate') || tag(x, 'published') || tag(x, 'updated') || tag(x, 'dc:date'))) || 0;
    items.push({ key: (plain(tag(x, 'guid') || tag(x, 'id')) || url).slice(0, 300), title, url, date, torrent: core.isMagnet(url) || !!(best && tor(best)) || /\.torrent(\?|$)/i.test(url) });
  }
  return { title: plain(tag(head, 'title')) || new URL(base).hostname, items };
}
/* „serial 1080p -napisy”: wszystkie słowa muszą być w tytule, a słów z minusem być nie może */
function matches(title, words) { const t = title.toLowerCase(); return String(words || '').toLowerCase().split(/\s+/).filter(Boolean).every((w) => (w[0] === '-' && w.length > 1 ? !t.includes(w.slice(1)) : t.includes(w))); }

function createFeeds({ core, fs, path, file, get, download, changed }) {
  let feeds = [], seq = 1, busy = false;
  try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); for (const f of d.feeds || []) if (f && core.parseUrl(f.url)) feeds.push({ id: seq++, url: f.url, title: String(f.title || ''), auto: !!f.auto, words: String(f.words || ''), seen: Array.isArray(f.seen) ? f.seen : [], got: Array.isArray(f.got) ? f.got : [], items: Array.isArray(f.items) ? f.items : [], at: +f.at || 0, error: '' }); } catch (e) { /* jeszcze nie ma kanałów */ }
  function save() { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify({ feeds: feeds.map(({ id, error, ...f }) => f) })); fs.renameSync(file + '.tmp', file); } catch (e) { /* zapiszemy przy następnej zmianie */ } if (changed) changed(); }
  const mark = (f, k) => { if (!f.seen.includes(k)) f.seen = f.seen.concat(k).slice(-3000); };
  const took = (f, k) => { mark(f, k); if (!f.got.includes(k)) f.got = f.got.concat(k).slice(-3000); };
  async function check(f) {
    let r = null; try { r = parseFeed(await get(f.url), core, f.url); } catch (e) { /* brak sieci albo zły adres */ }
    if (!feeds.includes(f)) return; f.at = Date.now(); if (!r) { f.error = 'feed'; return; }
    f.error = ''; f.title = r.title; f.items = r.items;
    for (const i of r.items) { if (f.auto && !f.seen.includes(i.key) && matches(i.title, f.words)) { let ok = false; try { ok = await download(i); } catch (e) { /* spróbujemy za pół godziny */ } if (ok) took(f, i.key); } else mark(f, i.key); }
  }
  async function refresh(force) { if (busy) return; busy = true; try { for (const f of feeds.slice()) if (force || Date.now() - f.at > 30 * 60000) { await check(f); save(); } } finally { busy = false; } }
  return {
    list: () => feeds.map((f) => ({ id: f.id, url: f.url, title: f.title || f.url, auto: f.auto, words: f.words, error: f.error, at: f.at, items: f.items.slice(0, 100).map((i) => ({ key: i.key, title: i.title, date: i.date, torrent: i.torrent, got: f.got.includes(i.key) })) })),
    async add(url) { const u = core.parseUrl(url); if (!u) return 'badurl'; if (feeds.some((f) => f.url === u.href)) return 'dup'; if (feeds.length >= 100) return 'feed'; const f = { id: seq++, url: u.href, title: '', auto: false, words: '', seen: [], got: [], items: [], at: 0, error: '' }; feeds.push(f); await check(f); if (f.error) { feeds = feeds.filter((x) => x !== f); return 'feed'; } save(); return ''; },
    remove(id) { feeds = feeds.filter((f) => f.id !== id); save(); },
    /* włączone pobieranie dotyczy tylko tego, co pojawi się później */
    set(id, o) { const f = feeds.find((x) => x.id === id); if (!f || !o) return; if (typeof o.words === 'string') f.words = o.words.slice(0, 300); if (typeof o.auto === 'boolean') { if (o.auto && !f.auto) for (const i of f.items) mark(f, i.key); f.auto = o.auto; } save(); },
    async take(id, key) { const f = feeds.find((x) => x.id === id), i = f && f.items.find((x) => x.key === key); if (!i) return false; let ok = false; try { ok = await download(i); } catch (e) { /* pokaże komunikat */ } if (ok) { took(f, key); save(); } return ok; },
    refresh, _check: check, _feeds: () => feeds,
  };
}
module.exports = { createFeeds, parseFeed, matches };
