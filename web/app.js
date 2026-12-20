/* Pobieranie by Paker — interfejs (komputer: Electron, Android: WebView, strona: tylko informacja) */
(function () {
  const D = window.PakerDl;
  const desktop = !!(window.paker && window.paker.dlList), android = !!(window.PakerAndroid && window.PakerAndroid.dlList);
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem('paker-downloads-' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('paker-downloads-' + k, JSON.stringify(v)); } catch (e) { /* brak miejsca */ } },
  };

  const I = window.PakerI18n;
  const LANG = I.pick(store.get('lang', ''), navigator.languages && navigator.languages.length ? navigator.languages : navigator.language);
  const T = I.translator(LANG);
  const NAME = I.APP_NAMES[LANG] || I.APP_NAMES.en;
  document.documentElement.lang = LANG;
  document.title = NAME;
  if (android && window.PakerAndroid.setLang) window.PakerAndroid.setLang(LANG);

  const LIMITS = [[0, 'Bez limitu'], [262144, '256 KB/s'], [1048576, '1 MB/s'], [5242880, '5 MB/s'], [20971520, '20 MB/s']];
  const ERRS = { badurl: 'Nieprawidłowy adres', redirect: 'Błędne lub zbyt liczne przekierowania', downgrade: 'Przekierowanie z https na http zablokowane', timeout: 'Przekroczono czas oczekiwania', disk: 'Błąd zapisu na dysku', short: 'Serwer przerwał transfer', badresp: 'Nieoczekiwana odpowiedź serwera', sha: 'Suma SHA-256 się nie zgadza – plik odrzucony', net: 'Błąd sieci' };
  const STATUS = { queued: 'W kolejce', probing: 'Sprawdzanie…', downloading: 'Pobieranie', paused: 'Wstrzymane', verifying: 'Sprawdzanie sumy…', done: 'Gotowe', error: 'Błąd' };
  const errText = (c) => { const m = /^http(\d{3})$/.exec(c || ''); return m ? T('Serwer zwrócił błąd {code}', { code: m[1] }) : T(ERRS[c] || 'Błąd sieci'); };

  let hidden = new Set(store.get('hidden', []));
  const hide = (ids) => { for (const x of ids) hidden.add(x); store.set('hidden', Array.from(hidden).slice(-500)); };
  let state = { items: [], dir: '', opts: { conns: 4, active: 3, limit: 0 } }, filter = 'all';
  const supported = desktop || android;

  $('#app').innerHTML = `
  <header>
    <img class="logo" src="icon.png" alt="">
    <div><h1>${esc(NAME)}</h1><small>${T(I.TAGLINE_KEY)}</small></div>
    <div class="sp"></div>
    <select id="lang" style="width:auto" aria-label="${T('Język')}">${Object.keys(I.NAMES).map((c) => `<option value="${c}"${c === LANG ? ' selected' : ''}>${I.NAMES[c]}</option>`).join('')}</select>
  </header>
  <div class="page one">
    ${supported ? '' : `<section class="card"><div class="pad"><div class="note warnbox">${T('Pobieranie jest dostępne w programie na komputer i na Androidzie – przeglądarka nie pozwala zapisywać plików z dowolnych adresów.')}</div></div></section>`}
    <section class="card"${supported ? '' : ' hidden'}><h2>${T('Dodaj pobieranie')}</h2><div class="pad">
      <div class="fld"><label for="uUrls">${T('Adresy (jeden w wierszu)')}</label>
        <textarea id="uUrls" rows="3" spellcheck="false" autocomplete="off" placeholder="${T('Wklej adresy http lub https…')}"></textarea></div>
      <div class="fld" id="shaRow"><label for="uSha">${T('Suma SHA-256 (opcjonalnie, dla jednego pliku)')}</label><input type="text" id="uSha" spellcheck="false" autocomplete="off"></div>
      <div class="row"><button class="btn pri" id="bAdd">${T('Dodaj')}</button><button class="btn" id="bPaste">${T('Wklej ze schowka')}</button></div>
    </div></section>
    <section class="card"${supported ? '' : ' hidden'}><h2>${T('Pobieranie')} <span class="sp"></span>
      <span class="chips" role="tablist"><button class="chip on" data-f="all">${T('Wszystkie')}</button><button class="chip" data-f="active">${T('W toku')}</button><button class="chip" data-f="done">${T('Gotowe')}</button></span>
      <button class="btn sm" id="bClear">${T('Wyczyść gotowe')}</button></h2>
      <div class="pad"><div id="dlist" aria-live="off"></div><div class="note" id="dEmpty">${T('Brak pobierań. Dodaj adres powyżej.')}</div>
      <div class="note" id="dSum" style="padding-top:6px"></div></div></section>
    <section class="card"${supported ? '' : ' hidden'}><h2>${T('Ustawienia')}</h2><div class="pad">
      <div id="setDesk" hidden>
        <div class="fld"><label>${T('Folder docelowy')}</label><div class="row"><code id="uDir" class="dir"></code><button class="btn sm" id="bDir">${T('Zmień…')}</button></div></div>
        <div class="two"><div class="fld"><label for="uConns">${T('Połączenia na plik')}</label><select id="uConns"><option>1</option><option>2</option><option>4</option><option>8</option></select></div>
          <div class="fld"><label for="uAct">${T('Jednocześnie pobieranych plików')}</label><select id="uAct"><option>1</option><option>2</option><option>3</option><option>5</option></select></div></div>
        <div class="fld"><label for="uLim">${T('Limit prędkości')}</label><select id="uLim">${LIMITS.map((l) => `<option value="${l[0]}">${l[0] ? l[1] : T(l[1])}</option>`).join('')}</select></div>
        <div class="note">${T('Wielu połączeń używamy tylko wtedy, gdy serwer pozwala na wznawianie (Range). Zamknięcie programu wstrzymuje pobieranie; po uruchomieniu wznowisz je jednym kliknięciem.')}</div>
      </div>
      <div id="setAnd" hidden><div class="row"><button class="btn" id="bOpenDir">${T('Otwórz folder Pobrane')}</button></div>
        <div class="note">${T('Na Androidzie pobieraniem zajmuje się menedżer systemowy: postęp widzisz też w powiadomieniach, ale wstrzymywanie nie jest dostępne.')}</div></div>
    </div></section>
  </div>
  <div class="foot">${T('Program łączy się tylko z adresami, które sam dodasz. Pamiętaj o prawach autorskich pobieranych treści.')} <a href="https://jkusa87-art.github.io/" target="_blank" rel="noopener">${T('Program z rodziny Paker')}</a></div>`;

  let toastTimer = 0;
  function toast(msg) {
    let t = $('.toast'); if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
  }
  $('#lang').onchange = (e) => { store.set('lang', e.target.value); location.reload(); };
  $('#setDesk').hidden = !desktop; $('#setAnd').hidden = !android;
  $('#shaRow').hidden = !desktop;

  /* ---------- mostek do platformy ---------- */
  const parse = (s) => { try { return JSON.parse(s); } catch (e) { return null; } };
  const api = {
    async list() { if (desktop) return window.paker.dlList(); if (android) return parse(window.PakerAndroid.dlList()); return null; },
    async add(urls, sha) { if (desktop) return window.paker.dlAdd(urls, sha); if (android) return parse(window.PakerAndroid.dlAdd(JSON.stringify(urls))); return []; },
    /* Android: usunięcie ukończonego pobrania w DownloadManagerze kasuje plik, więc „Usuń z listy” tylko ukrywa wpis */
    async act(id, a) {
      if (desktop) return window.paker.dlAct(id, a);
      if (android && a === 'remove') { hide([id]); return true; }
      if (android && a === 'cancel') return window.PakerAndroid.dlCancel(String(id));
      return false;
    },
  };

  /* ---------- lista ---------- */
  const rows = new Map();
  const visible = (i) => filter === 'all' || (filter === 'done' ? i.status === 'done' : i.status !== 'done');
  const live = (s) => s === 'downloading' || s === 'probing' || s === 'verifying';
  function actions(i) {
    const b = [];
    if (desktop) {
      if (live(i.status) || i.status === 'queued') b.push(['pause', 'Wstrzymaj']);
      if (i.status === 'paused' || i.status === 'error') b.push(['resume', 'Wznów']);
    }
    if (desktop && i.status === 'done') b.push(['show', 'Pokaż w folderze']);
    if (i.status !== 'done') b.push(['cancel', 'Anuluj']); else b.push(['remove', 'Usuń z listy']);
    return b;
  }
  function render() {
    const list = state.items.slice().sort((a, b) => b.added - a.added).filter(visible);
    const host = $('#dlist'), keep = new Set(list.map((i) => i.id));
    for (const [id, r] of rows) if (!keep.has(id)) { r.el.remove(); rows.delete(id); }
    let prev = null;
    for (const i of list) {
      let r = rows.get(i.id);
      if (!r) {
        const el = document.createElement('div'); el.className = 'dl';
        el.innerHTML = '<div class="top"><b class="nm"></b><span class="st"></span></div><div class="pbar"><i></i></div><div class="meta"></div><div class="row acts"></div>';
        r = { el, sig: '', nm: $('.nm', el), st: $('.st', el), bar: $(".pbar i", el), meta: $('.meta', el), acts: $('.acts', el) }; rows.set(i.id, r);
        r.acts.onclick = (e) => { const bt = e.target.closest('button'); if (bt) doAct(i.id, bt.dataset.a); };
      }
      r.nm.textContent = i.name; r.nm.title = i.url;
      r.st.textContent = i.status === 'error' ? errText(i.error) : T(STATUS[i.status] || 'Błąd');
      r.el.className = 'dl ' + i.status;
      const pct = D.percent(i.got, i.size);
      r.bar.style.width = (i.status === 'done' ? 100 : pct) + '%';
      r.el.querySelector(".pbar").classList.toggle('ind', live(i.status) && !(i.size > 0));
      const parts = [i.size > 0 ? D.fmtBytes(i.got) + ' / ' + D.fmtBytes(i.size) + (i.status === 'done' ? '' : ' (' + pct.toFixed(1) + '%)') : D.fmtBytes(i.got)];
      if (i.status === 'downloading') { parts.push(D.fmtSpeed(i.speed)); if (i.size > 0) parts.push(D.fmtEta(i.size - i.got, i.speed)); if (i.conns > 1) parts.push('×' + i.conns); }
      r.meta.textContent = parts.join(' · ');
      const sig = actions(i).map((a) => a[0]).join(',');
      if (sig !== r.sig) { r.sig = sig; r.acts.innerHTML = actions(i).map((a) => `<button class="btn sm" data-a="${a[0]}">${T(a[1])}</button>`).join(''); }
      if (prev ? prev.nextSibling !== r.el : host.firstChild !== r.el) host.insertBefore(r.el, prev ? prev.nextSibling : host.firstChild);
      prev = r.el;
    }
    $('#dEmpty').hidden = list.length > 0;
    const act = state.items.filter((i) => live(i.status)), sp = act.reduce((a, i) => a + (i.speed || 0), 0);
    $('#dSum').textContent = act.length ? T('Pobieranie') + ': ' + act.length + ' · ' + D.fmtSpeed(sp) : '';
    if (desktop) {
      $('#uDir').textContent = state.dir || '';
      const o = state.opts || {};
      for (const [id, v] of [['uConns', o.conns], ['uAct', o.active], ['uLim', o.limit]]) { const el = $('#' + id); if (document.activeElement !== el && String(el.value) !== String(v)) el.value = String(v); }
    }
  }
  async function refresh() {
    try { const s = await api.list(); if (s && Array.isArray(s.items)) { if (android) s.items = s.items.filter((i) => !hidden.has(i.id)); state = Object.assign(state, s); render(); } } catch (e) { /* następna próba za chwilę */ }
  }
  async function doAct(id, a) {
    try { await api.act(id, a); } catch (e) { /* element zniknął */ }
    refresh();
  }

  /* ---------- dodawanie ---------- */
  $('#bAdd').onclick = async () => {
    const p = D.parseList($('#uUrls').value);
    if (!p.urls.length) { toast(T('Nieprawidłowy adres')); return; }
    const sha = $('#uSha').value.trim();
    if (sha && D.parseSha256(sha) === null) { toast(T('Suma SHA-256 musi mieć 64 znaki szesnastkowe')); return; }
    let res = [];
    try { res = (await api.add(p.urls, sha)) || []; } catch (e) { res = []; }
    const ok = res.filter((r) => r && r.ok).length, dup = res.filter((r) => r && r.error === 'dup').length;
    const msgs = [];
    if (ok) msgs.push(T('Dodano: {n}', { n: ok }));
    if (dup) msgs.push(T('Ten adres już jest na liście'));
    const bad = p.bad.length + res.filter((r) => r && r.error === 'badurl').length;
    if (bad) msgs.push(T('Pominięto nieprawidłowe adresy: {n} (tylko http i https)', { n: bad }));
    if (res.some((r) => r && r.error === 'badsha')) msgs.push(T('Suma SHA-256 musi mieć 64 znaki szesnastkowe'));
    if (ok) { $('#uUrls').value = ''; $('#uSha').value = ''; }
    if (msgs.length) toast(msgs.join(' · '));
    refresh();
  };
  $('#bPaste').onclick = async () => {
    try { const t = await navigator.clipboard.readText(); if (t) { const e = $('#uUrls'); e.value = (e.value ? e.value.replace(/\s*$/, '\n') : '') + t.trim(); } }
    catch (e) { toast(T('Wklejanie ze schowka nie jest dostępne')); }
  };
  for (const c of document.querySelectorAll('.chip[data-f]')) c.onclick = () => { filter = c.dataset.f; for (const x of document.querySelectorAll('.chip[data-f]')) x.classList.toggle('on', x === c); render(); };
  $('#bClear').onclick = async () => {
    if (desktop) { await window.paker.dlClear(); }
    else if (android) hide(state.items.filter((i) => i.status === 'done').map((i) => i.id));
    refresh();
  };
  if (desktop) {
    $('#bDir').onclick = async () => { await window.paker.dlPickDir(); refresh(); };
    const opt = () => window.paker.dlOpts({ conns: +$('#uConns').value, active: +$('#uAct').value, limit: +$('#uLim').value }).then(refresh);
    for (const id of ['uConns', 'uAct', 'uLim']) $('#' + id).onchange = opt;
  }
  if (android) $('#bOpenDir').onclick = () => window.PakerAndroid.dlOpenDir();

  if (supported) { refresh(); setInterval(refresh, 1000); }
  window.pakerPause = (p) => { if (!p) refresh(); };
})();
