#!/bin/bash
# watch.sh <seconds> <run id>... : wait until one of the runs shows one more red job, ends, or the time is over; then print a line per run
S=/tmp/claude-0/s/055719161725/scratchpad; T=$1; shift; t0=$(date +%s)
line() { : > /tmp/w1.$1; for pg in 1 2 3; do gh api "repos/mengsroy-h/zoe-system/actions/runs/$1/jobs?per_page=100&page=$pg" --jq '.jobs[]|[.status,.conclusion]|@tsv' > /tmp/w2.$1 2>/dev/null; cat /tmp/w2.$1 >> /tmp/w1.$1; [ "$(wc -l < /tmp/w2.$1)" -lt 100 ] && break; done
  echo "$1 total $(wc -l < /tmp/w1.$1) ok $(grep -c success /tmp/w1.$1) red $(grep -c failure /tmp/w1.$1) running $(grep -c in_progress /tmp/w1.$1) waiting $(grep -c queued /tmp/w1.$1)"; }
state() { for r in "$@"; do line $r; done | awk '{print $1,$7,($9+$11==0?"ended":"runs")}'; }
first=$(state "$@")
while [ $(( $(date +%s) - t0 )) -lt $T ]; do sleep 20; [ "$(state "$@")" != "$first" ] && break; done
for r in "$@"; do line $r; done; date -u +%T
