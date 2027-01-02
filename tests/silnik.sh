#!/usr/bin/env bash
# Brak pamięci: system zamyka silnik strony. Program (a z nim usługa w tle) ma zostać, a okno wczytać się od nowa, także po powrocie z tła.
# bash tests/silnik.sh <pakiet> <ekran>
set -euo pipefail
trap 'echo "silnik.sh: przerwane w wierszu $LINENO"' ERR
pkg=$1; act=$2
fail() { adb logcat -d | grep -iE 'renderer|paker|PhoneLink|AndroidRuntime' | tail -30; echo "$1"; exit 1; }
# proces silnika należący do naszego programu: połączenie z nim widać w opisie procesu
engine() { adb shell ps -A -o PID,NAME | tr -d '\r' | grep -E 'webview.*sandboxed_process' | awk '{print $1}' | tr '\n' ' ' || true; }
ready() { for n in $(seq 1 30); do e=$(engine); [[ -n "$e" ]] && return 0; sleep 1; done; fail 'Silnik strony nie ruszył'; }
same() { [[ "$(adb shell pidof "$pkg" | tr -d '\r')" == "$app" ]] || fail 'Program zamknął się razem z silnikiem strony'; }
adb root >/dev/null; sleep 3; adb wait-for-device
adb shell input keyevent HOME; adb shell am force-stop "$pkg"; sleep 1
adb shell am start -W -n "$pkg/$act" >/dev/null; ready; sleep 4; app=$(adb shell pidof "$pkg" | tr -d '\r') || { adb logcat -d -b crash | tail -40; adb logcat -d | grep -E 'am_|ActivityManager|lowmemorykiller|Zygote|libc' | grep -E "$pkg|webview|Killing|died" | tail -30; fail 'Programu nie ma zaraz po starcie'; }
adb shell kill -9 $(engine); sleep 3; same; ready; echo 'Okno wróciło, gdy było widoczne'
sleep 11; adb shell input keyevent HOME; sleep 2; adb shell kill -9 $(engine); sleep 3; same
adb shell am start -W -n "$pkg/$act" >/dev/null; ready; sleep 2; same; echo 'Program przetrwał brak pamięci: OK'
