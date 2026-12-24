#!/bin/bash
# days.sh <backend:seed[:steps]>... : the many-days shop, 3 at a time; prints totals and failures
S=/tmp/claude-0/s/055719161725/scratchpad; export S LAB_DIST=${LAB_DIST:-lab-dist} LAB_VERBOSE=1; cd $S/pr510/tools/audit-tools/zoew/qa-lab
one() { IFS=: read -r k n st <<< "$1"; f=$S/qa/days-$k-$n.log; LAB_BACKEND=$k LAB_SEED=$n LAB_STEPS=${st:-24} timeout ${T:-280} $S/ft/run.sh node days.mjs > $f 2>&1; echo "== $k $n exit $? $(grep -E '^TOTAL' $f | cut -c1-90) $(grep -E '^moved' $f | cut -c1-200)"; grep -E '^FAIL|^!!' $f | cut -c1-${F:-900} | head -8; }
export -f one; printf '%s\n' "$@" | xargs -P ${P:-3} -I{} bash -c 'one {}'
