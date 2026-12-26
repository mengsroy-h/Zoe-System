#!/bin/bash
# poll.sh <seconds> <run id>... : sleep, then one line per run and every row that is not clean (rows listed in qa/known.txt are left out)
S=/tmp/claude-0/s/055719161725/scratchpad; sleep $1; shift; bash $S/qa/watch.sh 2 "$@" 2>&1 | tail -n $(( $# + 1 )); for r in "$@"; do timeout 90 bash $S/qa/actsum.sh $r 2>&1 | grep -v '^clean' | grep -vFf $S/qa/known.txt; done
