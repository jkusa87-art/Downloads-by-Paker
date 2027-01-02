#!/usr/bin/env bash
# Brak pamięci: system zamyka silnik strony. Program (a z nim usługa w tle) ma zostać, a okno wczytać się od nowa, także po powrocie z tła.
# bash tests/silnik.sh <pakiet> <ekran>
set -euo pipefail
pkg=$1; act=$2
fail() { adb logcat -d | grep -iE 'renderer|paker|PhoneLink|AndroidRuntime' | tail -30; echo "$1"; exit 1; }
# proces silnika należący do naszego programu: połączenie z nim widać w opisie procesu
engine() { adb shell ps -A -o PID,NAME | tr -d '\r' | grep -E 'webview.*sandboxed_process' | awk '{print $1}' | tr '\n' ' ' || true; }
ready() { for n in $(seq 1 30); do e=$(engine); [[ -n "$e" ]] && return 0; sleep 1; done; fail 'Silnik strony nie ruszył'; }
# usługi Google na emulatorze potrafią paść i system zamyka wtedy programy, które z nich korzystają: to nie nasz błąd, próbujemy jeszcze raz
google() { adb logcat -d | grep -qE "Killing $1:$pkg.*depends on provider com.google"; }
same() { [[ "$(adb shell pidof "$pkg" | tr -d '\r' || true)" == "$app" ]] && return 0; google "$app" && return 7; fail 'Program zamknął się razem z silnikiem strony'; }
once() {
  adb logcat -c; adb shell input keyevent HOME; adb shell am force-stop "$pkg"; sleep 2
  adb shell am start -W -n "$pkg/$act" > /tmp/start.txt; ready; sleep 4; app=$(adb shell pidof "$pkg" | tr -d '\r' || true)
  if [[ -z "$app" ]]; then google '[0-9]*' && return 7; cat /tmp/start.txt; fail 'Programu nie ma zaraz po starcie'; fi
  adb shell kill -9 $(engine); sleep 3; same || return 7; ready; echo 'Okno wróciło, gdy było widoczne'
  sleep 11; adb shell input keyevent HOME; sleep 2; e=$(engine); [[ -z "$e" ]] || adb shell kill -9 $e; sleep 3; same || return 7
  adb shell am start -W -n "$pkg/$act" >/dev/null; ready; sleep 2; same || return 7; echo 'Program przetrwał brak pamięci: OK'
}
adb root >/dev/null; sleep 3; adb wait-for-device
for n in 1 2 3 4 5; do once && exit 0; echo "Usługi Google na emulatorze padły, próba $n"; sleep 10; done
fail 'Emulator niestabilny'
