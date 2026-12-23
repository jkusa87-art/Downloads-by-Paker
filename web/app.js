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
  const ERRS = { badurl: 'Nieprawidłowy adres', redirect: 'Błędne lub zbyt liczne przekierowania', downgrade: 'Przekierowanie z https na http zablokowane', timeout: 'Przekroczono czas oczekiwania', disk: 'Błąd zapisu na dysku', short: 'Serwer przerwał transfer', badresp: 'Nieoczekiwana odpowiedź serwera', sha: 'Suma SHA-256 się nie zgadza – plik odrzucony', net: 'Błąd sieci', badtorrent: 'Nieprawidłowy plik lub link torrent', torrentlib: 'Nie udało się uruchomić obsługi torrentów' };
  const STATUS = { queued: 'W kolejce', probing: 'Sprawdzanie…', downloading: 'Pobieranie', paused: 'Wstrzymane', verifying: 'Sprawdzanie sumy…', done: 'Gotowe', error: 'Błąd', choose: 'Wybierz pliki' };
  const errText = (c) => { const m = /^http(\d{3})$/.exec(c || ''); return m ? T('Serwer zwrócił błąd {code}', { code: m[1] }) : T(ERRS[c] || 'Błąd sieci'); };

  let hidden = new Set(store.get('hidden', []));
  const hide = (ids) => { for (const x of ids) hidden.add(x); store.set('hidden', Array.from(hidden).slice(-500)); };
  let state = { items: [], dir: '', opts: { conns: 4, active: 3, limit: 0 } }, filter = 'all';
  const supported = desktop || android;
  /* torrenty: komputer i Android od wersji 9 */
  const torrents = desktop || (android && !!(JSON.parse(window.PakerAndroid.dlList()) || {}).torrents);

  /* serwisy z logowaniem; adres można też wpisać samemu */
  const SERVICES = [['MEGA', 'https://mega.io/login', '#d9272e'], ['Chomikuj', 'https://chomikuj.pl/', '#2f7d32'], ['Dropbox', 'https://www.dropbox.com/login', '#0061ff'], ['OneDrive', 'https://onedrive.live.com/login/', '#0a5cb8'], ['MediaFire', 'https://www.mediafire.com/login/', '#1c6fd1'], ['pCloud', 'https://my.pcloud.com/', '#0e8c9b'], ['WeTransfer', 'https://wetransfer.com/', '#4a4fd9'], ['Internet Archive', 'https://archive.org/', '#555b66']];
  const IC = { back: '<path d="M15 5l-7 7 7 7"/>', reload: '<path d="M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>', out: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>' };
  const svg = (k) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[k]}</svg>`;

  $('#app').innerHTML = `
  <header>
    <img class="logo" src="icon.png" alt="">
    <div><h1>${esc(NAME)}</h1><small>${T(I.TAGLINE_KEY)}</small></div>
    <div class="sp"></div>
    <select id="lang" style="width:auto" aria-label="${T('Język')}">${Object.keys(I.NAMES).map((c) => `<option value="${c}"${c === LANG ? ' selected' : ''}>${I.NAMES[c]}</option>`).join('')}</select>
  </header>
  ${desktop ? `<nav class="tabsbar" role="tablist"><button class="mtab on" role="tab" data-tab="list">${T('Pobieranie')}</button><button class="mtab" role="tab" data-tab="svc">${T('Serwisy')}</button></nav>` : ''}
  <div class="wrap" id="pgList">
    ${supported ? '' : `<div class="note warnbox">${T('Pobieranie jest dostępne w programie na komputer i na Androidzie – przeglądarka nie pozwala zapisywać plików z dowolnych adresów.')}</div>`}
    <div class="addbar"${supported ? '' : ' hidden'}>
      <textarea id="uUrls" rows="1" spellcheck="false" autocomplete="off" aria-label="${T('Adresy (jeden w wierszu)')}" placeholder="${torrents ? T('Wklej adres pliku albo link magnet') : T('Wklej adresy http lub https…')}"></textarea>
      <button class="btn pri" id="bAdd">${T('Pobierz')}</button><button class="btn" id="bPaste">${T('Wklej ze schowka')}</button>
      ${torrents ? `<button class="btn" id="bTor">${T('Otwórz plik .torrent')}</button>` : ''}
    </div>
    ${desktop ? `<details class="more"><summary>${T('Suma SHA-256 (opcjonalnie, dla jednego pliku)')}</summary><input type="text" id="uSha" spellcheck="false" autocomplete="off" aria-label="SHA-256"></details>` : ''}
    <div class="lhead"${supported ? '' : ' hidden'}>
      <span class="chips" role="tablist"><button class="chip on" data-f="all">${T('Wszystkie')}</button><button class="chip" data-f="active">${T('W toku')}</button><button class="chip" data-f="done">${T('Gotowe')}</button></span>
      <span class="note" id="dSum"></span><span class="sp"></span>
      <button class="btn sm" id="bOpenDir">${T(android ? 'Otwórz folder Pobrane' : 'Otwórz folder')}</button><button class="btn sm" id="bClear">${T('Wyczyść gotowe')}</button></div>
    <div class="lbox"${supported ? '' : ' hidden'}><div id="dlist" aria-live="off"></div>
      <div class="hint" id="dEmpty"><img src="icon.png" alt="" width="84" height="84"><b>${T('Lista jest pusta')}</b><span>${desktop ? T('Wklej adres u góry albo przeciągnij tu plik .torrent.') : torrents ? T('Wklej adres u góry albo otwórz plik .torrent.') : T('Brak pobierań. Dodaj adres powyżej.')}</span></div></div>
  </div>
  ${desktop ? `<div class="wrap" id="pgSvc" hidden>
    <div id="svcHome"><p class="lead">${T('Wybierz serwis i zaloguj się na jego stronie. Plik, który tam pobierzesz, trafi na listę w tym programie. Wysyłasz pliki tak samo jak w przeglądarce.')}</p>
      <div class="tiles">${SERVICES.map((x) => `<button class="tile" data-u="${x[1]}"><i style="background:${x[2]}">${x[0][0]}</i><b>${x[0]}</b></button>`).join('')}</div>
      <form class="addbar" id="svcForm"><input type="text" id="svcUrl" spellcheck="false" autocomplete="off" placeholder="${T('Inny serwis: wpisz adres strony')}" aria-label="${T('Inny serwis: wpisz adres strony')}"><button class="btn">${T('Otwórz')}</button></form>
      <p class="note">${T('Hasło wpisujesz tylko na stronie serwisu. Program go nie widzi i nie zapisuje; zapamiętane zostaje samo zalogowanie. Obowiązują limity i regulamin serwisu.')}</p></div>
    <div id="svcView" hidden><div class="svcbar"><button class="btn ico" data-n="back" title="${T('Wstecz')}" aria-label="${T('Wstecz')}">${svg('back')}</button><button class="btn ico" data-n="reload" title="${T('Odśwież')}" aria-label="${T('Odśwież')}">${svg('reload')}</button>
      <span class="addr" id="svcAddr"></span><button class="btn ico" data-n="browser" title="${T('Otwórz w przeglądarce')}" aria-label="${T('Otwórz w przeglądarce')}">${svg('out')}</button><button class="btn" data-n="close">${T('Lista serwisów')}</button></div><div id="svcArea"><span class="note">${T('Wczytywanie strony…')}</span></div></div>
  </div>` : ''}
  ${supported ? '' : `<div class="foot">${T('Program łączy się tylko z adresami, które sam dodasz. Pamiętaj o prawach autorskich pobieranych treści.')}</div>`}`;

  let toastTimer = 0;
  function toast(msg) {
    let t = $('.toast'); if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
  }
  $('#lang').onchange = (e) => { store.set('lang', e.target.value); location.reload(); };

  /* ---------- mostek do platformy ---------- */
  const parse = (s) => { try { return JSON.parse(s); } catch (e) { return null; } };
  const api = {
    async list() { if (desktop) return window.paker.dlList(); if (android) return parse(window.PakerAndroid.dlList()); return null; },
    async add(urls, sha) { if (desktop) return window.paker.dlAdd(urls, sha); if (android) return parse(window.PakerAndroid.dlAdd(JSON.stringify(urls))); return []; },
    /* Android: usunięcie ukończonego pobrania w DownloadManagerze kasuje plik, więc „Usuń z listy” tylko ukrywa wpis */
    async act(id, a) {
      if (desktop) return window.paker.dlAct(id, a);
      if (android && /^t\d/.test(id)) return window.PakerAndroid.dlAct(String(id), a);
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
    if (desktop || i.kind === 'torrent') {
      if (live(i.status) || i.status === 'queued') b.push(['pause', 'Wstrzymaj']);
      if (i.status === 'paused' || i.status === 'error') b.push(['resume', 'Wznów']);
    }
    if (i.status === 'choose') b.push(['choose', 'Wybierz pliki']);
    if (i.seeding) b.push(['unseed', 'Zakończ udostępnianie']);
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
      r.st.textContent = i.status === 'error' ? errText(i.error) : i.wait ? T(navigator.onLine !== false && (state.opts || {}).wifiOnly ? 'Czeka na Wi‑Fi' : 'Czeka na internet') : i.seeding ? T('Udostępnianie') : i.kind === 'torrent' && i.status === 'probing' ? T('Szukanie źródeł…') : T(STATUS[i.status] || 'Błąd');
      r.el.className = 'dl ' + i.status;
      const pct = D.percent(i.got, i.size);
      r.bar.style.width = (i.status === 'done' ? 100 : pct) + '%';
      r.el.querySelector(".pbar").classList.toggle('ind', live(i.status) && !(i.size > 0));
      const parts = [i.size > 0 ? D.fmtBytes(i.got) + ' / ' + D.fmtBytes(i.size) + (i.status === 'done' ? '' : ' (' + pct.toFixed(1) + '%)') : D.fmtBytes(i.got)];
      if (i.status === 'downloading') { parts.push(D.fmtSpeed(i.speed)); if (i.size > 0) parts.push(D.fmtEta(i.size - i.got, i.speed)); if (i.conns > 1) parts.push('×' + i.conns); }
      if (i.kind === 'torrent' && (live(i.status) || i.seeding)) { parts.push(T('Źródła: {n}', { n: i.peers || 0 })); if (i.up > 0) parts.push('↑ ' + D.fmtSpeed(i.up)); }
      r.meta.textContent = parts.join(' · ');
      const sig = actions(i).map((a) => a[0]).join(',');
      if (sig !== r.sig) { r.sig = sig; r.acts.innerHTML = actions(i).map((a) => `<button class="btn sm" data-a="${a[0]}">${T(a[1])}</button>`).join(''); }
      if (prev ? prev.nextSibling !== r.el : host.firstChild !== r.el) host.insertBefore(r.el, prev ? prev.nextSibling : host.firstChild);
      prev = r.el;
    }
    $('#dEmpty').hidden = list.length > 0;
    const act = state.items.filter((i) => live(i.status)), sp = act.reduce((a, i) => a + (i.speed || 0), 0);
    $('#dSum').textContent = act.length ? T('Pobieranie') + ': ' + act.length + ' · ' + D.fmtSpeed(sp) : '';
    for (const i of state.items) if (i.status === 'choose' && !seenChoose.has(i.id) && !$('#dlg')) { seenChoose.add(i.id); chooseFiles(i); break; }
  }
  async function refresh() {
    try { const s = await api.list(); if (s && Array.isArray(s.items)) { if (android) s.items = s.items.filter((i) => !hidden.has(i.id)); state = Object.assign(state, s); render(); } } catch (e) { /* następna próba za chwilę */ }
  }
  async function doAct(id, a) {
    if (a === 'choose') { const i = state.items.find((x) => x.id === id); if (i) chooseFiles(i); return; }
    try { await api.act(id, a); } catch (e) { /* element zniknął */ }
    refresh();
  }

  /* ---------- torrenty: wybór plików i jednorazowa informacja ---------- */
  const seenChoose = new Set();
  function dialog(html, onClose) {
    const el = document.createElement('div'); el.id = 'dlg'; el.innerHTML = `<div class="box" role="dialog" aria-modal="true">${html}</div>`; document.body.appendChild(el); place();
    const key = (e) => { if (e.key === 'Escape') close(); }; document.addEventListener('keydown', key);
    function close() { document.removeEventListener('keydown', key); el.remove(); place(); if (onClose) onClose(); }
    el.addEventListener('mousedown', (e) => { if (e.target === el) close(); }); return { el, close };
  }
  function chooseFiles(i) {
    const first = !store.get('torrent-info', false);
    const d = dialog(`<h3>${esc(i.name)}</h3><label class="chk all"><input type="checkbox" checked> ${T('Wszystkie pliki')}</label>
      <div class="files">${i.files.map((f, n) => `<label class="chk"><input type="checkbox" data-n="${n}" checked><span>${esc(f.name.replace(/^[^\\/]+[\\/]/, ''))}</span><em>${D.fmtBytes(f.size)}</em></label>`).join('')}</div>
      ${first ? `<p class="warnbox note">${T('Torrent podczas pobierania wysyła też pobrane części innym, a oni widzą Twój adres IP. Pobieraj tylko to, co wolno Ci pobierać i udostępniać.')}</p>` : ''}
      <div class="row end"><span class="note" id="chSum"></span><button class="btn" data-x="no">${T('Później')}</button><button class="btn pri" data-x="ok">${T('Pobierz')}</button></div>`);
    const box = Array.from(d.el.querySelectorAll('[data-n]')), all = $('.all input', d.el);
    const sum = () => { const on = box.filter((b) => b.checked); all.checked = on.length === box.length; all.indeterminate = on.length > 0 && !all.checked; $('#chSum', d.el).textContent = on.length + ' / ' + box.length + ' · ' + D.fmtBytes(on.reduce((a, b) => a + i.files[+b.dataset.n].size, 0)); $('[data-x=ok]', d.el).disabled = !on.length; };
    all.onchange = () => { for (const b of box) b.checked = all.checked; sum(); }; for (const b of box) b.onchange = sum; sum();
    $('[data-x=no]', d.el).onclick = d.close;
    $('[data-x=ok]', d.el).onclick = async () => { store.set('torrent-info', true); const pick = box.filter((b) => b.checked).map((b) => +b.dataset.n); if (desktop) await window.paker.dlChoose(i.id, pick); else window.PakerAndroid.dlChoose(i.id, JSON.stringify(pick)); d.close(); refresh(); };
    $('[data-x=ok]', d.el).focus();
  }

  /* ---------- dodawanie ---------- */
  $('#bAdd').onclick = async () => {
    const p = D.parseList($('#uUrls').value);
    if (!p.urls.length) { toast(T('Nieprawidłowy adres')); return; }
    const sha = $('#uSha') ? $('#uSha').value.trim() : '';
    if (sha && D.parseSha256(sha) === null) { toast(T('Suma SHA-256 musi mieć 64 znaki szesnastkowe')); return; }
    let res = [];
    try { res = (await api.add(p.urls, sha)) || []; } catch (e) { res = []; }
    added(res, p.bad.length);
  };
  function added(res, skipped) {
    const ok = res.filter((r) => r && r.ok).length, dup = res.filter((r) => r && r.error === 'dup').length;
    const msgs = [];
    if (ok) msgs.push(T('Dodano: {n}', { n: ok }));
    if (dup) msgs.push(T('Ten adres już jest na liście'));
    const bad = (skipped || 0) + res.filter((r) => r && r.error === 'badurl').length;
    if (bad) msgs.push(T('Pominięto nieprawidłowe adresy: {n} (tylko http i https)', { n: bad }));
    if (res.some((r) => r && r.error === 'badtorrent')) msgs.push(T(ERRS.badtorrent));
    for (const c of ['torrentlib', 'disk']) if (res.some((r) => r && r.error === c)) msgs.push(T(ERRS[c]));
    if (res.some((r) => r && r.error === 'badsha')) msgs.push(T('Suma SHA-256 musi mieć 64 znaki szesnastkowe'));
    if (ok) { $('#uUrls').value = ''; if ($('#uSha')) $('#uSha').value = ''; grow(); }
    if (msgs.length) toast(msgs.join(' · '));
    refresh();
  }
  /* pole rośnie przy wielu adresach; Enter dodaje, Shift+Enter to nowy wiersz */
  const grow = () => { const e = $('#uUrls'); e.style.height = 'auto'; e.style.height = Math.min(e.scrollHeight + 2, 150) + 'px'; };
  $('#uUrls').addEventListener('input', grow);
  $('#uUrls').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#bAdd').click(); } });
  $('#bPaste').onclick = async () => {
    try { const t = android && window.PakerAndroid.pasteText ? window.PakerAndroid.pasteText() : await navigator.clipboard.readText(); if (t) { const e = $('#uUrls'); e.value = (e.value ? e.value.replace(/\s*$/, '\n') : '') + t.trim(); grow(); } }
    catch (e) { toast(T('Wklejanie ze schowka nie jest dostępne')); }
  };
  for (const c of document.querySelectorAll('.chip[data-f]')) c.onclick = () => { filter = c.dataset.f; for (const x of document.querySelectorAll('.chip[data-f]')) x.classList.toggle('on', x === c); render(); };
  $('#bClear').onclick = async () => {
    if (desktop) { await window.paker.dlClear(); }
    else if (android) { const done = state.items.filter((i) => i.status === 'done' && !i.seeding); for (const i of done) if (i.kind === 'torrent') window.PakerAndroid.dlAct(i.id, 'remove'); hide(done.filter((i) => i.kind !== 'torrent').map((i) => i.id)); }
    refresh();
  };
  $('#bOpenDir').onclick = () => { if (android) window.PakerAndroid.dlOpenDir(); else window.paker.dlAct("dir", "show"); };
  let place = () => {};
  if (desktop) {
    $('#bTor').onclick = async () => added((await window.paker.dlTorrents()) || []);
    /* przeciągnięcie pliku .torrent albo linku na okno */
    document.addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('drag'); });
    document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('drag'); });
    document.addEventListener('drop', async (e) => {
      e.preventDefault(); document.body.classList.remove('drag'); const res = [];
      for (const f of Array.from(e.dataTransfer.files).slice(0, 20)) res.push(/\.torrent$/i.test(f.name) && f.size <= 33554432 ? await window.paker.dlTorrentData(new Uint8Array(await f.arrayBuffer())) : { ok: false, error: 'badtorrent' });
      const text = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
      if (!res.length && text) { const p = D.parseList(text); if (p.urls.length) res.push(...((await api.add(p.urls, '')) || [])); }
      if (res.length) added(res);
    });

    /* zakładki i okno serwisu; strona serwisu leży nad programem, więc chowamy ją pod ustawieniami i oknami */
    const showTab = (n) => { for (const b of document.querySelectorAll('.mtab')) { b.classList.toggle('on', b.dataset.tab === n); b.setAttribute('aria-selected', String(b.dataset.tab === n)); } $('#pgList').hidden = n !== 'list'; $('#pgSvc').hidden = n !== 'svc'; place(); };
    for (const b of document.querySelectorAll('.mtab')) b.onclick = () => showTab(b.dataset.tab);
    let opened = false;
    place = () => {
      const a = $('#svcArea'), show = opened && !$('#pgSvc').hidden && !$('#paker-set') && !$('#dlg'), r = show ? a.getBoundingClientRect() : null;
      window.paker.svcPlace(r ? { x: r.left, y: r.top, width: r.width, height: r.height } : null);
    };
    const go = async (u) => {
      if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u; if (!D.parseUrl(u) || !/\./.test(new URL(u).hostname)) { toast(T('Nieprawidłowy adres')); return; }
      if (!await window.paker.svcOpen(u)) return; opened = true; $('#svcHome').hidden = true; $('#svcView').hidden = false; $('#svcAddr').textContent = new URL(u).hostname; place();
    };
    for (const b of document.querySelectorAll('.tile')) b.onclick = () => go(b.dataset.u);
    $('#svcForm').onsubmit = (e) => { e.preventDefault(); const v = $('#svcUrl').value.trim(); if (v) go(v); };
    $('.svcbar').onclick = (e) => { const b = e.target.closest('[data-n]'); if (!b) return; if (b.dataset.n === 'close') { opened = false; $('#svcHome').hidden = false; $('#svcView').hidden = true; } window.paker.svcNav(b.dataset.n); };
    window.paker.onSvc((st) => {
      if (st.download) { toast(T('Pobieranie') + ': ' + st.download); showTab('list'); refresh(); return; }
      if (st.failed) { toast(T('Nie udało się otworzyć strony')); return; }
      try { $('#svcAddr').textContent = new URL(st.url).hostname + (st.title ? ' – ' + st.title : ''); } catch (e) { /* strona się wczytuje */ }
      $('[data-n=back]').disabled = !st.back;
    });
    window.addEventListener('resize', place); new ResizeObserver(place).observe($('#svcArea')); new MutationObserver(place).observe(document.body, { childList: true });
    if (/^#serwisy/.test(location.hash)) showTab('svc');

    /* ustawienia programu pod wspólną ikoną zębatki */
    window.PakerProgramSettings = { mount(host) {
      const o = state.opts || {}, sel = (id, list, v) => `<select id="${id}">${list.map((l) => `<option value="${l[0]}"${String(l[0]) === String(v) ? ' selected' : ''}>${l[0] || !l[1].startsWith('Bez') ? l[1] : T(l[1])}</option>`).join('')}</select>`;
      host.innerHTML = `<div class="set"><div class="fld"><label>${T('Folder docelowy')}</label><div class="row"><code id="uDir" class="dir">${esc(state.dir || '')}</code><button class="btn sm" id="bDir">${T('Zmień…')}</button></div></div>
        <div class="two"><div class="fld"><label for="uConns">${T('Połączenia na plik')}</label>${sel('uConns', [1, 2, 4, 8].map((n) => [n, String(n)]), o.conns)}</div>
        <div class="fld"><label for="uAct">${T('Jednocześnie pobieranych plików')}</label>${sel('uAct', [1, 2, 3, 5].map((n) => [n, String(n)]), o.active)}</div>
        <div class="fld"><label for="uLim">${T('Limit prędkości')}</label>${sel('uLim', LIMITS, o.limit)}</div>
        <div class="fld"><label for="uUp">${T('Torrenty: limit wysyłania')}</label>${sel('uUp', [[65536, '64 KB/s']].concat(LIMITS), o.upLimit)}</div></div>
        <label class="chk"><input type="checkbox" id="uSeed"${o.seed ? ' checked' : ''}> ${T('Po pobraniu torrenta dalej go udostępniaj')}</label>
        <label class="chk"><input type="checkbox" id="uMag"${o.magnet ? ' checked' : ''}> ${T('Otwieraj linki magnet w tym programie')}</label>
        <div class="row"><button class="btn sm" id="bOut">${T('Wyloguj ze wszystkich serwisów')}</button></div>
        <div class="note">${T('Program łączy się tylko z adresami, które sam dodasz. Pamiętaj o prawach autorskich pobieranych treści.')}</div></div>`;
      const q = (id) => $('#' + id, host);
      q('bDir').onclick = async () => { await window.paker.dlPickDir(); await refresh(); q('uDir').textContent = state.dir; };
      const opt = () => window.paker.dlOpts({ conns: +q('uConns').value, active: +q('uAct').value, limit: +q('uLim').value, upLimit: +q('uUp').value, seed: q('uSeed').checked }).then(refresh);
      for (const id of ['uConns', 'uAct', 'uLim', 'uUp', 'uSeed']) q(id).onchange = opt;
      q('uMag').onchange = (e) => window.paker.dlMagnet(e.target.checked).then(refresh);
      q('bOut').onclick = async () => { await window.paker.svcLogout(); opened = false; $('#svcHome').hidden = false; $('#svcView').hidden = true; toast(T('Wylogowano')); };
    } };
  }

  if (android && torrents) {
    $('#bTor').onclick = () => window.PakerAndroid.pickTorrent();
    window.pakerTorrent = (res) => added(res || []); // plik .torrent albo link magnet z innego programu
    window.PakerProgramSettings = { mount(host) {
      const o = state.opts || {}, sel = (id, list, v) => `<select id="${id}">${list.map((l) => `<option value="${l[0]}"${String(l[0]) === String(v) ? ' selected' : ''}>${l[0] ? l[1] : T(l[1])}</option>`).join('')}</select>`;
      host.innerHTML = `<div class="set"><label class="chk"><input type="checkbox" id="uWifi"${o.wifiOnly ? ' checked' : ''}> ${T('Torrenty tylko przez Wi‑Fi')}</label>
        <div class="two"><div class="fld"><label for="uLim">${T('Torrenty: limit pobierania')}</label>${sel('uLim', LIMITS, o.limit)}</div>
        <div class="fld"><label for="uUp">${T('Torrenty: limit wysyłania')}</label>${sel('uUp', [[65536, '64 KB/s']].concat(LIMITS), o.upLimit)}</div></div>
        <label class="chk"><input type="checkbox" id="uSeed"${o.seed ? ' checked' : ''}> ${T('Po pobraniu torrenta dalej go udostępniaj')}</label>
        <div class="note">${T('Program łączy się tylko z adresami, które sam dodasz. Pamiętaj o prawach autorskich pobieranych treści.')}</div></div>`;
      const q = (id) => $('#' + id, host);
      for (const id of ['uWifi', 'uLim', 'uUp', 'uSeed']) q(id).onchange = () => { window.PakerAndroid.dlOpts(JSON.stringify({ wifiOnly: q('uWifi').checked, limit: +q('uLim').value, upLimit: +q('uUp').value, seed: q('uSeed').checked })); refresh(); };
    } };
  }
  /* „wstecz” na telefonie zamyka najpierw okno wyboru plików */
  if (android) window.pakerBack = () => { const d = $('#dlg'); if (!d) return false; document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return true; };

  if (supported) { refresh(); setInterval(refresh, 1000); }
  window.pakerPause = (p) => { if (!p) refresh(); };
})();
