#!/bin/bash
# go.sh <port> <seconds> <clients> [java binary] ៖ បើក emulator ផ្ទាល់ខ្លួន រត់ stress រួចបិទវា (pid ដែលខ្លួនបើក)
cd /tmp/claude-0/s/055719161725/scratchpad/emustress; export PATH=/opt/node24/bin:$PATH; unset JAVA_TOOL_OPTIONS _JAVA_OPTIONS; J=${4:-java}
$J -Xmx512m -jar /root/.cache/firebase/emulators/firebase-database-emulator-v4.11.2.jar --port $1 --host 127.0.0.1 > emu-$1.log 2>&1 & P=$!
export NODE_NO_WARNINGS=1 no_proxy=127.0.0.1,localhost NO_PROXY=127.0.0.1,localhost
for i in $(seq 1 60); do curl -s -m 2 --noproxy '*' "http://127.0.0.1:$1/.json?ns=demo-x" >/dev/null && break; sleep 0.5; done
PORT=$1 T=$2 N=$3 timeout $(($2+30)) node stress.mjs 2>&1 | grep -v "FIREBASE WARNING" | tail -6 | cut -c1-600
kill $P; wait $P 2>/dev/null; echo "log lines $(wc -l < emu-$1.log)"; grep -vE " INFO |service account token" emu-$1.log | cut -c1-300 | head -${5:-40}
