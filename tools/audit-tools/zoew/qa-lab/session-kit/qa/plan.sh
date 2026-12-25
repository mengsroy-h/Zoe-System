#!/bin/bash
# plan.sh <name> <dist> <backend:seed[:engine]> '<json plan>' : one scripted storm with a trace of every write; log storm/plan-<name>.log
S=/tmp/claude-0/s/055719161725/scratchpad; export PATH=/opt/node24/bin:$PATH LAB_VERBOSE=1 LAB_TRACE=${LAB_TRACE:-1} SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin
IFS=: read -r b s e <<< "$3"; f=$S/qa/storm/plan-$1.log; cd $S/pr510/tools/audit-tools/zoew/qa-lab
LAB_DIST=$2 LAB_BACKEND=$b LAB_SEED=$s LAB_ENGINE=${e:-chromium} LAB_PLAN="$4" timeout ${T:-420} node storm.mjs > $f 2>&1; echo "$1 exit $? :: $(grep -E '^TOTAL' $f)"; grep -E '^FAIL' $f | cut -c1-300 | head -4
