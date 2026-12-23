#!/bin/sh
# Kopiuje pliki wspólne do web/, desktop/app/ i android/app/src/main/assets/
cd "$(dirname "$0")"
FILES="app.js core.js i18n.js index.html paker-ads.js paker-theme.js register-sw.js style.css icon.png"
for d in web desktop/app android/app/src/main/assets; do
  mkdir -p "$d"
  for f in $FILES; do cp shared/$f "$d/$f"; done
done
cp desktop/qrcode.js desktop/app/qrcode.js
