#!/bin/bash
# build-prod.sh : lab-apk-prod = the production copy of the Android app (no exposed globals), from pr510
cd /tmp/claude-0/s/055719161725/scratchpad/pr510/ZoeW || exit 1; export PATH=/opt/node24/bin:$PATH
[ -e android/app/google-services.json ] && { echo "google-services.json is already there: stop"; exit 1; }
echo '{}' > android/app/google-services.json
node node_modules/vite/bin/vite.js build --mode android --outDir lab-apk-prod --logLevel error 2>&1 | tail -3
rm /tmp/claude-0/s/055719161725/scratchpad/pr510/ZoeW/android/app/google-services.json
ls -la --time-style=+%H:%M lab-apk-prod/index.html | awk '{print $6,$7}'; git status --short . | grep -v "^ M" | head
