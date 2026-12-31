// Aktualizacja otwartego programu: pobieranie staje i po ponownym uruchomieniu rusza od tego samego miejsca, a gdy nie da się go wznowić, program odmawia.
// Uruchomienie: xvfb-run -a node tests/wznowienie.cjs
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict'), { spawn } = require('child_process');
const desk = path.join(__dirname, '..', 'desktop');
if (!process.versions.electron) {
  const electron = require(require.resolve('electron', { paths: [desk] })), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'paker-wznow-'));
  const step = (n) => new Promise((ok) => { spawn(electron, ['--no-sandbox', __filename, n], { stdio: 'inherit', env: { ...process.env, PROBA: tmp, PAKER_WZNOWIENIE: path.join(tmp, 'prosby') } }).on('exit', ok); });
  (async () => { for (const n of ['odmowa', 'pobieranie', 'powrot', 'spokoj']) { assert.equal(await step(n), 0, 'krok: ' + n); console.log('✓', n); } fs.rmSync(tmp, { recursive: true, force: true }); })().catch((e) => { console.error(e.message); process.exit(1); });
} else {
  const { app, BrowserWindow } = require('electron'), tmp = process.env.PROBA, step = process.argv.at(-1), sleep = (n) => new Promise((r) => setTimeout(r, n));
  const asks = process.env.PAKER_WZNOWIENIE, data = path.join(tmp, 'dane'), id = path.basename(process.execPath).replace(/\.exe$/i, '');
  app.setPath('userData', data); app.setPath('desktop', path.join(tmp, 'pulpit')); process.argv.splice(1, process.argv.length, desk);
  setTimeout(() => { console.error('za długo'); app.exit(9); }, 90000);
  const wait = async (f, what) => { for (let i = 0; i < 400; i++) { try { if (await f()) return; } catch { /* jeszcze nie */ } await sleep(60); } throw new Error('czas minął: ' + what); };
  const js = (s) => BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(s);
  const ask = () => { const f = path.join(asks, id + '-' + Date.now() + '.zamknij'); fs.writeFileSync(f, ''); return f; }; // po zgodzie program sam kończy się kodem 0
  const refuses = async (what) => { const f = ask(); await wait(() => !fs.existsSync(f), what); await sleep(400); }; // skasowana prośba = odmowa, program działa dalej
  const http = require('http'), S = 6 * 1024 * 1024, body = Buffer.alloc(S); let sent = 0; for (let i = 0; i < S; i++) body[i] = (i * 7 + (i >> 9)) & 255;
  /* wolny serwer: z wznawianiem (/duzy.bin) i bez (/caly.bin) */
  const srv = http.createServer((q, r) => {
    const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''), part = q.url !== '/caly.bin' && m, a = part ? +m[1] : 0, z = part && m[2] ? Math.min(+m[2], S - 1) : S - 1; let at = a;
    r.writeHead(part ? 206 : 200, { 'Content-Length': z - a + 1, ETag: '"1"', ...(part ? { 'Content-Range': `bytes ${a}-${z}/${S}` } : {}) });
    const t = setInterval(() => { if (at > z || r.destroyed) { clearInterval(t); r.end(); return; } r.write(body.subarray(at, Math.min(at + 16384, z + 1))); sent += Math.min(16384, z + 1 - at); at += 16384; }, step === 'powrot' ? 1 : 25);
  }); srv.listen(48613, '127.0.0.1'); // przed startem programu: pobieranie rusza od razu
  require(path.join(desk, 'main.js'));
  app.whenReady().then(async () => {
    await wait(() => fs.existsSync(path.join(asks, id + '.gotowy')), 'gotowy');
    await wait(() => js('!!window.pakerSzkic'), 'program');
    const list = () => js('paker.dlList().then((l) => l.items)');
    const add = (...u) => js(`paker.dlAdd(${JSON.stringify(u.map((x) => 'http://127.0.0.1:48613' + x))}, '')`);
    if (step === 'odmowa') {
      await add('/caly.bin'); await wait(async () => (await list()).some((i) => i.got > 0), 'pobiera'); await refuses('odmowa: serwer nie umie wznowić'); await js("paker.dlAct('d0', 'cancel')");
      await js("(() => { const e = document.createElement('div'); e.id = 'dlg'; e.innerHTML = '<textarea></textarea>'; document.body.appendChild(e); })()"); await refuses('odmowa: wypełniane okienko'); app.exit(0);
    } else if (step === 'pobieranie') {
      await js('paker.dlOpts({ active: 1 })'); await js("paker.progOpts({ after: 'quit' })"); await add('/duzy.bin', '/drugi.bin'); await wait(async () => (await list()).some((i) => i.got > 600000), 'pobiera');
      await js("document.querySelector('#uUrls').value = 'https://pakersoft.com/plik.zip'"); fs.writeFileSync(path.join(tmp, 'postep'), String((await list()).map((i) => i.got))); ask();
    } else if (step === 'powrot') {
      await wait(async () => (await js("document.querySelector('#uUrls').value")) === 'https://pakersoft.com/plik.zip', 'wpisany adres wrócił'); assert.equal((await js('paker.dlList()')).opts.after, 'quit'); await js("paker.progOpts({ after: '' })");
      await wait(async () => { const l = await list(); return l.length === 2 && l.every((i) => i.status === 'done'); }, 'pobrane do końca'); assert.ok(fs.readFileSync(path.join(tmp, 'postep'), 'utf8').split(',').some((a) => +a > 600000), 'było co wznawiać'); assert.ok(sent < 2 * S - 500000, 'wznowione od miejsca przerwania, a nie od zera');
      for (const i of await list()) assert.ok(fs.readFileSync(i.path).equals(body), 'plik cały i poprawny'); await js("document.querySelector('#uUrls').value = ''"); ask();
    } else { await sleep(1500); assert.ok((await list()).every((i) => i.status === 'done')); assert.equal(await js("document.querySelector('#uUrls').value"), ''); app.exit(0); }
  }).catch((e) => { console.error(e); app.exit(1); });
}
