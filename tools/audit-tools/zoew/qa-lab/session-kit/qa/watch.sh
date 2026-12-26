#!/bin/bash
# watch.sh <seconds> <run id>... : wait until one of the runs changes its count of finished or red jobs by a lot, ends, or the time is over; then print a line per run
S=/tmp/claude-0/s/055719161725/scratchpad; T=$1; shift; t0=$(date +%s)
line() { gh api "repos/mengsroy-h/zoe-system/actions/runs/$1/jobs?per_page=100&page=1" --jq '.jobs[]|[.status,.conclusion]|@tsv' > /tmp/w1.$1 2>/dev/null; gh api "repos/mengsroy-h/zoe-system/actions/runs/$1/jobs?per_page=100&page=2" --jq '.jobs[]|[.status,.conclusion]|@tsv' >> /tmp/w1.$1 2>/dev/null
  echo "$1 total $(wc -l < /tmp/w1.$1) ok $(grep -c success /tmp/w1.$1) red $(grep -c failure /tmp/w1.$1) running $(grep -c in_progress /tmp/w1.$1) waiting $(grep -c queued /tmp/w1.$1)"; }
first=$(for r in "$@"; do line $r; done | awk '{print $1,$7}')
while [ $(( $(date +%s) - t0 )) -lt $T ]; do sleep 20; now=$(for r in "$@"; do line $r; done | awk '{print $1,$7}'); [ "$now" != "$first" ] && break; done
for r in "$@"; do line $r; done; date -u +%T
