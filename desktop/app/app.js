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

  const ERRS = { badurl: 'Nieprawidłowy adres', redirect: 'Błędne lub zbyt liczne przekierowania', downgrade: 'Przekierowanie z https na http zablokowane', timeout: 'Przekroczono czas oczekiwania', disk: 'Błąd zapisu na dysku', short: 'Serwer przerwał transfer', badresp: 'Nieoczekiwana odpowiedź serwera', sha: 'Suma SHA-256 się nie zgadza – plik odrzucony', net: 'Błąd sieci', badtorrent: 'Nieprawidłowy plik lub link torrent', torrentlib: 'Nie udało się uruchomić obsługi torrentów', space: 'Za mało miejsca na dysku' };
  const STATUS = { queued: 'W kolejce', probing: 'Sprawdzanie…', downloading: 'Pobieranie', paused: 'Wstrzymane', verifying: 'Sprawdzanie sumy…', done: 'Gotowe', error: 'Błąd', choose: 'Wybierz pliki' };
  const errText = (c) => { const m = /^http(\d{3})$/.exec(c || ''); return m ? T('Serwer zwrócił błąd {code}', { code: m[1] }) : T(ERRS[c] || 'Błąd sieci'); };

  const KINDS = { '': 'Wszystkie rodzaje', video: 'Filmy', audio: 'Muzyka', image: 'Zdjęcia', doc: 'Dokumenty', app: 'Programy', zip: 'Archiwa', other: 'Inne' };
  let kind = '';
  let hidden = new Set(store.get('hidden', []));
  const hide = (ids) => { for (const x of ids) hidden.add(x); store.set('hidden', Array.from(hidden).slice(-500)); };
  let state = { items: [], dir: '', opts: { conns: 4, active: 3, limit: 0 } }, filter = 'all';
  const supported = desktop || android;
  /* torrenty: komputer i Android od wersji 9 */
  const torrents = desktop || (android && !!(JSON.parse(window.PakerAndroid.dlList()) || {}).torrents);

  /* serwisy z logowaniem; adres można też wpisać samemu */
  const SERVICES = [['mega', 'MEGA', 'https://mega.io/login', '#d9272e'], ['chomikuj', 'Chomikuj', 'https://chomikuj.pl/', '#2f7d32'], ['dropbox', 'Dropbox', 'https://www.dropbox.com/login', '#0061ff'], ['onedrive', 'OneDrive', 'https://onedrive.live.com/login/', '#0a5cb8'], ['mediafire', 'MediaFire', 'https://www.mediafire.com/login/', '#1c6fd1'], ['pcloud', 'pCloud', 'https://my.pcloud.com/', '#0e8c9b'], ['wetransfer', 'WeTransfer', 'https://wetransfer.com/', '#4a4fd9'], ['archive', 'Internet Archive', 'https://archive.org/', '#555b66']];
  const IC = { prev: '<path d="M20 12H5M11 6l-6 6 6 6"/>', back: '<path d="M15 5l-7 7 7 7"/>', reload: '<path d="M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>', out: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>' };
  const svg = (k) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[k]}</svg>`;

  $('#app').innerHTML = `
  <header>
    <img class="logo" src="icon.png" alt="">
    <div><h1>${esc(NAME)}</h1><small>${T(I.TAGLINE_KEY)}</small></div>
    <div class="sp"></div>
    <select id="lang" style="width:auto" aria-label="${T('Język')}">${Object.keys(I.NAMES).map((c) => `<option value="${c}"${c === LANG ? ' selected' : ''}>${I.NAMES[c]}</option>`).join('')}</select>
  </header>
  ${desktop ? `<nav class="tabsbar" role="tablist"><button class="mtab on" role="tab" data-tab="list">${T('Pobieranie')}</button><button class="mtab" role="tab" data-tab="svc">${T('Serwisy')}</button><button class="mtab" role="tab" data-tab="rss">${T('Kanały RSS')}</button><button class="mtab" role="tab" data-tab="tel">${T('Telefon')}</button><button class="mtab" role="tab" data-tab="stat">${T('Statystyki')}</button><button class="mtab" id="howTo" type="button">${T('Jak to działa')}</button></nav>` : ''}
  <div class="wrap" id="pgList">
    ${supported ? '' : `<div class="note warnbox">${T('Pobieranie jest dostępne w programie na komputer i na Androidzie – przeglądarka nie pozwala zapisywać plików z dowolnych adresów.')}</div>`}${desktop ? '' : `<div class="row"><button class="btn sm" id="howTo" type="button">${T('Jak to działa')}</button></div>`}
    <div class="addbar"${supported ? '' : ' hidden'}>
      <textarea id="uUrls" rows="1" spellcheck="false" autocomplete="off" aria-label="${T('Adresy (jeden w wierszu)')}" placeholder="${torrents ? T('Wklej adres pliku albo link magnet') : T('Wklej adresy http lub https…')}"></textarea>
      <button class="btn pri" id="bAdd">${T('Pobierz')}</button><button class="btn" id="bPaste">${T('Wklej ze schowka')}</button>
      ${torrents ? `<button class="btn" id="bTor">${T('Otwórz plik .torrent')}</button>` : ''}
      ${desktop ? `<button class="btn" id="bMake">${T('Utwórz torrent')}</button>` : ''}
    </div>
    ${desktop ? `<details class="more"><summary>${T('Suma SHA-256 (opcjonalnie, dla jednego pliku)')}</summary><input type="text" id="uSha" spellcheck="false" autocomplete="off" aria-label="SHA-256"></details>` : ''}
    <div class="lhead"${supported ? '' : ' hidden'}>
      <span class="chips" role="tablist"><button class="chip on" data-f="all">${T('Wszystkie')}</button><button class="chip" data-f="active">${T('W toku')}</button><button class="chip" data-f="done">${T('Gotowe')}</button></span><select id="fKind" aria-label="${T('Rodzaj')}" title="${T('Rodzaj')}">${Object.entries(KINDS).map(([k, t]) => `<option value="${k}">${T(t)}</option>`).join('')}</select>
      <span class="note" id="dSum"></span><span class="sp"></span>${torrents ? `<button class="btn sm" id="bSlow" aria-pressed="false" title="${T('Wolniejsze pobieranie i wysyłanie, żeby internet działał płynnie')}">🐢 ${T('Tryb wolny')}</button>` : ''}${desktop ? `<label class="aft" id="aftBox" hidden>${T('Po zakończeniu:')} <select id="aft"><option value="">${T('nic nie rób')}</option><option value="quit">${T('zamknij program')}</option><option value="sleep">${T('uśpij komputer')}</option><option value="off">${T('wyłącz komputer')}</option></select></label>` : ''}
      <button class="btn sm" id="bOpenDir">${T(android ? 'Otwórz folder Pobrane' : 'Otwórz folder')}</button><button class="btn sm" id="bClear">${T('Wyczyść gotowe')}</button></div>
    <div class="lbox"${supported ? '' : ' hidden'}><div id="dlist" aria-live="off"></div>
      <div class="hint" id="dEmpty"><img src="icon.png" alt="" width="84" height="84"><b>${T('Lista jest pusta')}</b><span>${desktop ? T('Wklej adres u góry albo przeciągnij tu plik .torrent.') : torrents ? T('Wklej adres u góry albo otwórz plik .torrent.') : T('Brak pobierań. Dodaj adres powyżej.')}</span>${desktop ? `<button class="btn" id="bQb" hidden>${T('Przenieś torrenty z qBittorrenta')}</button>` : ''}</div></div>
  </div>
  ${desktop ? `<div class="wrap" id="pgSvc" hidden>
    <div id="svcHome"><p class="lead">${T('Wybierz serwis i zaloguj się na jego stronie. Plik, który tam pobierzesz, trafi na listę w tym programie. Wysyłasz pliki tak samo jak w przeglądarce.')}</p>
      <div class="tiles">${SERVICES.map((x) => `<button class="tile" data-u="${x[2]}" data-s="${x[0]}"><i style="background:${x[3]}">${x[1][0]}</i><b>${x[1]}</b></button>`).join('')}</div>
      <form class="addbar" id="svcForm"><input type="text" id="svcUrl" spellcheck="false" autocomplete="off" placeholder="${T('Inny serwis: wpisz adres strony')}" aria-label="${T('Inny serwis: wpisz adres strony')}"><button class="btn">${T('Otwórz')}</button></form>
      <p class="note">${T('Hasło wpisujesz tylko na stronie serwisu. Program go nie widzi i nie zapisuje; zapamiętane zostaje samo zalogowanie. Obowiązują limity i regulamin serwisu.')}</p></div>
    <div id="svcView" hidden><div class="svcbar"><button class="btn all" data-n="close">${svg('back')} ${T('Wszystkie serwisy')}</button><button class="btn ico" data-n="back" title="${T('Wstecz')}" aria-label="${T('Wstecz')}">${svg('prev')}</button><button class="btn ico" data-n="reload" title="${T('Odśwież')}" aria-label="${T('Odśwież')}">${svg('reload')}</button>
      <span class="addr" id="svcAddr"></span><button class="btn ico" data-n="browser" title="${T('Otwórz w przeglądarce')}" aria-label="${T('Otwórz w przeglądarce')}">${svg('out')}</button></div><div id="svcArea"><span class="note">${T('Wczytywanie strony…')}</span></div></div>
  </div>` : ''}
  ${desktop ? `<div class="wrap" id="pgRss" hidden>
    <p class="lead">${T('Dodaj adres kanału RSS albo podcastu. Nowości zobaczysz na liście, a program może pobierać je sam.')}</p>
    <form class="addbar" id="rssForm"><input type="text" id="rssUrl" spellcheck="false" autocomplete="off" placeholder="${T('Adres kanału RSS')}" aria-label="${T('Adres kanału RSS')}"><button class="btn pri">${T('Dodaj kanał')}</button><button type="button" class="btn" id="rssNow">${T('Sprawdź teraz')}</button></form>
    <div class="lbox" id="rssList"></div></div>
  <div class="wrap" id="pgTel" hidden>
    <p class="lead">${T('Telefon w tej samej sieci Wi‑Fi może pokazywać listę, dodawać adresy oraz wstrzymywać i wznawiać pobieranie. Nie trzeba niczego instalować.')}</p>
    <label class="chk big"><input type="checkbox" id="telOn"> <span>${T('Pozwól sterować z telefonu')}</span></label>
    <div id="telBox" hidden><div class="telqr"><div id="telQr"><button class="btn pri" id="telNew">${T('Połącz telefon')}</button></div>
      <div><p id="telTip">${T('Naciśnij „Połącz telefon” i zeskanuj kod aparatem w telefonie.')}</p><label class="fld" id="telNetBox" hidden><span class="lbl">${T('Sieć')}</span><select id="telNet"></select></label>
        <p class="note">${T('Gdy Windows zapyta o dostęp do sieci, zezwól tylko w sieciach prywatnych.')}</p><p class="note">${T('Włączaj tylko w swojej sieci domowej. Polecenia przyjmujemy wyłącznie od połączonych telefonów, ale nazwy na liście nie są szyfrowane.')}</p></div></div>
      <h3>${T('Połączone telefony')}</h3><div id="telList"></div></div></div>
  <div class="wrap" id="pgStat" hidden><div class="stt" id="stT"></div>
    <div class="stc"><div class="lhead"><span class="chips" id="stR"><button class="chip" data-n="7">${T('7 dni')}</button><button class="chip on" data-n="30">${T('30 dni')}</button><button class="chip" data-n="12">${T('12 miesięcy')}</button></span><span class="stl"><i class="d"></i>${T('Pobrano')} <i class="u"></i>${T('Wysłano')}</span><span class="sp"></span><button class="btn sm" id="stX">${T('Wyzeruj')}</button></div>
      <div id="stG"></div></div>
    <p class="note" id="stN"></p></div>` : ''}
  ${supported ? '' : `<div class="foot">${T('Program łączy się tylko z adresami, które sam dodasz. Pamiętaj o prawach autorskich pobieranych treści.')}</div>`}`;

  const setOpts = async (o) => { if (desktop) await window.paker.dlOpts(o); else window.PakerAndroid.dlOpts(JSON.stringify(o)); await refresh(); };
  let toastTimer = 0;
  function toast(msg) {
    let t = $('.toast'); if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
  }
  $('#lang').onchange = (e) => { store.set('lang', e.target.value); location.reload(); };

  /* ====================== instrukcja „Jak to działa” (wspólna: pakersoft.com/pomoc) ====================== */
  $('#howTo').onclick = () => {
    const title = T('Jak to działa');
    if (!navigator.onLine) { toast(T('Do obejrzenia instrukcji potrzebny jest internet.')); return; }
    const on = $('.mtab.on'), g = { svc: 2, tel: 3, rss: 4 }[on && on.dataset.tab] || 0;
    const d = document.createElement('div'); d.className = 'guide'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', title);
    d.innerHTML = `<div class="gbox"><div class="ghead"><h2>${title}</h2><button class="btn sm" aria-label="${T('Zamknij')}">✕</button></div><iframe title="${title}" src="https://pakersoft.com/pomoc/?app=downloads&amp;embed=1&amp;g=${g}&amp;lang=${LANG}&amp;theme=${document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'}"></iframe></div>`;
    const key = (e) => { if (e.key === 'Escape') close(); }, close = () => { d.remove(); document.removeEventListener('keydown', key); $('#howTo').focus(); };
    document.addEventListener('keydown', key); d.onclick = (e) => { if (e.target === d || e.target.closest('.ghead .btn')) close(); };
    document.body.appendChild(d); $('.ghead .btn', d).focus();
  };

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
  const kindOf = (i) => i.kindName || (i.files && i.files.length ? D.kindOf(i.files.slice().sort((a, b) => b.size - a.size)[0].name) : D.kindOf(i.name));
  const visible = (i) => (!kind || kindOf(i) === kind) && (filter === 'all' || (filter === 'done' ? i.status === 'done' : i.status !== 'done'));
  /* dlaczego stoi: podpowiedź po minucie bez postępu */
  const still = new Map();
  function why(i) {
    if (i.kind !== 'torrent' || i.wait || !(i.status === 'downloading' || i.status === 'probing') || i.speed > 1024) { still.delete(i.id); return ''; }
    if (!still.has(i.id)) still.set(i.id, Date.now()); if (Date.now() - still.get(i.id) < 60000) return '';
    if (navigator.onLine === false) return T('Brak internetu.');
    if (!i.peers) return T('Nikt teraz tego nie udostępnia. Zostaw na liście: pobieranie ruszy samo, gdy ktoś się pojawi.');
    return T('Źródła są, ale nic nie wysyłają. Zwykle pomaga poczekać; sprawdź też limit prędkości i zaporę.');
  }
  const live = (s) => s === 'downloading' || s === 'probing' || s === 'verifying';
  function actions(i) {
    const b = [];
    if (desktop || i.kind === 'torrent') {
      if (live(i.status) || i.status === 'queued') b.push(['pause', 'Wstrzymaj']);
      if (i.status === 'paused' || i.status === 'error') b.push(['resume', 'Wznów']);
    }
    if (desktop && i.play && i.play.length) b.push(['play', i.status === 'done' ? '▶ Odtwórz' : '▶ Oglądaj już teraz']);
    if (i.status === 'choose') b.push(['choose', 'Wybierz pliki']);
    if (i.seeding) b.push(['unseed', 'Zakończ udostępnianie']); else if (desktop && i.kind === 'torrent' && i.status === 'done' && !i.wait) b.push(['seed', 'Udostępniaj']);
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
        el.innerHTML = '<div class="top"><b class="nm"></b><span class="st"></span></div><div class="pbar"><i></i></div><div class="meta"></div><div class="why" hidden></div><div class="row acts"></div>';
        r = { el, sig: '', nm: $('.nm', el), st: $('.st', el), bar: $(".pbar i", el), meta: $('.meta', el), why: $('.why', el), acts: $('.acts', el) }; rows.set(i.id, r);
        r.acts.onclick = (e) => { const bt = e.target.closest('button'); if (bt) doAct(i.id, bt.dataset.a); };
      }
      r.nm.textContent = i.name; r.nm.title = i.url;
      r.st.textContent = i.status === 'error' ? errText(i.error) : i.wait === 'vpn' ? T('Czeka na połączenie VPN') : i.wait ? T(navigator.onLine !== false && (state.opts || {}).wifiOnly ? 'Czeka na Wi‑Fi' : 'Czeka na internet') : i.seeding ? T('Udostępnianie') : i.kind === 'torrent' && i.status === 'probing' ? T('Szukanie źródeł…') : T(STATUS[i.status] || 'Błąd');
      r.el.className = 'dl ' + i.status;
      const pct = D.percent(i.got, i.size);
      r.bar.style.width = (i.status === 'done' ? 100 : pct) + '%';
      r.el.querySelector(".pbar").classList.toggle('ind', live(i.status) && !(i.size > 0));
      const parts = [i.size > 0 ? D.fmtBytes(i.got) + ' / ' + D.fmtBytes(i.size) + (i.status === 'done' ? '' : ' (' + pct.toFixed(1) + '%)') : D.fmtBytes(i.got)];
      if (i.status === 'downloading') { parts.push(D.fmtSpeed(i.speed)); if (i.size > 0) parts.push(D.fmtEta(i.size - i.got, i.speed)); if (i.conns > 1) parts.push('×' + i.conns); }
      if (i.kind === 'torrent' && i.sent > 0 && i.size > 0) parts.push(T('Wysłano: {n}', { n: D.fmtBytes(i.sent) }) + ' (' + (i.sent / i.size).toFixed(2) + ')');
      if (i.kind === 'torrent' && (live(i.status) || i.seeding)) { parts.push(T('Źródła: {n}', { n: i.peers || 0 })); if (i.up > 0) parts.push('↑ ' + D.fmtSpeed(i.up)); }
      if (i.scan === 'ok') parts.push('✔ ' + T('sprawdzone antywirusem'));
      r.meta.textContent = parts.join(' · ');
      const w = i.scan === 'bad' ? T('Windows Defender znalazł w tym pliku zagrożenie. Nie otwieraj go i usuń z dysku.') : why(i); r.why.hidden = !w; r.why.textContent = w; r.why.classList.toggle('bad', i.scan === 'bad');
      const sig = actions(i).map((a) => a[0]).join(',');
      if (sig !== r.sig) { r.sig = sig; r.acts.innerHTML = actions(i).map((a) => `<button class="btn sm" data-a="${a[0]}">${T(a[1])}</button>`).join(''); }
      if (prev ? prev.nextSibling !== r.el : host.firstChild !== r.el) host.insertBefore(r.el, prev ? prev.nextSibling : host.firstChild);
      prev = r.el;
    }
    $('#dEmpty').hidden = list.length > 0;
    if (desktop) { const o = state.opts || {}; $('#aftBox').hidden = !state.items.some((i) => i.status !== 'done' && i.status !== 'error') && !o.after; for (const x of $('#aft').options) if (x.value === 'sleep' || x.value === 'off') x.hidden = !o.canPower; if (document.activeElement !== $('#aft')) $('#aft').value = o.after || ''; }
    const act = state.items.filter((i) => live(i.status)), sp = act.reduce((a, i) => a + (i.speed || 0), 0);
    if ($('#bSlow')) { const o = state.opts || {}; $('#bSlow').classList.toggle('on', !!o.slow); $('#bSlow').setAttribute('aria-pressed', String(!!o.slow)); }
    $('#dSum').textContent = act.length ? T('Pobieranie') + ': ' + act.length + ' · ' + D.fmtSpeed(sp) : '';
    for (const i of state.items) if (i.status === 'choose' && !seenChoose.has(i.id) && !$('#dlg')) { seenChoose.add(i.id); chooseFiles(i); break; }
  }
  async function refresh() {
    try { const s = await api.list(); if (s && Array.isArray(s.items)) { if (android) s.items = s.items.filter((i) => !hidden.has(i.id)); state = Object.assign(state, s); render(); } } catch (e) { /* następna próba za chwilę */ }
  }
  async function doAct(id, a) {
    if (a === 'play') { const i = state.items.find((x) => x.id === id); if (i) player(i); return; }
    if (a === 'choose') { const i = state.items.find((x) => x.id === id); if (i) chooseFiles(i); return; }
    try { if (await api.act(id, a) === false && a === 'seed') toast(T('Nie znaleziono plików na dysku')); } catch (e) { /* element zniknął */ }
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
  /* odtwarzacz: film albo nagranie jeszcze w trakcie pobierania */
  function player(i) {
    const many = i.play.length > 1;
    const d = dialog(`<h3>${esc(i.name)}</h3>${many ? `<select id="plSel" aria-label="${T('Wybierz pliki')}">${i.play.map((p) => `<option value="${p.n}">${esc(p.name)}</option>`).join('')}</select>` : ''}
      <video id="plV" controls autoplay playsinline></video><p class="note" id="plMsg">${i.status === 'done' ? '' : T('Początek może chwilę się wczytywać. Przewijanie do przodu też działa, tylko trzeba poczekać.')}</p>
      <div class="row end"><button class="btn" data-x="ext">${T('Otwórz w odtwarzaczu na komputerze')}</button><button class="btn pri" data-x="no">${T('Zamknij')}</button></div>`, () => { v.pause(); v.removeAttribute('src'); v.load(); });
    d.el.firstChild.classList.add('wide'); const v = $('#plV', d.el), cur = () => (many ? +$('#plSel', d.el).value : i.play[0].n);
    const load = async () => { const u = await window.paker.media(i.id, cur()); if (u) { v.src = u; v.play().catch(() => {}); } else $('#plMsg', d.el).textContent = T('Tego pliku nie da się teraz odtworzyć.'); };
    v.onerror = () => { if (v.getAttribute('src')) $('#plMsg', d.el).textContent = T('Tego formatu program nie odtworzy. Otwórz go w odtwarzaczu na komputerze, na przykład VLC.'); };
    if (many) $('#plSel', d.el).onchange = load; $('[data-x=no]', d.el).onclick = d.close;
    $('[data-x=ext]', d.el).onclick = async () => { v.pause(); if (!await window.paker.mediaOpen(i.id, cur())) toast(T('Nie znaleziono odtwarzacza dla tego pliku')); };
    load();
  }
  function chooseFiles(i) {
    const first = !store.get('torrent-info', false);
    const d = dialog(`<h3>${esc(i.name)}</h3><label class="chk all"><input type="checkbox" checked> ${T('Wszystkie pliki')}</label>
      <div class="files">${i.files.map((f, n) => `<label class="chk"><input type="checkbox" data-n="${n}" checked><span>${esc(f.name.replace(/^[^\\/]+[\\/]/, ''))}</span><em>${D.fmtBytes(f.size)}</em></label>`).join('')}</div>
      ${desktop ? `<div class="row dirrow"><span class="note">${T('Folder docelowy')}</span><code class="dir" id="chDir">${esc(state.dir || '')}</code><button class="btn sm" id="chDirB">${T('Zmień…')}</button></div>` : ''}
      ${first ? `<p class="warnbox note">${T('Torrent podczas pobierania wysyła też pobrane części innym, a oni widzą Twój adres IP. Pobieraj tylko to, co wolno Ci pobierać i udostępniać.')}</p>` : ''}
      <div class="row end"><span class="note" id="chSum"></span><button class="btn" data-x="no">${T('Później')}</button><button class="btn pri" data-x="ok">${T('Pobierz')}</button></div>`);
    const box = Array.from(d.el.querySelectorAll('[data-n]')), all = $('.all input', d.el);
    const sum = () => { const on = box.filter((b) => b.checked); all.checked = on.length === box.length; all.indeterminate = on.length > 0 && !all.checked; $('#chSum', d.el).textContent = on.length + ' / ' + box.length + ' · ' + D.fmtBytes(on.reduce((a, b) => a + i.files[+b.dataset.n].size, 0)); $('[data-x=ok]', d.el).disabled = !on.length; };
    all.onchange = () => { for (const b of box) b.checked = all.checked; sum(); }; for (const b of box) b.onchange = sum; sum();
    let dir = ''; if (desktop) $('#chDirB', d.el).onclick = async () => { const p = await window.paker.pickDir(); if (p) { dir = p; $('#chDir', d.el).textContent = p; } };
    $('[data-x=no]', d.el).onclick = d.close;
    $('[data-x=ok]', d.el).onclick = async () => { store.set('torrent-info', true); const pick = box.filter((b) => b.checked).map((b) => +b.dataset.n); if (desktop) await window.paker.dlChoose(i.id, pick, dir); else window.PakerAndroid.dlChoose(i.id, JSON.stringify(pick)); d.close(); refresh(); };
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
  /* aktualizacja otwartego programu (desktop/main.js): oddaje albo przywraca wpisane adresy; null = otwarte okienko, w którym coś jest wypełniane */
  window.pakerSzkic = (d) => {
    if (d) { $('#uUrls').value = d.urls || ''; if ($('#uSha')) $('#uSha').value = d.sha || ''; grow(); return d; }
    const o = document.getElementById('dlg'); if (o && o.querySelector('input:not([type=checkbox]), textarea:not([readonly])')) return null;
    return { urls: $('#uUrls').value, sha: $('#uSha') ? $('#uSha').value : '' };
  };
  $('#uUrls').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#bAdd').click(); } });
  $('#bPaste').onclick = async () => {
    try { const t = android && window.PakerAndroid.pasteText ? window.PakerAndroid.pasteText() : await navigator.clipboard.readText(); if (t) { const e = $('#uUrls'); e.value = (e.value ? e.value.replace(/\s*$/, '\n') : '') + t.trim(); grow(); } }
    catch (e) { toast(T('Wklejanie ze schowka nie jest dostępne')); }
  };
  for (const c of document.querySelectorAll('.chip[data-f]')) c.onclick = () => { filter = c.dataset.f; for (const x of document.querySelectorAll('.chip[data-f]')) x.classList.toggle('on', x === c); render(); };
  $('#fKind').onchange = (e) => { kind = e.target.value; render(); };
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
    const showTab = (n) => { if (n === 'svc') icons(); for (const b of document.querySelectorAll('.mtab[data-tab]')) { b.classList.toggle('on', b.dataset.tab === n); b.setAttribute('aria-selected', String(b.dataset.tab === n)); } $('#pgList').hidden = n !== 'list'; $('#pgSvc').hidden = n !== 'svc'; $('#pgRss').hidden = n !== 'rss'; $('#pgTel').hidden = n !== 'tel'; $('#pgStat').hidden = n !== 'stat'; if (n === 'stat') statistics(); if (n === 'tel') tel(); else if (pairing) { pairing = false; window.paker.phone('cancel'); drawQr(null); } if (n === 'rss') feeds(); place(); };
    let opened = false, canBack = false;
    const home = () => { opened = false; $('#svcHome').hidden = false; $('#svcView').hidden = true; window.paker.svcNav('close'); };
    /* drugie kliknięcie w „Serwisy” też wraca do listy */
    for (const b of document.querySelectorAll('.mtab[data-tab]')) b.onclick = () => { if (b.dataset.tab === 'svc' && opened && !$('#pgSvc').hidden) home(); showTab(b.dataset.tab); };
    const icons = async () => { let l = {}; try { l = await window.paker.svcIcons(); } catch (e) { /* zostają litery */ } for (const [id, u] of Object.entries(l)) { const i = $(`.tile[data-s="${id}"] i`); if (i && i.dataset.v !== u) { i.dataset.v = u; i.className = 'real'; const m = new Image(); m.src = u; m.alt = ''; i.replaceChildren(m); } } };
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
    $('.svcbar').onclick = (e) => { const b = e.target.closest('[data-n]'); if (!b) return; if (b.dataset.n === 'close' || (b.dataset.n === 'back' && !canBack)) home(); else window.paker.svcNav(b.dataset.n); };
    window.paker.onSvc((st) => {
      if (st.icons) { icons(); return; }
      if (st.phone) { if (pairing) { pairing = false; drawQr(null); toast(T('Telefon połączony')); } tel(); return; }
      if (st.after) { finale(st.after); return; }
      if (st.threat) { toast(T('Uwaga: Windows Defender znalazł zagrożenie w pliku {n}', { n: st.threat })); refresh(); return; }
      if (st.download) { toast(T('Pobieranie') + ': ' + st.download); showTab('list'); refresh(); return; }
      if (st.failed) { toast(T('Nie udało się otworzyć strony')); return; }
      try { $('#svcAddr').textContent = new URL(st.url).hostname + (st.title ? ' – ' + st.title : ''); } catch (e) { /* strona się wczytuje */ }
      canBack = !!st.back;
    });
    window.addEventListener('resize', place); new ResizeObserver(place).observe($('#svcArea')); new MutationObserver(place).observe(document.body, { childList: true });
    if (/^#serwisy/.test(location.hash)) showTab('svc');
    window.paker.progOpts({ lang: LANG }); // nazwy folderów w języku programu

    $('#aft').onchange = async (e) => { await window.paker.progOpts({ after: e.target.value }); refresh(); };
    /* minuta na zmianę zdania, zanim komputer się wyłączy */
    const finale = (what) => {
      let left = 60, t = 0; const name = { quit: 'Wszystko pobrane. Program zaraz się zamknie.', sleep: 'Wszystko pobrane. Komputer zaraz się uśpi.', off: 'Wszystko pobrane. Komputer zaraz się wyłączy.' }[what]; if (!name) return; if ($('#dlg')) $('#dlg').remove();
      const d = dialog(`<h3>${T(name)}</h3><p class="note" id="fnT"></p><div class="row end"><button class="btn pri" data-x="no">${T('Anuluj')}</button></div>`, () => clearInterval(t));
      const show = () => { $('#fnT', d.el).textContent = T('Zostało sekund: {n}', { n: left }); }; show(); $('[data-x=no]', d.el).onclick = d.close; $('[data-x=no]', d.el).focus();
      t = setInterval(() => { if (--left > 0) return show(); d.close(); window.paker.afterGo(what); }, 1000);
    };

    /* ---------- telefon ---------- */
    document.head.appendChild(Object.assign(document.createElement('script'), { src: 'qrcode.js' }));
    let pairing = false;
    function drawQr(p) {
      const box = $('#telQr'); if (!p) { box.innerHTML = `<button class="btn pri" id="telNew">${T('Połącz telefon')}</button>`; $('#telNew').onclick = pair; $('#telTip').textContent = T('Naciśnij „Połącz telefon” i zeskanuj kod aparatem w telefonie.'); return; }
      const q = window.qrcode(0, 'M'); q.addData(p.url); q.make(); const n = q.getModuleCount(); let d = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
      box.innerHTML = `<svg viewBox="0 0 ${n + 8} ${n + 8}" role="img" aria-label="QR"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000" shape-rendering="crispEdges"/></svg>`; $('#telTip').textContent = T('Zeskanuj kod aparatem w telefonie i otwórz stronę. Kod działa 5 minut i tylko dla jednego telefonu.');
    }
    async function pair() { const p = await window.paker.phone('pair', $('#telNet').value); if (!p) { toast(T('Komputer nie jest w sieci domowej')); return; } pairing = true; drawQr(p); }
    async function tel(s) {
      s = s || await window.paker.phone('state'); if (!s) return; $('#telOn').checked = s.on; $('#telBox').hidden = !s.on; if (s.error) toast(T('Nie udało się włączyć sterowania z telefonu'));
      if (pairing && !s.waiting) { pairing = false; drawQr(null); }
      const net = $('#telNet'), was = net.value; net.innerHTML = s.addrs.map((a) => `<option value="${a.address}">${esc(a.name)} (${a.address})</option>`).join(''); if (s.addrs.some((a) => a.address === was)) net.value = was; $('#telNetBox').hidden = s.addrs.length < 2;
      $('#telList').innerHTML = s.devices.length ? s.devices.map((d) => `<div class="fi"><span>${esc(d.name)}</span><em>${esc(new Intl.DateTimeFormat(LANG, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(d.seen)))}</em><button class="btn sm" data-del="${d.id}">${T('Odłącz')}</button></div>`).join('') : `<p class="note">${T('Żaden telefon nie jest połączony.')}</p>`;
    }
    $('#telNew').onclick = pair; $('#telNet').onchange = () => { if (pairing) pair(); };
    $('#telOn').onchange = async (e) => { pairing = false; drawQr(null); tel(await window.paker.phone('set', e.target.checked)); };
    $('#telList').onclick = async (e) => { const b = e.target.closest('[data-del]'); if (b) tel(await window.paker.phone('remove', b.dataset.del)); };
    setInterval(() => { if (!$('#pgTel').hidden) tel(); }, 15000);

    /* ---------- statystyki ---------- */
    let range = 30, statSig = '';
    const isoDay = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    async function statistics() {
      const v = await window.paker.stats(); if (!v) return; const sig = JSON.stringify(v) + range; if (sig === statSig) return; statSig = sig;
      const B = D.fmtBytes, when = (t, o) => new Intl.DateTimeFormat(LANG, o || { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(t));
      const card = (t, x) => `<div class="stb"><span>${T(t)}</span><b><i class="d"></i>${esc(B(x.down))}</b><em><i class="u"></i>${esc(B(x.up))}</em></div>`;
      $('#stT').innerHTML = card('Dziś', v.today) + card('Ostatnie 7 dni', v.week) + card('Ostatnie 30 dni', v.month) + card('Łącznie', v.all);
      const now = new Date(v.day + 'T12:00:00'), bars = [];
      if (range === 12) for (let i = 11; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1, 12), k = isoDay(d).slice(0, 7), x = [0, 0]; for (const [n, y] of Object.entries(v.days)) if (n.startsWith(k)) { x[0] += y[0]; x[1] += y[1]; } bars.push([when(d, { month: 'short' }), when(d, { month: 'long', year: 'numeric' }), x]); }
      else for (let i = range - 1; i >= 0; i--) { const d = new Date(now); d.setDate(d.getDate() - i); bars.push([range === 7 || (range - 1 - i) % 5 === 4 || i === range - 1 ? when(d, range === 7 ? { weekday: 'short' } : { day: 'numeric', month: 'short' }) : '', when(d), v.days[isoDay(d)] || [0, 0]]); }
      const max = Math.max(...bars.map((b) => Math.max(b[2][0], b[2][1])));
      const px = (n) => (n > 0 ? Math.max(1.5, n / max * 100) : 0);
      $('#stG').innerHTML = max ? `<div class="stm">${esc(B(max))}</div><div class="stg" role="img" aria-label="${T('Statystyki')}">${bars.map((b) => `<div class="stk" title="${esc(b[1])}\n↓ ${esc(B(b[2][0]))}\n↑ ${esc(B(b[2][1]))}"><div class="stz"><i class="d" style="height:${px(b[2][0])}%"></i><i class="u" style="height:${px(b[2][1])}%"></i></div><small>${esc(b[0])}</small></div>`).join('')}</div>` : `<div class="hint"><img src="icon.png" alt="" width="84" height="84"><b>${T('Jeszcze nic tu nie ma')}</b><span>${T('Liczby pojawią się po pierwszym pobieraniu.')}</span></div>`;
      $('#stN').textContent = [v.peak ? T('Rekord prędkości: {s} ({d})', { s: D.fmtSpeed(v.peak), d: when(v.peakAt) }) : '', v.best ? T('Najwięcej jednego dnia: {s} ({d})', { s: B(v.best.down), d: when(v.best.day + 'T12:00:00') }) : '', T('Liczone od {d}, tylko na tym komputerze.', { d: when(v.since) })].filter(Boolean).join(' · ');
    }
    $('#stR').onclick = (e) => { const b = e.target.closest('[data-n]'); if (!b) return; range = +b.dataset.n; for (const x of $('#stR').children) x.classList.toggle('on', x === b); statistics(); };
    $('#stX').onclick = () => { const d = dialog(`<h3>${T('Wyzerować statystyki?')}</h3><p class="note">${T('Lista pobierania i pliki zostaną bez zmian.')}</p><div class="row end"><button class="btn" data-x="no">${T('Anuluj')}</button><button class="btn pri" data-x="ok">${T('Wyzeruj')}</button></div>`); $('[data-x=no]', d.el).onclick = d.close; $('[data-x=ok]', d.el).onclick = async () => { await window.paker.stats('reset'); d.close(); statistics(); }; };
    setInterval(() => { if (!$('#pgStat').hidden) statistics(); }, 2000);

    /* ---------- przeniesienie z qBittorrenta ---------- */
    async function moveQb() {
      let f = await window.paker.qbFind();
      const d = dialog(`<h3>${T('Przenieś torrenty z qBittorrenta')}</h3><p id="qbS"></p><p class="note">${T('Zamknij najpierw qBittorrenta. Gotowe pliki zostają na swoim miejscu, a zaczęte torrenty pobierzesz dalej tutaj. Lista w qBittorrencie się nie zmieni.')}</p>
        <label class="chk"><input type="checkbox" id="qbSeed"> <span>${T('Gotowe torrenty dalej udostępniaj')}</span></label><div id="qbR" class="files" hidden></div>
        <div class="row end"><button class="btn" data-x="dir">${T('Wskaż folder')}</button><button class="btn" data-x="no">${T('Anuluj')}</button><button class="btn pri" data-x="ok">${T('Przenieś')}</button></div>`);
      const q = (x) => $(`[data-x=${x}]`, d.el), show = () => { $('#qbS', d.el).textContent = f && f.count ? T('Znaleziono torrentów: {n}', { n: f.count }) : T('Nie znaleziono listy qBittorrenta. Wskaż jego folder BT_backup.'); q('ok').disabled = !(f && f.count); }; show();
      q('no').onclick = d.close; q('dir').onclick = async () => { f = await window.paker.qbFind(true); show(); };
      q('ok').onclick = async () => {
        for (const x of d.el.querySelectorAll('button,input')) x.disabled = true; $('#qbS', d.el).textContent = T('Przenoszenie…'); const o = await window.paker.qbGo($('#qbSeed', d.el).checked); await refresh();
        if (!o || !o.ok) { $('#qbS', d.el).textContent = T('Nie udało się przenieść torrentów'); q('no').disabled = false; q('no').textContent = T('Zamknij'); return; }
        $('#qbS', d.el).textContent = [T('Gotowe: {n}', { n: o.done }), T('Do dokończenia: {n}', { n: o.part }), o.dup ? T('Już były na liście: {n}', { n: o.dup }) : '', o.skipped.length ? T('Pominięte: {n}', { n: o.skipped.length }) : ''].filter(Boolean).join(' · ');
        for (const x of d.el.querySelectorAll('.chk,.note')) x.hidden = true; q('dir').hidden = q('ok').hidden = true; q('no').disabled = false; q('no').textContent = T('Zamknij');
        if (o.skipped.length) { const W = { files: 'nie ma plików na dysku', space: 'za mało miejsca na dysku', desc: 'nie da się odczytać opisu' }; $('#qbR', d.el).hidden = false; $('#qbR', d.el).innerHTML = o.skipped.map((x) => `<div class="fi"><span>${esc(x.name)}</span><em>${T(W[x.why])}</em></div>`).join(''); }
      };
    }
    window.pakerQb = moveQb; $('#bQb').onclick = moveQb; window.paker.qbFind().then((f) => { $('#bQb').hidden = !(f && f.count); });

    /* ---------- tworzenie torrenta ---------- */
    $('#bMake').onclick = () => {
      let src = null, t = 0;
      const d = dialog(`<h3>${T('Utwórz torrent')}</h3><div class="row"><button class="btn" data-p="0">${T('Wybierz plik')}</button><button class="btn" data-p="1">${T('Wybierz folder')}</button><b id="mkN"></b></div>
        <div class="fld"><label>${T('Trackery, po jednym w wierszu (można zostawić puste)')}<textarea id="mkT" rows="3" spellcheck="false">${esc(store.get('trackers', ''))}</textarea></label></div>
        <div class="fld"><label>${T('Komentarz (opcjonalnie)')}<input type="text" id="mkC" maxlength="500"></label></div>
        <label class="chk"><input type="checkbox" id="mkP"> <span>${T('Prywatny: źródła tylko z podanych trackerów')}</span></label><label class="chk"><input type="checkbox" id="mkS" checked> <span>${T('Od razu udostępniaj, gdy program jest włączony')}</span></label>
        <p class="note">${T('Udostępniaj tylko to, do czego masz prawa. Inni zobaczą Twój adres IP.')}</p><div class="pbar" id="mkB" hidden><i></i></div>
        <div class="row end"><button class="btn" data-x="no">${T('Anuluj')}</button><button class="btn pri" data-x="ok" disabled>${T('Utwórz')}</button></div>`, () => clearInterval(t));
      const ok = $('[data-x=ok]', d.el);
      for (const b of d.el.querySelectorAll('[data-p]')) b.onclick = async () => { const r = await window.paker.makePick(b.dataset.p === '1'); if (r) { src = r; $('#mkN', d.el).textContent = (r.dir ? '📁 ' : '📄 ') + r.name; ok.disabled = false; } };
      $('[data-x=no]', d.el).onclick = d.close;
      ok.onclick = async () => {
        const list = $('#mkT', d.el).value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean), priv = $('#mkP', d.el).checked;
        if (list.some((x) => !/^(udp|https?):\/\/[^\s/]+/i.test(x))) { toast(T('Adres trackera zaczyna się od udp://, http:// albo https://')); return; }
        if (priv && !list.length) { toast(T('Prywatny torrent potrzebuje trackera')); return; }
        store.set('trackers', list.join('\n')); for (const x of d.el.querySelectorAll('button,input,textarea')) if (x.dataset.x !== 'no') x.disabled = true; $('[data-x=no]', d.el).textContent = T('Ukryj'); $('#mkB', d.el).hidden = false;
        t = setInterval(async () => { const m = await window.paker.makeState(); if (m) $('#mkB i', d.el).style.width = (m.p * 100) + '%'; }, 300);
        const r = await window.paker.makeGo({ trackers: list, priv, comment: $('#mkC', d.el).value.trim(), seed: $('#mkS', d.el).checked }); clearInterval(t); refresh();
        if (!r || !r.ok) { toast(T(r && r.error === 'busy' ? 'Poczekaj, poprzedni torrent jeszcze się tworzy' : 'Nie udało się utworzyć torrenta')); d.close(); return; }
        d.close(); if ($('#dlg')) { toast(T('Torrent gotowy')); return; }
        const f = dialog(`<h3>${T('Torrent gotowy')}</h3><p>${esc(r.file)}</p><div class="fld"><label>${T('Link magnet do wysłania innym')}<textarea rows="3" readonly id="mkM">${esc(r.magnet)}</textarea></label></div>
          <div class="row end"><button class="btn" data-x="show">${T('Pokaż w folderze')}</button><button class="btn" data-x="copy">${T('Kopiuj link')}</button><button class="btn pri" data-x="no">${T('Zamknij')}</button></div>`);
        $('[data-x=no]', f.el).onclick = f.close; $('[data-x=show]', f.el).onclick = () => window.paker.makeShow(); $('[data-x=copy]', f.el).onclick = () => { const m = $('#mkM', f.el); m.select(); document.execCommand('copy'); toast(T('Skopiowano')); };
      };
    };

    /* ---------- kanały RSS ---------- */
    const openFeeds = new Set(); let feedSig = '';
    const day = (n) => (n ? new Intl.DateTimeFormat(LANG, { day: 'numeric', month: 'short' }).format(new Date(n)) : '');
    async function feeds(list) {
      list = list || (await window.paker.feeds('list')) || []; const box = $('#rssList'), sig = JSON.stringify(list); if (sig === feedSig && box.firstChild) return; if (box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type === 'text') return; feedSig = sig;
      box.innerHTML = list.length ? list.map((f) => `<details class="feed" data-id="${f.id}"${openFeeds.has(f.id) || list.length === 1 ? ' open' : ''}><summary><b>${esc(f.title)}</b><span class="note">${f.error ? T('Nie udało się odczytać kanału') : f.auto ? T('pobiera nowości sam') : ''}</span></summary>
        <div class="row"><label class="chk"><input type="checkbox" data-r="auto"${f.auto ? ' checked' : ''}> <span>${T('Pobieraj nowości automatycznie')}</span></label><input type="text" data-r="words" value="${esc(f.words)}" placeholder="${T('Tylko z tymi słowami, np. 1080p -zwiastun')}" aria-label="${T('Tylko z tymi słowami, np. 1080p -zwiastun')}"><button class="btn sm" data-r="del">${T('Usuń kanał')}</button></div>
        ${f.items.length ? f.items.map((i) => `<div class="fi"><span>${esc(i.title)}</span><em>${esc(day(i.date))}</em><button class="btn sm" data-k="${esc(i.key)}"${i.got ? ' disabled' : ''}>${i.got ? T('Dodano') : T('Pobierz')}</button></div>`).join('') : `<p class="note">${T('W tym kanale nie ma plików do pobrania.')}</p>`}</details>`).join('')
        : `<div class="hint"><img src="icon.png" alt="" width="84" height="84"><b>${T('Nie masz jeszcze kanałów')}</b><span>${T('Wklej adres kanału u góry.')}</span></div>`;
      for (const x of box.querySelectorAll('.feed')) x.ontoggle = () => { if (x.open) openFeeds.add(+x.dataset.id); else openFeeds.delete(+x.dataset.id); };
    }
    $('#rssList').addEventListener('click', async (e) => {
      const b = e.target.closest('button'), f = b && b.closest('.feed'); if (!f) return; const id = +f.dataset.id;
      if (b.dataset.r === 'del') return feeds(await window.paker.feeds('remove', id));
      if (b.dataset.k) { b.disabled = true; const ok = await window.paker.feeds('take', id, b.dataset.k); toast(ok ? T('Dodano: {n}', { n: 1 }) : T('Nie udało się pobrać tego pliku')); refresh(); feedSig = ''; feeds(); }
    });
    $('#rssList').addEventListener('change', async (e) => { const f = e.target.closest('.feed'); if (!f) return; const r = e.target.dataset.r; e.target.blur(); feeds(await window.paker.feeds('set', +f.dataset.id, r === 'auto' ? { auto: e.target.checked } : { words: e.target.value })); });
    $('#rssForm').onsubmit = async (e) => {
      e.preventDefault(); let u = $('#rssUrl').value.trim(); if (!u) return; if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u; const b = $('#rssForm .pri'); b.disabled = true;
      const er = await window.paker.feeds('add', u); b.disabled = false; if (er) { toast(T({ badurl: 'Nieprawidłowy adres', dup: 'Ten kanał już jest na liście' }[er] || 'Pod tym adresem nie ma kanału RSS')); return; } $('#rssUrl').value = ''; feeds();
    };
    $('#rssNow').onclick = async (e) => { e.target.disabled = true; await window.paker.feeds('refresh'); e.target.disabled = false; feeds(); };
    setInterval(() => { if (!$('#pgRss').hidden) feeds(); }, 10000);

    window.PakerProgramSettings = { mount: settings };
    window.pakerSvcHome = home;
  }

  /* ustawienia programu pod wspólną ikoną zębatki: te same na komputerze i telefonie */
  function settings(host) {
    const o = state.opts || {}, chk = (k, t) => `<label class="chk"><input type="checkbox" data-o="${k}"${o[k] ? ' checked' : ''}> <span>${T(t)}</span></label>`;
    const num = (k, t, min, max, step) => `<div class="fld"><label>${T(t)}<input type="number" inputmode="decimal" data-o="${k}" min="${min}" max="${max}" step="${step || 1}" value="${o[k] == null ? '' : o[k]}"></label></div>`;
    /* prędkość: liczba i jednostka, 0 = bez limitu */
    const spd = (k, t) => { const v = +o[k] || 0, mb = v >= 1048576 && v % 104858 < 11, n = mb ? Math.round(v / 104857.6) / 10 : Math.round(v / 1024); return `<div class="fld"><label>${T(t)}</label><div class="spd"><input type="number" inputmode="decimal" min="0" step="any" data-spd="${k}" value="${n}" aria-label="${T(t)}"><select data-unit="${k}" aria-label="${T(t)}"><option value="1024"${mb ? '' : ' selected'}>KB/s</option><option value="1048576"${mb ? ' selected' : ''}>MB/s</option></select></div></div>`; };
    const time = (k, t) => `<div class="fld"><label>${T(t)}<input type="time" data-time="${k}" value="${String(Math.floor(o[k] / 60)).padStart(2, '0')}:${String(o[k] % 60).padStart(2, '0')}"></label></div>`;
    const dn = (n) => new Intl.DateTimeFormat(LANG, { weekday: 'short' }).format(new Date(2024, 0, 1 + n)); // 1.01.2024 to poniedziałek
    const sel = (k, t, list) => `<div class="fld"><label>${T(t)}<select data-o="${k}">${list.map((n) => `<option value="${n}"${+o[k] === n ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>`;
    const sec = (t, html, open) => `<details class="sec"${open ? ' open' : ''}><summary>${T(t)}</summary>${html}</details>`;
    host.innerHTML = `<div class="set">
      ${desktop ? `<div class="fld"><label>${T('Folder docelowy')}</label><div class="row"><code id="uDir" class="dir">${esc(state.dir || '')}</code><button class="btn sm" id="bDir">${T('Zmień…')}</button></div></div>` : ''}
      ${sec('Prędkość', `<div class="two">${spd('limit', desktop ? 'Pobieranie' : 'Torrenty: limit pobierania')}${spd('upLimit', 'Wysyłanie')}</div><p class="note">${T('0 = bez limitu. Najlepiej ustaw około 80% prędkości swojego łącza.')}</p>`, true)}
      ${sec('Tryb wolny i harmonogram', `<div class="two">${spd('altLimit', 'Pobieranie')}${spd('altUp', 'Wysyłanie')}</div>${chk('sched', 'Włączaj tryb wolny o wybranych godzinach')}<div class="two">${time('schedFrom', 'Od')}${time('schedTo', 'Do')}</div><div class="days">${[0, 1, 2, 3, 4, 5, 6].map((n) => `<label><input type="checkbox" data-day="${n}"${o.schedDays & (1 << n) ? ' checked' : ''}><span>${esc(dn(n))}</span></label>`).join('')}</div>`)}
      ${sec('Kolejka', `<div class="two">${desktop ? sel('active', 'Jednocześnie pobieranych plików', [1, 2, 3, 5]) + sel('conns', 'Połączenia na plik', [1, 2, 4, 8]) : ''}${num('torActive', 'Jednocześnie pobieranych torrentów', 1, 50)}</div>${chk('auto', 'Po uruchomieniu programu wznawiaj torrenty')}${chk('inOrder', 'Pobieraj po kolei, od początku pliku (film obejrzysz wcześniej)')}`)}
      ${desktop ? sec('Foldery i bezpieczeństwo', `${chk('sort', 'Układaj pobrane w folderach: Filmy, Muzyka, Programy…')}
        <div class="fld"><label>${T('Folder obserwowany')}</label><div class="row"><code class="dir" id="uWatch">${esc(o.watch || T('wyłączony'))}</code><button class="btn sm" id="bWatch">${T('Zmień…')}</button><button class="btn sm" id="bWatchOff"${o.watch ? '' : ' hidden'}>${T('Wyłącz')}</button></div></div><p class="note">${T('Każdy plik .torrent zapisany w tym folderze sam trafi na listę.')}</p>
        ${o.canScan ? chk('scan', 'Sprawdzaj pobrane pliki w Windows Defenderze') : ''}`) : ''}
      ${sec('Udostępnianie', `${chk('seed', 'Po pobraniu torrenta dalej go udostępniaj')}<div class="two">${num('ratio', 'Zakończ, gdy wyślesz tyle razy więcej niż pobrano', 0, 1000, 0.1)}${num('seedMin', 'Zakończ po tylu minutach', 0, 1000000)}</div><p class="note">${T('0 = bez limitu. Kończy to, co nastąpi wcześniej.')}</p>`)}
      ${sec('Połączenia i prywatność', `${desktop ? `<div class="fld"><label>${T('Torrenty tylko przez połączenie (np. VPN)')}<select data-o="vpn"><option value="">${T('Każde połączenie')}</option>${Array.from(new Set((o.nets || []).concat(o.vpn || []))).filter(Boolean).map((n) => `<option value="${esc(n)}"${n === o.vpn ? ' selected' : ''}>${esc(n)}${/vpn|tun|tap|\bwg|wireguard|wintun|nord|proton|mullvad|surfshark|ppp/i.test(n) ? ' 🔒 VPN' : ''}</option>`).join('')}</select></label></div><p class="note">${T('Najpierw włącz VPN, potem wybierz go tutaj. Torrenty łączą się wtedy tylko przez niego: gdy zniknie, stają i ruszają po jego powrocie. Zwykłe pobieranie działa jak dotąd.')}</p>` : chk('wifiOnly', 'Torrenty tylko przez Wi‑Fi')}
        <div class="two">${num('torConns', 'Najwięcej połączeń', 10, 500)}${num('port', 'Port (0 = dowolny)', 0, 65535)}</div>
        ${chk('upnp', 'Otwieraj port w routerze sam (UPnP, NAT-PMP)')}${chk('dht', 'Szukaj źródeł także poza trackerami (DHT, PEX)')}${chk('encrypt', 'Szyfruj połączenia, gdy druga strona to potrafi')}`)}
      ${desktop ? `${typeof o.torFile === 'boolean' ? `<label class="chk"><input type="checkbox" id="uTor"${o.torFile ? ' checked' : ''}> ${T('Otwieraj pliki .torrent w tym programie')}</label>` : ''}<label class="chk"><input type="checkbox" id="uMag"${o.magnet ? ' checked' : ''}> ${T('Otwieraj linki magnet w tym programie')}</label>
      <div class="row"><button class="btn sm" id="bOut">${T('Wyloguj ze wszystkich serwisów')}</button><button class="btn sm" id="bQb2">${T('Przenieś torrenty z qBittorrenta')}</button></div>` : ''}
      <div class="note">${T('Program łączy się tylko z adresami, które sam dodasz. Pamiętaj o prawach autorskich pobieranych treści.')}</div></div>`;
    host.querySelector('.set').addEventListener('change', (e) => {
      const el = e.target, d = el.dataset;
      if (d.o === 'sort' || d.o === 'scan') { window.paker.progOpts({ [d.o]: el.checked }).then(refresh); return; }
      if (d.spd || d.unit) { const k = d.spd || d.unit, v = parseFloat($(`[data-spd=${k}]`, host).value); setOpts({ [k]: v > 0 ? Math.round(v * +$(`[data-unit=${k}]`, host).value) : 0 }); }
      else if (d.time) { const m = /^(\d\d):(\d\d)/.exec(el.value); if (m) setOpts({ [d.time]: +m[1] * 60 + +m[2] }); }
      else if (d.day) setOpts({ schedDays: Array.from(host.querySelectorAll('[data-day]')).reduce((a, x) => a | (x.checked ? 1 << +x.dataset.day : 0), 0) });
      else if (d.o) { if (el.type === 'number') { const v = Math.min(+el.max, Math.max(+el.min, parseFloat(el.value) || 0)); el.value = v; setOpts({ [d.o]: v }); } else setOpts({ [d.o]: el.type === 'checkbox' ? el.checked : d.o === 'vpn' ? el.value : +el.value }); }
    });
    if (!desktop) return;
    $('#bDir', host).onclick = async () => { await window.paker.dlPickDir(); await refresh(); $('#uDir', host).textContent = state.dir; };
    const wat = async (v) => { await window.paker.progOpts({ watch: v }); await refresh(); const w = (state.opts || {}).watch; $('#uWatch', host).textContent = w || T('wyłączony'); $('#bWatchOff', host).hidden = !w; };
    $('#bWatch', host).onclick = () => wat(true); $('#bWatchOff', host).onclick = () => wat(false);
    if ($('#uTor', host)) $('#uTor', host).onchange = (e) => window.paker.dlTorFile(e.target.checked).then((on) => { e.target.checked = on; return refresh(); });
    $('#uMag', host).onchange = (e) => window.paker.dlMagnet(e.target.checked).then(refresh);
    $('#bQb2', host).onclick = () => { const x = $('#paker-set .ps-x'); if (x) x.click(); window.pakerQb(); };
    $('#bOut', host).onclick = async () => { await window.paker.svcLogout(); window.pakerSvcHome(); toast(T('Wylogowano')); };
  }
  if ($('#bSlow')) $('#bSlow').onclick = async () => { await setOpts({ altOn: !(state.opts || {}).altOn }); if ((state.opts || {}).slow && !(state.opts || {}).altOn) toast(T('Tryb wolny działa teraz z harmonogramu')); };

  if (android && torrents) {
    $('#bTor').onclick = () => window.PakerAndroid.pickTorrent();
    window.pakerTorrent = (res) => added(res || []); // plik .torrent albo link magnet z innego programu
    window.PakerProgramSettings = { mount: settings };
  }
  /* „wstecz” na telefonie zamyka najpierw okno wyboru plików */
  if (android) window.pakerBack = () => { const d = $('#dlg'); if (!d) return false; document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return true; };

  if (supported) { refresh(); setInterval(refresh, 1000); }
  window.pakerPause = (p) => { if (!p) refresh(); };
})();
