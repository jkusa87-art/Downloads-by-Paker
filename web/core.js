/* Pobieranie by Paker — rdzeń: adresy, nazwy plików, formatowanie, plan segmentów */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PakerDl = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* adres: tylko http i https, bez znaków sterujących, rozsądnej długości */
  function parseUrl(s) {
    s = String(s == null ? '' : s).trim();
    if (!s || s.length > 4096 || /[\u0000-\u001f\u007f\s]/.test(s)) return null;
    let u;
    try { u = new URL(s); } catch (e) { return null; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (!u.hostname) return null;
    return u;
  }
  /* wiele adresów, po jednym w wierszu (puste wiersze pomijamy, duplikaty też) */
  function parseList(text) {
    const out = [], bad = [], seen = new Set();
    for (const line of String(text || '').split(/\r?\n/)) {
      const t = line.trim(); if (!t) continue;
      if (isMagnet(t)) { if (!seen.has(t)) { seen.add(t); out.push(t); } continue; }
      const u = parseUrl(t);
      if (!u) { bad.push(t.slice(0, 200)); continue; }
      if (seen.has(u.href)) continue; seen.add(u.href); out.push(u.href);
    }
    return { urls: out, bad };
  }

  /* linki magnet: xt=urn:btih:<40 znaków hex albo 32 znaki base32> */
  function magnetHash(s) { const m = /[?&]xt=urn:btih:([0-9a-f]{40}|[a-z2-7]{32})(?=&|$)/i.exec(String(s || '')); return m ? m[1].toLowerCase() : ''; }
  const isMagnet = (s) => typeof s === 'string' && s.length <= 16384 && /^magnet:\?/i.test(s) && !/[\u0000-\u001f\u007f\s]/.test(s) && !!magnetHash(s);
  function magnetName(s) { const m = /[?&]dn=([^&]+)/i.exec(String(s || '')); return m ? safeName(decodeSafe(m[1].replace(/\+/g, ' ')), 'magnet') : 'magnet'; }

  /* bezpieczna nazwa pliku (bez ścieżek, znaków zakazanych i zarezerwowanych nazw Windows) */
  const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
  function safeName(name, fallback) {
    let n = String(name == null ? '' : name).normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, '').replace(/[\\/:*?"<>|]/g, '_');
    n = n.replace(/^[\s.]+/, '').replace(/[\s.]+$/, '');
    if (n.length > 150) { const m = /(\.[A-Za-z0-9]{1,10})$/.exec(n); const ext = m ? m[1] : ''; n = n.slice(0, 150 - ext.length) + ext; }
    if (!n || /^_+$/.test(n)) n = fallback || 'download';
    if (RESERVED.test(n)) n = '_' + n;
    return n;
  }
  function decodeSafe(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
  /* nazwa z nagłówka Content-Disposition (filename*= ma pierwszeństwo) albo z adresu */
  function fileNameFrom(url, disposition) {
    let name = '';
    if (disposition) {
      let m = /filename\*\s*=\s*([^']*)'[^']*'([^;]+)/i.exec(disposition);
      if (m) name = decodeSafe(m[2].trim().replace(/^"|"$/g, ''));
      else if ((m = /filename\s*=\s*"([^"]*)"/i.exec(disposition)) || (m = /filename\s*=\s*([^;]+)/i.exec(disposition))) name = m[1].trim();
    }
    if (!name) {
      try { const p = new URL(url).pathname.split('/').filter(Boolean); name = p.length ? decodeSafe(p[p.length - 1]) : ''; } catch (e) { /* brak */ }
    }
    return safeName(name, 'download');
  }
  /* „plik.zip” zajęty → „plik (1).zip” */
  function uniqueName(name, exists) {
    if (!exists(name)) return name;
    const m = /^(.*?)(\.[^.]{1,10})?$/.exec(name), base = m[1], ext = m[2] || '';
    for (let i = 1; i < 10000; i++) { const c = base + ' (' + i + ')' + ext; if (!exists(c)) return c; }
    return base + '-' + Date.now() + ext;
  }

  /* ---------- formatowanie ---------- */
  function fmtBytes(n) {
    if (typeof n !== 'number' || !isFinite(n) || n < 0) return '–';
    const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return (i === 0 ? n.toFixed(0) : n.toFixed(n >= 100 ? 0 : n >= 10 ? 1 : 2)) + ' ' + u[i];
  }
  const fmtSpeed = (b) => (typeof b === 'number' && b > 0 ? fmtBytes(b) + '/s' : '–');
  function fmtEta(left, speed) {
    if (!(speed > 0) || !(left >= 0)) return '–';
    let s = Math.round(left / speed);
    if (s < 60) return s + ' s';
    if (s < 3600) return Math.floor(s / 60) + ' min ' + (s % 60) + ' s';
    const h = Math.floor(s / 3600); s -= h * 3600;
    return h + ' h ' + Math.floor(s / 60) + ' min';
  }
  const percent = (got, size) => (size > 0 ? Math.max(0, Math.min(100, got / size * 100)) : 0);

  /* ---------- plan segmentów: n połączeń, każdy co najmniej minSeg bajtów ---------- */
  function planSegments(size, conns, minSeg) {
    minSeg = minSeg || 1048576;
    const n = Math.max(1, Math.min(conns | 0 || 1, Math.floor(size / minSeg) || 1));
    const base = Math.floor(size / n), out = [];
    for (let i = 0; i < n; i++) { const s = i * base, e = i === n - 1 ? size - 1 : s + base - 1; out.push({ s, e, pos: s }); }
    return out;
  }
  const segDone = (seg) => seg.pos > seg.e;
  const segGot = (segs) => segs.reduce((a, g) => a + Math.max(0, Math.min(g.pos, g.e + 1) - g.s), 0);

  /* skrót SHA-256: 64 znaki szesnastkowe (spacje i dwukropki dozwolone) */
  function parseSha256(s) {
    const t = String(s || '').replace(/[\s:]/g, '').toLowerCase();
    if (!t) return '';
    return /^[0-9a-f]{64}$/.test(t) ? t : null;
  }
  /* ścieżka Content-Range: "bytes 0-0/1234" → { s, e, total } */
  function parseContentRange(h) {
    const m = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(String(h || '').trim());
    return m ? { s: +m[1], e: +m[2], total: m[3] === '*' ? 0 : +m[3] } : null;
  }

  /* limity obowiązujące teraz: zwykłe albo wolniejsze (włączone ręcznie lub z harmonogramu); dni: bit 0 = poniedziałek */
  function speedNow(o, now) {
    const min = now.getHours() * 60 + now.getMinutes(), day = (now.getDay() + 6) % 7, on = (d) => !!(o.schedDays & (1 << ((d + 7) % 7)));
    const inside = o.schedFrom === o.schedTo ? on(day) : o.schedFrom < o.schedTo ? on(day) && min >= o.schedFrom && min < o.schedTo : (on(day) && min >= o.schedFrom) || (on(day - 1) && min < o.schedTo);
    const slow = !!(o.altOn || (o.sched && inside));
    return { slow, limit: slow ? o.altLimit : o.limit, up: slow ? o.altUp : o.upLimit };
  }
  /* rodzaj pliku po rozszerzeniu */
  const KINDS = { video: 'mp4 m4v mkv webm avi mov wmv mpg mpeg ts m2ts ogv flv 3gp', audio: 'mp3 m4a m4b flac ogg oga opus wav aac wma aiff', image: 'jpg jpeg png gif webp bmp tif tiff heic svg psd', doc: 'pdf epub mobi azw3 djvu doc docx odt rtf txt xls xlsx ods csv ppt pptx odp cbz cbr', app: 'exe msi msix apk dmg pkg deb rpm appimage iso img', zip: 'zip rar 7z tar gz bz2 xz zst tgz' };
  const BY = {}; for (const k of Object.keys(KINDS)) for (const e of KINDS[k].split(' ')) BY[e] = k;
  const kindOf = (name) => { const m = /\.([a-z0-9]{1,8})$/i.exec(String(name || '')); return (m && BY[m[1].toLowerCase()]) || 'other'; };
  return { kindOf, speedNow, parseUrl, parseList, isMagnet, magnetHash, magnetName, safeName, fileNameFrom, uniqueName, fmtBytes, fmtSpeed, fmtEta, percent, planSegments, segDone, segGot, parseSha256, parseContentRange };
});
