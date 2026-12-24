#!/bin/bash
# prepush.sh : every quick structural check of run-all.sh, through run-all.sh itself (same environment as CI)
cd /tmp/claude-0/s/055719161725/scratchpad/${TREE:-pr510} || exit 1
export FONTCONFIG_FILE=/tmp/claude-0/s/055719161725/scratchpad/fc/fonts-ci.conf PATH=/opt/node24/bin:$PATH
export RUNALL_ONLY=shared-fns,wiring,action-binding-test,function-surface-test,code-duplication-test,dom-hygiene,state-hygiene,comments,payload-schema,compensation-order,stale-write,storage-guard,secret-hygiene,html-sink-escaping,clock-hygiene,clock-basis-test,doc-scope-test,adaptive-link-test,version-check,hang-guard,test-placement-test,version-bump-scope,semantic-ui-color-test,user-guide-test,sdk-surface,rules-duplicate-keys,license-app-code-test,netlify-config-scope-test,repository-file-coverage,module-runtime-scope-test,repository-contract-test,security-guard-test,css-classes,css-media-override,css-var-test,animation-cost,monotonic-gate-test,listener-leak-test${1:+,$1}
timeout ${T:-560} bash tools/audit-tools/run-all.sh > /tmp/claude-0/s/055719161725/scratchpad/qa/prepush-${TAG:-now}.log 2>&1
echo "exit $?"
grep -E "FAIL|SKIP|PARTIAL|រកមិនឃើញ" /tmp/claude-0/s/055719161725/scratchpad/qa/prepush-${TAG:-now}.log | grep -v "0 FAIL" | cut -c1-220 | head -20
tail -n 4 /tmp/claude-0/s/055719161725/scratchpad/qa/prepush-${TAG:-now}.log | cut -c1-200
