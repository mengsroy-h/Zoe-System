#!/bin/bash
# build-main.sh : web copy of origin/main for the labs (pr510/ZoeW/lab-main); the page globals are exposed as in the other lab copies
S=/tmp/claude-0/s/055719161725/scratchpad; export PATH=/opt/node24/bin:$PATH; cd $S/mainwt/ZoeW || exit 1
[ -e node_modules ] || cp -al $S/mt/ZoeW/node_modules node_modules
VITE_EXPOSE_GLOBALS=1 node node_modules/vite/bin/vite.js build --outDir $S/pr510/ZoeW/lab-main --emptyOutDir --logLevel error 2>&1 | tail -3
ls -la --time-style=+%H:%M $S/pr510/ZoeW/lab-main/index.html | awk '{print $6,$7}'
