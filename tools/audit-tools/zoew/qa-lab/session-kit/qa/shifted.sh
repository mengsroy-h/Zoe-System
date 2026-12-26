#!/bin/bash
# NOPG=1 leaves the database tests out (their harness deletes database folders that look older than 6 h: never run them next to labs)
# shifted.sh "<UTC date time>" <tag> [part k/n] : the Vitest suite (without the browser tests) with the clock moved so that the run starts at that moment; tree mt2
S=/tmp/claude-0/s/055719161725/scratchpad; LIB=$(ls /usr/lib/*/faketime/libfaketimeMT.so.1 | head -1); D=$(( $(date -u -d "$1" +%s) - $(date -u +%s) )); mkdir -p $S/qa/shifted
cd $S/${TREE:-mt2}/ZoeW || exit 1; export PATH=/opt/node24/bin:$PATH SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin FONTCONFIG_FILE=$S/fc/fonts-ci.conf
T=../tools/audit-tools/zoew/tests; grep -LE "chromium|webkit|firefox|playwright${NOPG:+|embedded-postgres|supabase-pg|createPgHarness|SUPABASE_PG_BIN|initdb}" $T/*.test.ts $T/*.test.tsx | grep -v "\.pg\.test" | sort > $S/qa/shifted/$2.files; if [ -n "$3" ]; then k=${3%/*}; n=${3#*/}; awk -v k=$k -v n=$n '(NR-1)%n==k-1' $S/qa/shifted/$2.files > $S/qa/shifted/$2-$k.files; F=$S/qa/shifted/$2-$k.files; else F=$S/qa/shifted/$2.files; fi
echo "start $1 = +${D}s · $(wc -l < $F) files"
FAKETIME="+$D" FAKETIME_DONT_RESET=1 LD_PRELOAD=$LIB node node_modules/vitest/vitest.mjs run --config ../tools/audit-tools/zoew/vitest.config.mts --maxWorkers ${W:-2} --reporter dot $(cat $F) > $S/qa/shifted/$2${3:+-${3%/*}}.log 2>&1; echo "exit $?"; grep -aE "Test Files|Tests |FAIL" $S/qa/shifted/$2${3:+-${3%/*}}.log | sort | uniq -c | sort -rn | head -40 | cut -c1-220
