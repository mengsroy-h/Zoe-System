#!/bin/bash
# pre3.sh [extra,checkers] : the quick structural checks of run-all.sh in three helper trees at the same time (same files as pr510 now). DROP=<file with paths> leaves those files as in HEAD
S=/tmp/claude-0/s/055719161725/scratchpad; cd $S/qa
export FONTCONFIG_FILE=$S/fc/fonts-ci.conf SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin PATH=/opt/node24/bin:$PATH
A=shared-fns,wiring,action-binding-test,function-surface-test,code-duplication-test,dom-hygiene,state-hygiene,comments,payload-schema,compensation-order,stale-write,storage-guard,secret-hygiene
B=html-sink-escaping,clock-hygiene,clock-basis-test,doc-scope-test,adaptive-link-test,version-check,hang-guard,test-placement-test,version-bump-scope,semantic-ui-color-test,user-guide-test,sdk-surface,rules-duplicate-keys
C=license-app-code-test,netlify-config-scope-test,repository-file-coverage,module-runtime-scope-test,repository-contract-test,security-guard-test,css-classes,css-media-override,css-var-test,animation-cost,monotonic-gate-test,listener-leak-test
IFS=, read -ra x <<< "$1"; i=0; for n in "${x[@]}"; do case $((i % 3)) in 0) A=$A,$n;; 1) B=$B,$n;; 2) C=$C,$n;; esac; i=$((i + 1)); done
run() { cd $S/$1 || exit 1; RUNALL_ONLY=$2 timeout ${T:-560} bash tools/audit-tools/run-all.sh > $S/qa/pre3-$1.log 2>&1; echo "$1 exit $?"; grep -aE "FAIL|SKIP|PARTIAL|រកមិនឃើញ" $S/qa/pre3-$1.log | grep -v "0 FAIL" | cut -c1-220 | head -20; grep -a "ជោគជ័យ" $S/qa/pre3-$1.log | tail -1 | cut -c1-160; }
# HEADONLY=1 : exactly the committed HEAD of pr510, nothing uncommitted
for t in chk mt; do bash sync.sh $t || exit 1; [ -n "$DROP" ] && (cd $S/$t && git checkout -q -- $(cat $DROP)); [ -n "$HEADONLY" ] && (cd $S/$t && git checkout -q -f HEAD -- . && git clean -fdq -- ZoeW/src tools/audit-tools/zoew/tests && echo "$t $(git status --short | wc -l) changes on $(git rev-parse --short HEAD)"); done
run chk "$A,${C%%,module-runtime*}" & run mt "$B,module-runtime${C#*,module-runtime}" & wait
