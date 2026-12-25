#!/bin/bash
# build.sh : rebuild lab-new (web) and lab-apk (APK copy) from pr510
cd /tmp/claude-0/s/055719161725/scratchpad/pr510/ZoeW || exit 1; export PATH=/opt/node24/bin:$PATH
VITE_EXPOSE_GLOBALS=1 node node_modules/vite/bin/vite.js build --outDir lab-new --logLevel error 2>&1 | tail -3
G=android/app/google-services.json; made=0; [ -e $G ] || { echo '{}' > $G; made=1; }
VITE_EXPOSE_GLOBALS=1 node node_modules/vite/bin/vite.js build --mode android --outDir lab-apk --logLevel error 2>&1 | tail -3
[ $made = 1 ] && rm /tmp/claude-0/s/055719161725/scratchpad/pr510/ZoeW/android/app/google-services.json; ls -la --time-style=+%H:%M lab-new/index.html lab-apk/index.html | awk '{print $6,$7}'; git status --short . | grep -v "^ M" | head
