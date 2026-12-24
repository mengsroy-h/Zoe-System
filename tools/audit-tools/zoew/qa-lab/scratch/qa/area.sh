#!/bin/bash
# area.sh <checker>… ៖ រត់ checker ក្នុង measure tree ស្របគ្នា ៤ ហើយបង្ហាញតែអ្វីដែលធ្លាក់
S=/tmp/claude-0/s/055719161725/scratchpad
R=$S/pr510; M=${M:-$R/ZoeW/dist-audit/measure-root}; L=$S/qa/area; mkdir -p $L
export FONTCONFIG_FILE=/tmp/claude-0/s/055719161725/scratchpad/fc/fonts-ci.conf PATH=/opt/node24/bin:$PATH ZOE_REPO_ROOT=$R
export SUPABASE_PG_BIN=/home/user/Zoe-System/supabase/node_modules/@embedded-postgres/linux-x64/native/bin
export ZOEWSUITE_APP_DIR=$R REPOCOVER_APP_DIR=$R VERSIONSCOPE_GIT_DIR=$R DOCSCACHE_APP_DIR=$R SECURITYGUARD_APP_DIR=$R
cp -r $R/tools/audit-tools/*.js $M/tools/audit-tools/; cp -r $R/tools/audit-tools/emu $M/tools/audit-tools/ 2>/dev/null
cd $M
printf '%s\n' "$@" | xargs -P ${P:-4} -I{} bash -c 'n=$(basename {} .js); s=$(date +%s); timeout 500 node tools/audit-tools/{} > '$L'/$n.log 2>&1; r=$?; e=$(date +%s); echo "$r $((e-s))s {}"' | sort -n | awk '{ if ($1 != 0) print "RED  " $0; else ok++ } END { print ok " green" }'
