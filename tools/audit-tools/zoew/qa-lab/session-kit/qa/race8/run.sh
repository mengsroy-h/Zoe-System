#!/bin/bash
# run.sh <tag> [ENV=val…] : the money checker with one flow only (tree mt2)
S=/tmp/claude-0/s/055719161725/scratchpad; tag=$1; shift; cd $S/mt2/ZoeW/dist-audit/measure-root
env FONTCONFIG_FILE=$S/fc/fonts-ci.conf SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin PATH=/opt/node24/bin:$PATH ZOE_REPO_ROOT=$S/mt2 SBMONEY_APP_DIR=$PWD SBMONEY_OPS=2 "$@" timeout ${T:-160} node tools/audit-tools/supabase-money-multishop-test.js > $S/qa/race8/$tag.log 2>&1; echo "$tag exit $?"; grep -aE "FAIL|checker|hold the|abandon8d|pickup2h" $S/qa/race8/$tag.log | cut -c1-230 | head -${N:-24}
