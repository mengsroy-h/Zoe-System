#!/bin/bash
# gob.sh <port> <seconds> <clients> [java option…] ៖ emulator ផ្ទាល់ខ្លួន + batch.mjs រួចបិទ (pid ដែលខ្លួនបើក)
cd /tmp/claude-0/s/055719161725/scratchpad/emustress; export PATH=/opt/node24/bin:$PATH; unset JAVA_TOOL_OPTIONS _JAVA_OPTIONS; PT=$1 TT=$2 NN=$3; shift 3
${JAVA_BIN:-java} "$@" -Xmx512m -jar /root/.cache/firebase/emulators/firebase-database-emulator-v4.11.2.jar --port $PT --host 127.0.0.1 > emuw-$PT.log 2>&1 & P=$!
export NODE_NO_WARNINGS=1 no_proxy=127.0.0.1,localhost NO_PROXY=127.0.0.1,localhost
for i in $(seq 1 60); do curl -s -m 2 --noproxy '*' "http://127.0.0.1:$PT/.json?ns=demo-x" >/dev/null && break; sleep 0.5; done
PORT=$PT T=$TT N=$NN timeout $(($TT+40)) node wire.mjs 2>&1 | grep -v "FIREBASE WARNING" | tail -4 | cut -c1-400
echo "threads $(ls /proc/$P/task | wc -l) dispatcher $(cat /proc/$P/task/*/comm 2>/dev/null | grep -c Namespace)"
kill $P; wait $P 2>/dev/null; grep -vE " INFO |service account token" emuw-$PT.log | cut -c1-230 | sort | uniq -c | sort -rn | head -8
