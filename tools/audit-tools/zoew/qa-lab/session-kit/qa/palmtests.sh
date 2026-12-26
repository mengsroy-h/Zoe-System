#!/bin/bash
# palmtests.sh <tag> [tree] : the Palm/ZTO test files of palm-tests.txt in two halves; result palm-<tag>.out
S=/tmp/claude-0/s/055719161725/scratchpad; Q=$S/qa; T=${2:-pr510}; cd $S/$T/ZoeW || exit 1
export FONTCONFIG_FILE=$S/fc/fonts-ci.conf SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin PATH=/opt/node24/bin:$PATH
F=($(tr ' ' '\n' < $Q/palm-tests.txt | sed 's#.*/##' | grep .)); n=${#F[@]}; h=$(( (n + 1) / 2 ))
run() { local k=$1; shift; node node_modules/vitest/vitest.mjs run --config ../tools/audit-tools/zoew/vitest.config.mts --maxWorkers 2 "${@/#/tools/audit-tools/zoew/tests/}" > $Q/palm-$TAG-$k.log 2>&1; echo "half $k exit $?" >> $Q/palm-$TAG.out; }
TAG=$1; : > $Q/palm-$TAG.out; run a "${F[@]:0:$h}" & run b "${F[@]:$h}" & wait
grep -ahE "×|Tests |Test Files |AssertionError" $Q/palm-$TAG-a.log $Q/palm-$TAG-b.log | cut -c1-300 | head -40 >> $Q/palm-$TAG.out; echo done >> $Q/palm-$TAG.out
