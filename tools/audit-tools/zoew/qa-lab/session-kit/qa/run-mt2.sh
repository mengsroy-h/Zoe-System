#!/bin/bash
# run-mt2.sh <labels> <tag> : one set of checkers in tree mt2
S=/tmp/claude-0/s/055719161725/scratchpad; cd $S/mt2 || exit 1
export FONTCONFIG_FILE=$S/fc/fonts-ci.conf SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin PATH=/opt/node24/bin:$PATH RUNALL_ONLY="$1"
timeout ${3:-1500} bash tools/audit-tools/run-all.sh > $S/qa/mt2-$2.log 2>&1; echo "exit $?"; grep -aE "PASS|FAIL|SKIP|PARTIAL" $S/qa/mt2-$2.log | grep -v "● ចប់" | cut -c1-160
