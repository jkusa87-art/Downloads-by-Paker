// Kopiuje wspólne pliki (../shared) do app/, żeby trafiły do paczki.
const fs = require('fs'), path = require('path');
const src = path.join(__dirname, '..', 'shared'), dst = path.join(__dirname, 'app');
fs.mkdirSync(dst, { recursive: true });
for (const f of ["app.js", "core.js", "i18n.js", "index.html", "paker-ads.js", "paker-theme.js", "register-sw.js", "style.css", "icon.png"]) fs.copyFileSync(path.join(src, f), path.join(dst, f));
fs.copyFileSync(path.join(__dirname, 'qrcode.js'), path.join(dst, 'qrcode.js')); // kod do połączenia telefonu
console.log('Zsynchronizowano pliki wspólne.');
