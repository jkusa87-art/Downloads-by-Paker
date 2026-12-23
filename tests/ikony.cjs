'use strict';
/* Próba w budowaniu (z internetem): czy strony serwisów oddają swoje ikony. */
const fs = require('fs'), os = require('os'), path = require('path'), { Icons } = require('../desktop/icons.js');
const SITES = Function('return ' + /const SITES = (\{[^}]+\})/.exec(fs.readFileSync(path.join(__dirname, '../desktop/main.js'), 'utf8'))[1])();
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
(async () => {
  const i = new Icons(fs.mkdtempSync(path.join(os.tmpdir(), 'ikony-')), (u, o) => fetch(u, { ...o, headers: { 'User-Agent': UA } }), () => {}, SITES);
  await i.refresh(); const l = i.list(); for (const id of Object.keys(SITES)) console.log(id, l[id] ? l[id].slice(5, 22) + ' ' + Math.round(l[id].length * 0.75) + ' B' : 'BRAK');
  if (Object.keys(l).length < 6) process.exit(1);
})();
