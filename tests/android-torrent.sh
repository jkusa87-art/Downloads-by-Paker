#!/usr/bin/env bash
here=$(cd "$(dirname "$0")" && pwd); bad=0
for k in 1 2 3 4 5 6; do echo "##### PROBA $k"; bash "$here/one.sh" > /tmp/o.txt 2>&1 && echo "OK $k" || { bad=1; echo "ZLE $k"; grep -v "w.xml: 1\|npm warn" /tmp/o.txt | cut -c1-260 | tail -100; }; adb uninstall io.github.jkusa87art.downloads; adb shell rm -rf /sdcard/Download/Paker; sleep 3; done
exit $bad
