#!/bin/bash
KF=/tmp/claude-0/s/055719161725/scratchpad; cp $KF/keep-fuzz/tmp-fuzz.test.tsx $KF/pr510/tools/audit-tools/zoew/tests/; trap "rm -f $KF/pr510/tools/audit-tools/zoew/tests/tmp-fuzz.test.tsx" EXIT
# fuzz.sh <seed:stalls:n>...
export T_TAP=${T_TAP:-}; [ -z "$T_TAP" ] && unset T_TAP; export PATH=/opt/node24/bin:$PATH
cd /tmp/claude-0/s/055719161725/scratchpad/pr510/ZoeW
Q=/tmp/claude-0/s/055719161725/scratchpad/qa; T=../tools/audit-tools/zoew/tests
for x in "$@"; do IFS=: read sd st n <<<"$x"; [ $st = 0 ] && export T_STUCK=1 || unset T_STUCK; rm -f $Q/fuzz-$sd-$st.txt $Q/fuzz-$sd-$st.txt.tally; (T_SEED=$sd T_STALLS=$st T_N=$n T_OUT=$Q/fuzz-$sd-$st.txt timeout 115 node node_modules/vitest/vitest.mjs run --config ../tools/audit-tools/zoew/vitest.config.mts $T/tmp-fuzz.test.tsx > $Q/fuzz-$sd-$st.log 2>&1) & done; wait
for x in "$@"; do IFS=: read sd st n <<<"$x"; echo "== seed $sd stalls $st ៖ $(grep 'Tests ' $Q/fuzz-$sd-$st.log)"; cat $Q/fuzz-$sd-$st.txt.tally 2>/dev/null; grep -c PEOPLE $Q/fuzz-$sd-$st.txt; grep PEOPLE $Q/fuzz-$sd-$st.txt | head -3 | cut -c1-420; for k in $(grep -v PEOPLE $Q/fuzz-$sd-$st.txt | cut -d' ' -f1 | sort -u); do grep "^$k " $Q/fuzz-$sd-$st.txt | head -2 | cut -c1-430; done; done
