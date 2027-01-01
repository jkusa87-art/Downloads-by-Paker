/* Kod QR by Paker: generator napisany od zera na podstawie normy ISO/IEC 18004 (pakersoft.com).
   Uzycie: var q = qrcode(0, 'M'); q.addData('tekst'); q.make(); q.getModuleCount(); q.isDark(wiersz, kolumna);
   0 = najmniejsza wersja, w ktorej miesci sie tresc. Sam ES5, bo dziala tez na starszych telewizorach. */
var qrcode = (function () {
  'use strict';
  // kolumny: L, M, Q, H; wiersze: wersje 1-40
  var KOREKCJA = [[7, 10, 13, 17], [10, 16, 22, 28], [15, 26, 18, 22], [20, 18, 26, 16], [26, 24, 18, 22], [18, 16, 24, 28], [20, 18, 18, 26], [24, 22, 22, 26], [30, 22, 20, 24], [18, 26, 24, 28],
    [20, 30, 28, 24], [24, 22, 26, 28], [26, 22, 24, 22], [30, 24, 20, 24], [22, 24, 30, 24], [24, 28, 24, 30], [28, 28, 28, 28], [30, 26, 28, 28], [28, 26, 26, 26], [28, 26, 30, 28],
    [28, 26, 28, 30], [28, 28, 30, 24], [30, 28, 30, 30], [30, 28, 30, 30], [26, 28, 30, 30], [28, 28, 28, 30], [30, 28, 30, 30], [30, 28, 30, 30], [30, 28, 30, 30], [30, 28, 30, 30],
    [30, 28, 30, 30], [30, 28, 30, 30], [30, 28, 30, 30], [30, 28, 30, 30], [30, 28, 30, 30], [30, 28, 30, 30], [30, 28, 30, 30], [30, 28, 30, 30], [30, 28, 30, 30], [30, 28, 30, 30]];
  var BLOKI = [[1, 1, 1, 1], [1, 1, 1, 1], [1, 1, 2, 2], [1, 2, 2, 4], [1, 2, 4, 4], [2, 4, 4, 4], [2, 4, 6, 5], [2, 4, 6, 6], [2, 5, 8, 8], [4, 5, 8, 8],
    [4, 5, 8, 11], [4, 8, 10, 11], [4, 9, 12, 16], [4, 9, 16, 16], [6, 10, 12, 18], [6, 10, 17, 16], [6, 11, 16, 19], [6, 13, 18, 21], [7, 14, 21, 25], [8, 16, 20, 25],
    [8, 17, 23, 25], [9, 17, 23, 34], [9, 18, 25, 30], [10, 20, 27, 32], [12, 21, 29, 35], [12, 23, 34, 37], [12, 25, 34, 40], [13, 26, 35, 42], [14, 28, 38, 45], [15, 29, 40, 48],
    [16, 31, 43, 51], [17, 33, 45, 54], [18, 35, 48, 57], [19, 37, 51, 60], [19, 38, 53, 63], [20, 40, 56, 66], [21, 43, 59, 70], [22, 45, 62, 74], [24, 47, 65, 77], [25, 49, 68, 81]];
  var POZIOM = { L: 0, M: 1, Q: 2, H: 3 }, BITY_POZIOMU = [1, 0, 3, 2], ZNAKI = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

  // cialo GF(256) z wielomianem 0x11D
  var EXP = [], LOG = [], i, x = 1;
  for (i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x > 255) x ^= 0x11D; }
  function razy(a, b) { return a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0; }
  function wielomian(n) { var w = [1], k, j; for (k = 0; k < n; k++) { w.push(0); for (j = w.length - 1; j > 0; j--) w[j] ^= razy(w[j - 1], EXP[k]); } return w; }
  function reszta(dane, gen) { var n = gen.length - 1, r = [], k, j, f; for (k = 0; k < n; k++) r.push(0); for (k = 0; k < dane.length; k++) { f = dane[k] ^ r.shift(); r.push(0); for (j = 0; j < n; j++) r[j] ^= razy(gen[j + 1], f); } return r; }

  function utf8(s) {
    var b = [], k, c, d; s = String(s);
    for (k = 0; k < s.length; k++) {
      c = s.charCodeAt(k);
      if (c >= 0xD800 && c < 0xDC00 && k + 1 < s.length) { d = s.charCodeAt(k + 1); if (d >= 0xDC00 && d < 0xE000) { c = 0x10000 + ((c - 0xD800) << 10) + (d - 0xDC00); k++; } }
      if (c < 0x80) b.push(c); else if (c < 0x800) b.push(0xC0 | c >> 6, 0x80 | c & 63); else if (c < 0x10000) b.push(0xE0 | c >> 12, 0x80 | c >> 6 & 63, 0x80 | c & 63); else b.push(0xF0 | c >> 18, 0x80 | c >> 12 & 63, 0x80 | c >> 6 & 63, 0x80 | c & 63);
    } return b;
  }
  function srodki(v) { // polozenie wzorow wyrownujacych
    if (v === 1) return [];
    var ile = Math.floor(v / 7) + 2, ost = 4 * v + 10, krok = v === 32 ? 26 : Math.ceil((ost - 6) / (2 * ile - 2)) * 2, r = [6], k; for (k = ile - 2; k >= 0; k--) r.push(ost - k * krok); return r;
  }
  function pojemnosc(v) { var n = 4 * v + 17, a = srodki(v).length, m = n * n - 3 * 64 - 31 - 2 * (n - 16); if (a) m -= (a * a - 3) * 25 - (a - 2) * 10; if (v >= 7) m -= 36; return m >> 3; } // bajty danych i korekcji razem
  function miejsce(v, p) { return pojemnosc(v) - KOREKCJA[v - 1][p] * BLOKI[v - 1][p]; }
  function licznik(tryb, v) { var z = v < 10 ? 0 : v < 27 ? 1 : 2; return tryb === 1 ? [10, 12, 14][z] : tryb === 2 ? [9, 11, 13][z] : z ? 16 : 8; }

  function kawalek(s) { // najkrotszy zapis: cyfry, duze litery albo bajty
    var tryb = /^[0-9]+$/.test(s) ? 1 : /^[0-9A-Z $%*+\-.\/:]+$/.test(s) ? 2 : 4, bity = [], k, b;
    function dodaj(w, n) { while (n--) bity.push(w >> n & 1); }
    if (tryb === 1) for (k = 0; k < s.length; k += 3) { b = s.substr(k, 3); dodaj(parseInt(b, 10), b.length * 3 + 1); }
    else if (tryb === 2) for (k = 0; k < s.length; k += 2) { if (k + 1 < s.length) dodaj(ZNAKI.indexOf(s.charAt(k)) * 45 + ZNAKI.indexOf(s.charAt(k + 1)), 11); else dodaj(ZNAKI.indexOf(s.charAt(k)), 6); }
    else { b = utf8(s); for (k = 0; k < b.length; k++) dodaj(b[k], 8); return { tryb: 4, ile: b.length, bity: bity }; }
    return { tryb: tryb, ile: s.length, bity: bity };
  }
  function dlugosc(cz, v) { var n = 0, k, l; for (k = 0; k < cz.length; k++) { l = licznik(cz[k].tryb, v); if (cz[k].ile >= 1 << l) return Infinity; n += 4 + l + cz[k].bity.length; } return n; }

  function slowa(cz, v, p) { // dane z uzupelnieniem, podzial na bloki, korekcja i przeplot
    var bity = [], ile = miejsce(v, p), d = [], k, j, b; function dodaj(w, n) { while (n--) bity.push(w >> n & 1); }
    for (k = 0; k < cz.length; k++) { dodaj(cz[k].tryb, 4); dodaj(cz[k].ile, licznik(cz[k].tryb, v)); for (j = 0; j < cz[k].bity.length; j++) bity.push(cz[k].bity[j]); }
    for (k = 0; k < 4 && bity.length < ile * 8; k++) bity.push(0);
    while (bity.length % 8) bity.push(0);
    for (k = 0; k < bity.length; k += 8) { b = 0; for (j = 0; j < 8; j++) b = b << 1 | bity[k + j]; d.push(b); }
    for (k = 0; d.length < ile; k++) d.push(k % 2 ? 0x11 : 0xEC);
    var nb = BLOKI[v - 1][p], ne = KOREKCJA[v - 1][p], krotki = Math.floor(ile / nb), dluzsze = ile % nb, gen = wielomian(ne), bl = [], ko = [], poz = 0, w = [];
    for (k = 0; k < nb; k++) { j = krotki + (k >= nb - dluzsze ? 1 : 0); bl.push(d.slice(poz, poz + j)); ko.push(reszta(bl[k], gen)); poz += j; }
    for (j = 0; j <= krotki; j++) for (k = 0; k < nb; k++) if (j < bl[k].length) w.push(bl[k][j]);
    for (j = 0; j < ne; j++) for (k = 0; k < nb; k++) w.push(ko[k][j]);
    return w;
  }

  function bch(w, ile, gen) { var r = w << ile, n = 31; while (n >= ile) { if (r >> n & 1) r ^= gen << (n - ile); n--; } return w << ile | r; }
  var MASKI = [function (r, c) { return (r + c) % 2; }, function (r) { return r % 2; }, function (r, c) { return c % 3; }, function (r, c) { return (r + c) % 3; }, function (r, c) { return (Math.floor(r / 2) + Math.floor(c / 3)) % 2; },
    function (r, c) { return r * c % 2 + r * c % 3; }, function (r, c) { return (r * c % 2 + r * c % 3) % 2; }, function (r, c) { return ((r + c) % 2 + r * c % 3) % 2; }];

  function rysuj(w, v, p) {
    var n = 4 * v + 17, pole = [], stale = [], r, c, k, j, a;
    for (r = 0; r < n; r++) { pole.push([]); stale.push([]); for (c = 0; c < n; c++) { pole[r].push(0); stale[r].push(0); } }
    function st(R, C, z) { if (R >= 0 && C >= 0 && R < n && C < n) { pole[R][C] = z ? 1 : 0; stale[R][C] = 1; } }
    function naroznik(R, C) { for (var y = -4; y <= 4; y++) for (var q = -4; q <= 4; q++) { var o = Math.max(Math.abs(y), Math.abs(q)); st(R + y, C + q, o !== 2 && o !== 4); } }
    for (k = 0; k < n; k++) { st(6, k, k % 2 === 0); st(k, 6, k % 2 === 0); }
    naroznik(3, 3); naroznik(3, n - 4); naroznik(n - 4, 3);
    a = srodki(v); for (k = 0; k < a.length; k++) for (j = 0; j < a.length; j++) { if ((!k && !j) || (!k && j === a.length - 1) || (k === a.length - 1 && !j)) continue; for (r = -2; r <= 2; r++) for (c = -2; c <= 2; c++) st(a[k] + r, a[j] + c, Math.max(Math.abs(r), Math.abs(c)) !== 1); }
    function format(m) {
      var f = bch(BITY_POZIOMU[p] << 3 | m, 10, 0x537) ^ 0x5412, t; function b(q) { return f >> q & 1; }
      for (t = 0; t <= 5; t++) st(t, 8, b(t)); st(7, 8, b(6)); st(8, 8, b(7)); st(8, 7, b(8)); for (t = 9; t < 15; t++) st(8, 14 - t, b(t));
      for (t = 0; t < 8; t++) st(8, n - 1 - t, b(t)); for (t = 8; t < 15; t++) st(n - 15 + t, 8, b(t)); st(n - 8, 8, 1);
    }
    format(0);
    if (v >= 7) { var wb = bch(v, 12, 0x1F25); for (k = 0; k < 18; k++) { r = Math.floor(k / 3); c = n - 11 + k % 3; st(r, c, wb >> k & 1); st(c, r, wb >> k & 1); } }
    var bit = 0, gora = true, y; // dane wezykiem od prawego dolnego rogu
    for (c = n - 1; c > 0; c -= 2) { if (c === 6) c = 5; for (k = 0; k < n; k++) { y = gora ? n - 1 - k : k; for (j = 0; j < 2; j++) if (!stale[y][c - j]) { pole[y][c - j] = bit < w.length * 8 ? w[bit >> 3] >> (7 - bit % 8) & 1 : 0; bit++; } } gora = !gora; }
    function maska(m) { for (var R = 0; R < n; R++) for (var C = 0; C < n; C++) if (!stale[R][C] && MASKI[m](R, C) === 0) pole[R][C] ^= 1; }
    function kara() {
      var s = 0, ciemne = 0, R, C, e, seria, z, wz; function ocen(get) { for (R = 0; R < n; R++) { seria = 0; z = -1; wz = 0; for (C = 0; C < n; C++) { e = get(R, C); if (e === z) { seria++; if (seria === 5) s += 3; else if (seria > 5) s++; } else { z = e; seria = 1; } wz = (wz << 1 | e) & 0x7FF; if (C >= 10 && (wz === 0x5D0 || wz === 0x05D)) s += 40; } } }
      ocen(function (A, B) { return pole[A][B]; }); ocen(function (A, B) { return pole[B][A]; });
      for (R = 0; R < n; R++) for (C = 0; C < n; C++) { ciemne += pole[R][C]; if (R && C && pole[R][C] === pole[R - 1][C] && pole[R][C] === pole[R][C - 1] && pole[R][C] === pole[R - 1][C - 1]) s += 3; }
      return s + Math.floor(Math.abs(ciemne * 20 - n * n * 10) / (n * n)) * 10;
    }
    var naj = 0, ile = Infinity, q; for (k = 0; k < 8; k++) { maska(k); format(k); q = kara(); if (q < ile) { ile = q; naj = k; } maska(k); }
    maska(naj); format(naj); return pole;
  }

  function qrcode(wersja, poziom) {
    var cz = [], pole = null, p = POZIOM[poziom]; if (p === undefined) p = 1;
    var o = {
      addData: function (s) { cz.push(kawalek(String(s))); pole = null; },
      make: function () { var v = wersja || 1; while (v <= 40 && dlugosc(cz, v) > miejsce(v, p) * 8) { if (wersja) throw new Error('QR: za dluga tresc'); v++; } if (v > 40) throw new Error('QR: za dluga tresc'); pole = rysuj(slowa(cz, v, p), v, p); },
      getModuleCount: function () { return pole ? pole.length : 0; },
      isDark: function (r, c) { if (!pole || r < 0 || c < 0 || r >= pole.length || c >= pole.length) throw new Error(r + ',' + c); return pole[r][c] === 1; },
      createSvgTag: function (a, b) { // { cellSize, margin, scalable }: margin w tych samych jednostkach co cellSize
        var u = a && typeof a === 'object' ? a : { cellSize: a, margin: b }, z = u.cellSize || 2, m = u.margin === undefined ? z * 4 : u.margin, n = pole.length, w = n * z + 2 * m, d = '', r, c;
        for (r = 0; r < n; r++) for (c = 0; c < n; c++) if (pole[r][c]) d += 'M' + (c * z + m) + ',' + (r * z + m) + 'h' + z + 'v' + z + 'h-' + z + 'z';
        return '<svg version="1.1" xmlns="http://www.w3.org/2000/svg"' + (u.scalable ? '' : ' width="' + w + 'px" height="' + w + 'px"') + ' viewBox="0 0 ' + w + ' ' + w + '" preserveAspectRatio="xMinYMin meet"><rect width="100%" height="100%" fill="white"/><path d="' + d + '" stroke="transparent" fill="black"/></svg>';
      }
    }; return o;
  }
  qrcode.stringToBytesFuncs = { 'default': utf8, 'UTF-8': utf8 }; qrcode.stringToBytes = utf8; // tekst jest zawsze w UTF-8
  return qrcode;
})();
if (typeof module === 'object' && module.exports) module.exports = qrcode;
else if (typeof window !== 'undefined') window.qrcode = qrcode;
else if (typeof self !== 'undefined') self.qrcode = qrcode;
