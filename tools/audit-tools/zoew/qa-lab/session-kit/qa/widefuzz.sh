#!/bin/bash
# widefuzz.sh <tag> <first seed> : the four fuzz checkers far outside their default seeds, on the measure tree of chk
S=/tmp/claude-0/s/055719161725/scratchpad; export PATH=/opt/node24/bin:$PATH FONTCONFIG_FILE=$S/fc/fonts-ci.conf SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin
M=$S/chk/ZoeW/dist-audit/measure-root; cd $M || exit 1; O=$S/qa/fuzz-$1; mkdir -p $O; B=$2
(FUZZ_RUN0=$B FUZZ_RUNS=${R1:-14} FUZZ_OPS=50 timeout 1500 node tools/audit-tools/revenue-fuzz-test.js > $O/revenue.log 2>&1; echo "revenue exit $?" >> $O/sum.txt) &
(MFUZZ_RUN0=$B MFUZZ_RUNS=${R2:-26} MFUZZ_OPS=11 timeout 1500 node tools/audit-tools/collected-mirror-fuzz-test.js > $O/mirror.log 2>&1; echo "mirror exit $?" >> $O/sum.txt) &
wait
(CFUZZ_RUN0=$B CFUZZ_RUNS=${R3:-640} timeout 1500 node tools/audit-tools/collected-value-fuzz-test.js > $O/value.log 2>&1; echo "value exit $?" >> $O/sum.txt) &
(CONNFUZZ_RUN0=$B CONNFUZZ_RUNS=${R4:-960} timeout 1500 node tools/audit-tools/connection-state-fuzz-test.js > $O/conn.log 2>&1; echo "conn exit $?" >> $O/sum.txt) &
wait; cat $O/sum.txt
