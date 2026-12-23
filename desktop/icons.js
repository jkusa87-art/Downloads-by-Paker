'use strict';
/* Ikony serwisów: program pobiera je ze strony danego serwisu (tak jak przeglądarka ikonę karty) i trzyma na dysku.
   W paczce programu nie ma cudzych znaków. Bez internetu zostaje znaczek z literami. */
const fs = require('fs'), path = require('path');
const https = (u) => { try { return new URL(u).protocol === 'https:'; } catch { return false; } };
const DAY = 864e5, MAX = 1 << 20;
const attr = (tag, n) => { const m = new RegExp('\\s' + n + '\\s*=\\s*("([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag); return m ? (m[2] ?? m[3] ?? m[4]).replace(/&amp;/g, '&') : ''; };
/* Adresy ikon ze strony, od najlepszej: duża ikona aplikacji, potem zwykłe według rozmiaru. */
function find(html, base) {
  const out = [];
  for (const [tag] of String(html).matchAll(/<link\b[^>]*>/gi)) {
    const rel = attr(tag, 'rel').toLowerCase().split(/\s+/), touch = rel.some(r => r.startsWith('apple-touch-icon'));
    if (!touch && !rel.includes('icon')) continue;
    let u; try { u = new URL(attr(tag, 'href'), base).href; } catch { continue; }
    if (!https(u)) continue;
    const px = parseInt(attr(tag, 'sizes'), 10) || (touch ? 180 : /svg/i.test(attr(tag, 'type') + u) ? 128 : 16);
    out.push({ u, score: Math.min(px, 256) + (touch ? 100 : 0) });
  }
  const list = out.sort((a, b) => b.score - a.score).map(x => x.u);
  for (const p of ['/apple-touch-icon.png', '/favicon.ico']) list.push(new URL(p, base).href);
  return [...new Set(list)].slice(0, 6);
}
function type(b) {
  if (b.length < 16) return null;
  const h = b.subarray(0, 12).toString('latin1');
  if (h.startsWith('\x89PNG')) return 'image/png'; if (h.startsWith('\xff\xd8\xff')) return 'image/jpeg'; if (h.startsWith('RIFF') && h.endsWith('WEBP')) return 'image/webp';
  if (h.startsWith('\0\0\x01\0')) return 'image/x-icon'; if (/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)?<svg[\s>]/i.test(b.subarray(0, 2000).toString('utf8'))) return 'image/svg+xml';
  return null;
}
async function get(fetch, url, max) {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000), credentials: 'omit' }); if (!r.ok) throw new Error('HTTP ' + r.status);
  const parts = []; let n = 0;
  for await (const c of r.body) { n += c.length; if (n > max) throw new Error('za duże'); parts.push(Buffer.from(c)); }
  return { body: Buffer.concat(parts), url: https(r.url) ? r.url : url };
}
class Icons {
  constructor(dir, fetch, changed, services) { this.services = services; this.dir = dir; this.fetch = fetch; this.changed = changed; this.busy = null; fs.mkdirSync(dir, { recursive: true }); }
  file(id) { return Object.hasOwn(this.services, id) ? path.join(this.dir, id) : null; }
  age(id) { try { return Date.now() - fs.statSync(this.file(id)).mtimeMs; } catch { return Infinity; } }
  /** { id: adres danych } – gotowe do pokazania na kafelku */
  list() { const o = {}; for (const id of Object.keys(this.services)) { const i = this.read(id); if (i) o[id] = `data:${i.type};base64,${i.body.toString('base64')}`; } return o; }
  read(id) { try { const b = fs.readFileSync(this.file(id)), t = type(b); return t ? { body: b, type: t } : null; } catch { return null; } }
  async take(id, urls) {
    for (const u of urls) try {
      const { body } = await get(this.fetch, u, MAX); if (!type(body)) continue;
      const f = this.file(id); fs.writeFileSync(f + '.tmp', body); fs.renameSync(f + '.tmp', f); this.changed(); return true;
    } catch { /* następny adres */ }
    return false;
  }
  // Pobiera brakujące ikony i odświeża starsze niż 30 dni.
  refresh() {
    return this.busy ||= Promise.all(Object.entries(this.services).filter(([id]) => this.age(id) > 30 * DAY).map(async ([id, s]) => {
      let urls; try { const p = await get(this.fetch, s, 6 << 20); urls = find(p.body.toString('utf8'), p.url); } catch { urls = find('', s); }
      await this.take(id, urls.concat('https://www.google.com/s2/favicons?sz=128&domain=' + new URL(s).hostname)); // ostatni: gdy strona nie odda ikony
    })).catch(() => {}).finally(() => { this.busy = null; });
  }
  // Zapas: ikona zgłoszona przez otwartą stronę serwisu.
  fromPage(id, urls) { if (this.age(id) === Infinity) this.take(id, urls.filter(u => https(u)).slice(0, 4)); }
}
module.exports = { Icons, find, type };
