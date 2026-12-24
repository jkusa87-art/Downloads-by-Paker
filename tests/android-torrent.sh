#!/usr/bin/env bash
# Torrent w prawdziwym APK: link magnet z innego programu -> pytanie o pliki -> pobranie do folderu Download.
set -euo pipefail
pkg=io.github.jkusa87art.downloads; here=$(cd "$(dirname "$0")" && pwd); work=$(mktemp -d)
(cd "$work" && npm init -y >/dev/null && npm install --no-audit --no-fund webtorrent@3.0.21 >/dev/null && exec node "$here/android-seeder.mjs" "$work/magnet") & seed=$!
trap 'kill $seed 2>/dev/null || true; pkill -f android-seeder.mjs || true' EXIT
adb install Downloads-Android.apk
adb shell pm grant $pkg android.permission.POST_NOTIFICATIONS
for n in $(seq 60); do [[ -s "$work/magnet" ]] && break; sleep 2; done
magnet=$(sed -n 1p "$work/magnet"); want=$(sed -n 2p "$work/magnet"); echo "$magnet"
adb shell svc wifi enable; sleep 5
adb logcat -c
adb shell "am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d '$magnet' $pkg"
ok=
for n in $(seq 40); do
  sleep 3
  adb shell uiautomator dump /sdcard/w.xml >/dev/null 2>&1 || continue
  adb pull /sdcard/w.xml "$work/w.xml" >/dev/null
  spot=$(python3 -I - "$work/w.xml" <<'P'
import re, sys
s = open(sys.argv[1], encoding='utf-8').read()
b = [(m.group(1), *map(int, m.groups()[1:])) for m in re.finditer(r'<node[^>]*?text="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', s)]
later = [x for x in b if x[0] == 'Later']
hit = [x for x in b if x[0] == 'Download' and later and abs(x[2] - later[0][2]) < 20]
if hit: print((hit[0][1] + hit[0][3]) // 2, (hit[0][2] + hit[0][4]) // 2)
P
  )
  if [[ -n "$spot" ]]; then adb shell input tap $spot; ok=1; break; fi
done
fail() { echo "$1"; grep -o 'text="[^"]\+"' "$work/w.xml" | head -60 || true; adb logcat -d | grep -iE 'paker|torrent|FATAL|jkusa87art|crash|render|died|lowmemory|ANR in|tombstone' | grep -v 'AndroidRuntime: \(>>>\|Using\|Leaving\|Calling\|Shutting\)' | tail -90; exit 1; }
[[ -n "$ok" ]] || fail 'Brak pytania o pliki'
for n in $(seq 40); do
  sleep 2
  got=$(adb shell "sha256sum '/sdcard/Download/Paker/Downloader and Torrent/Proba Paker.bin' 2>/dev/null" | cut -d' ' -f1 || true)
  if [[ "$got" == "$want" ]]; then
    sleep 4; adb shell uiautomator dump /sdcard/w.xml >/dev/null 2>&1; adb pull /sdcard/w.xml "$work/w.xml" >/dev/null
    grep -q 'text="Done"' "$work/w.xml" || fail 'Plik jest, ale lista nie pokazuje „Done”'
    if adb logcat -d | grep -q 'FATAL EXCEPTION'; then fail 'Program się zamknął'; fi
    if adb shell dumpsys activity services $pkg | grep -q 'isForeground=true'; then fail 'Usługa działa mimo zakończenia'; fi
    echo 'Torrent na Androidzie OK'; exit 0
  fi
done
fail 'Plik się nie pobrał'
