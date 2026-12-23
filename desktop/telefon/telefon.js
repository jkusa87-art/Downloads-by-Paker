/* Strona na telefon: podgląd listy i polecenia dla programu na komputerze. Klucz z kodu QR zostaje w telefonie. */
(function () {
  'use strict';
  const I = window.PakerI18n, D = window.PakerDl, $ = (s, r) => (r || document).querySelector(s);
  const get = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, put = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* tryb prywatny */ } };
  const lang = get('lang') || ''; // z ustawień pod zębatką
  const LANG = I.pick(lang, navigator.languages || [navigator.language]), T = I.translator(LANG), NAME = I.APP_NAMES[LANG];
  document.documentElement.lang = LANG; document.title = NAME;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- SHA-256 i HMAC: przeglądarka daje własne tylko stronom https ---------- */
  const K = [], H0 = []; for (let n = 2; K.length < 64; n++) { let p = true; for (let i = 2; i * i <= n; i++) if (n % i === 0) { p = false; break; } if (p) { const f = (x) => ((x - Math.floor(x)) * 4294967296) | 0; if (H0.length < 8) H0.push(f(Math.sqrt(n))); K.push(f(Math.cbrt(n))); } }
  function sha(b) {
    const len = b.length, full = new Uint8Array(((len + 72) >> 6) << 6), h = Int32Array.from(H0), w = new Int32Array(64); full.set(b); full[len] = 128; const dv = new DataView(full.buffer); dv.setUint32(full.length - 8, Math.floor(len / 536870912)); dv.setUint32(full.length - 4, len << 3);
    const rr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < full.length; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getInt32(o + i * 4);
      for (let i = 16; i < 64; i++) { const a = w[i - 15], c = w[i - 2]; w[i] = (w[i - 16] + (rr(a, 7) ^ rr(a, 18) ^ (a >>> 3)) + w[i - 7] + (rr(c, 17) ^ rr(c, 19) ^ (c >>> 10))) | 0; }
      let [a, b2, c, d, e, f, g, x] = h;
      for (let i = 0; i < 64; i++) { const t = (x + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0, u = ((rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & b2) ^ (a & c) ^ (b2 & c))) | 0; x = g; g = f; f = e; e = (d + t) | 0; d = c; c = b2; b2 = a; a = (t + u) | 0; }
      [a, b2, c, d, e, f, g, x].forEach((v, i) => { h[i] = (h[i] + v) | 0; });
    }
    const out = new Uint8Array(32), od = new DataView(out.buffer); h.forEach((v, i) => od.setInt32(i * 4, v)); return out;
  }
  const join = (a, b) => { const r = new Uint8Array(a.length + b.length); r.set(a); r.set(b, a.length); return r; };
  function hmac(key, msg) { const k = new Uint8Array(64); k.set(key); return sha(join(k.map((x) => x ^ 0x5c), sha(join(k.map((x) => x ^ 0x36), msg)))); }
  const hex = (a) => Array.from(a, (x) => x.toString(16).padStart(2, '0')).join(''), unhex = (s) => Uint8Array.from(s.match(/../g).map((x) => parseInt(x, 16)));

  const m = /^#([0-9a-f]{12})\.([0-9a-f]{32})$/.exec(location.hash); if (m) { put('paker-pilot', m[1] + '.' + m[2]); history.replaceState(null, '', location.pathname); }
  const cred = m ? m[1] + '.' + m[2] : get('paker-pilot') || '';
  let boot = '', num = 0, chain = Promise.resolve();
  async function send(q) {
    const [id, key] = cred.split('.'); if (!key) throw new Error('401'); const text = JSON.stringify(q), body = new TextEncoder().encode(text);
    for (let t = 0; t < 3; t++) {
      if (!boot) boot = (await (await fetch('hello', { cache: 'no-store' })).json()).boot;
      num = Math.max(num + 1, Date.now());
      const r = await fetch('api', { method: 'POST', cache: 'no-store', body, headers: { 'Content-Type': 'application/json', 'X-Id': id, 'X-Boot': boot, 'X-N': String(num), 'X-Sign': hex(hmac(unhex(key), join(new TextEncoder().encode(boot + '\n' + num + '\n'), body))) } });
      if (r.status === 409) { boot = ''; continue; } if (!r.ok) throw new Error(String(r.status)); return r.json();
    }
    throw new Error('409');
  }
  const call = (q) => { const p = chain.then(() => send(q)); chain = p.catch(() => {}); return p; }; // po kolei, bo numery muszą rosnąć

  $('#app').innerHTML = `<header><img class="logo" src="icon.png" alt=""><div><h1>${esc(NAME)}</h1><small>${T('Sterowanie z telefonu')}</small></div><div class="sp"></div></header>
  <div class="wrap" id="on" hidden><div class="addbar"><textarea id="u" rows="1" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="${T('Wklej adres pliku albo link magnet')}" aria-label="${T('Wklej adres pliku albo link magnet')}"></textarea><button class="btn pri" id="add">${T('Pobierz')}</button><button class="btn" id="tor">${T('Otwórz plik .torrent')}</button><input type="file" id="file" accept=".torrent,application/x-bittorrent" hidden></div>
    <div class="tools"><button class="btn sm" id="slow" aria-pressed="false">🐢 ${T('Tryb wolny')}</button><span class="note" id="sum"></span></div><div class="lbox"><div id="list"></div><div class="hint" id="empty"><b>${T('Lista jest pusta')}</b></div></div></div>
  <div class="off" id="off"><img src="icon.png" alt=""><b id="offT">${T('Łączenie z komputerem…')}</b><span class="note" id="offN"></span></div>`;
  let toastT = 0; function toast(s) { let t = $('.toast'); if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); } t.textContent = s; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3200); }
  function dialog(html) { if ($('#dlg')) $('#dlg').remove(); const el = document.createElement('div'); el.id = 'dlg'; el.innerHTML = `<div class="box" role="dialog" aria-modal="true">${html}</div>`; document.body.appendChild(el); el.addEventListener('click', (e) => { if (e.target === el || e.target.dataset.x === 'no') el.remove(); }); return el; }

  const STATUS = { queued: 'W kolejce', probing: 'Szukanie źródeł…', downloading: 'Pobieranie', verifying: 'Sprawdzanie sumy…', paused: 'Wstrzymane', done: 'Gotowe', error: 'Błąd', choose: 'Wybierz pliki' };
  const live = (s) => s === 'downloading' || s === 'probing' || s === 'verifying';
  let items = [], sig = '';
  const acts = (i) => { const b = []; if (i.status === 'choose') b.push(['choose', 'Wybierz pliki']); if (live(i.status) || i.status === 'queued') b.push(['pause', 'Wstrzymaj']); if (i.status === 'paused' || i.status === 'error') b.push(['resume', 'Wznów']); if (i.seeding) b.push(['unseed', 'Zakończ udostępnianie']); b.push(i.status === 'done' ? ['remove', 'Usuń z listy'] : ['cancel', 'Anuluj']); return b; };
  function render(s) {
    items = s.items.slice().sort((a, b) => b.added - a.added); $('#empty').hidden = items.length > 0; $('#slow').classList.toggle('on', s.slow); $('#slow').setAttribute('aria-pressed', String(!!s.slow));
    const on = items.filter((i) => live(i.status)); $('#sum').textContent = on.length ? on.length + ' · ' + D.fmtSpeed(on.reduce((a, i) => a + (i.speed || 0), 0)) : '';
    const shape = items.map((i) => i.id + acts(i).map((a) => a[0])).join('|'), box = $('#list');
    if (shape !== sig) { sig = shape; box.innerHTML = items.map((i) => `<div class="dl" data-id="${esc(i.id)}"><div class="top"><b class="nm"></b><span class="st"></span></div><div class="pbar"><i></i></div><div class="meta"></div><div class="row acts">${acts(i).map((a) => `<button class="btn sm" data-a="${a[0]}">${T(a[1])}</button>`).join('')}</div></div>`).join(''); }
    items.forEach((i, n) => {
      const el = box.children[n], pct = i.status === 'done' ? 100 : D.percent(i.got, i.size); el.className = 'dl ' + i.status; $('.nm', el).textContent = i.name;
      $('.st', el).textContent = i.wait === 'vpn' ? T('Czeka na połączenie VPN') : i.seeding ? T('Udostępnianie') : T(STATUS[i.status] || 'Błąd'); $('.pbar i', el).style.width = pct + '%'; $('.pbar', el).classList.toggle('ind', live(i.status) && !(i.size > 0));
      const p = [i.size > 0 ? D.fmtBytes(i.got) + ' / ' + D.fmtBytes(i.size) + (i.status === 'done' ? '' : ' (' + pct.toFixed(1) + '%)') : D.fmtBytes(i.got)]; if (i.status === 'downloading') { p.push(D.fmtSpeed(i.speed)); if (i.size > 0) p.push(D.fmtEta(i.size - i.got, i.speed)); } $('.meta', el).textContent = p.join(' · ');
    });
  }
  let timer = 0;
  async function refresh() {
    clearTimeout(timer);
    try { render(await call({ do: 'list' })); $('#on').hidden = false; $('#off').hidden = true; }
    catch (e) {
      $('#on').hidden = true; $('#off').hidden = false; const no = e.message === '401'; if (!no) boot = '';
      $('#offT').textContent = no ? T('Ten telefon nie jest połączony') : T('Komputer nie odpowiada'); $('#offN').textContent = no ? T('W programie na komputerze otwórz zakładkę „Telefon” i zeskanuj kod QR.') : T('Sprawdź, czy program jest włączony, a telefon jest w tej samej sieci Wi‑Fi.');
      if (no) return;
    }
    if (!document.hidden) timer = setTimeout(refresh, 2000);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  const doIt = async (q) => { let r = null; try { r = await call(q); } catch (e) { toast(T('Komputer nie odpowiada')); } refresh(); return r; };
  const added = (r) => { if (!r) return; const ok = r.filter((x) => x && x.ok).length; if (ok) { toast(T('Dodano: {n}', { n: ok })); $('#u').value = ''; } else toast(r.some((x) => x && x.error === 'dup') ? T('Ten adres już jest na liście') : T('Nieprawidłowy adres')); };
  $('#add').onclick = async () => { const p = D.parseList($('#u').value); if (!p.urls.length) return toast(T('Nieprawidłowy adres')); added(await doIt({ do: 'add', urls: p.urls })); };
  $('#tor').onclick = () => $('#file').click();
  $('#file').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; if (f.size > 4194304) return toast(T('Nieprawidłowy adres')); const a = new Uint8Array(await f.arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode.apply(null, a.subarray(i, i + 8192)); added(await doIt({ do: 'torrent', data: btoa(s) })); };
  $('#slow').onclick = () => doIt({ do: 'slow', on: !$('#slow').classList.contains('on') });
  $('#list').onclick = (e) => {
    const b = e.target.closest('button'), i = b && items.find((x) => x.id === b.closest('.dl').dataset.id); if (!i) return; const a = b.dataset.a;
    if (a === 'choose') return choose(i);
    if (a === 'cancel') { const d = dialog(`<h3>${esc(i.name)}</h3><p>${T('Anulować to pobieranie? Pobrana część zostanie usunięta.')}</p><div class="row end"><button class="btn" data-x="no">${T('Nie')}</button><button class="btn pri" id="yes">${T('Tak')}</button></div>`); $('#yes', d).onclick = () => { d.remove(); doIt({ do: 'act', id: i.id, a }); }; return; }
    doIt({ do: 'act', id: i.id, a });
  };
  async function choose(i) {
    const f = await doIt({ do: 'files', id: i.id }); if (!f || !f.length) return;
    const d = dialog(`<h3>${esc(i.name)}</h3><label class="chk all"><input type="checkbox" checked> ${T('Wszystkie pliki')}</label><div class="files">${f.map((x, n) => `<label class="chk"><input type="checkbox" data-n="${n}" checked><span>${esc(x.name.replace(/^[^\\/]+[\\/]/, ''))}</span><em>${D.fmtBytes(x.size)}</em></label>`).join('')}</div><div class="row end"><button class="btn" data-x="no">${T('Później')}</button><button class="btn pri" id="ok">${T('Pobierz')}</button></div>`);
    const box = Array.from(d.querySelectorAll('[data-n]')), all = $('.all input', d), sum = () => { all.checked = box.every((b) => b.checked); $('#ok', d).disabled = !box.some((b) => b.checked); };
    all.onchange = () => { for (const b of box) b.checked = all.checked; sum(); }; for (const b of box) b.onchange = sum;
    $('#ok', d).onclick = () => { const pick = box.filter((b) => b.checked).map((b) => +b.dataset.n); d.remove(); doIt({ do: 'choose', id: i.id, pick }); };
  }
  refresh();
})();
