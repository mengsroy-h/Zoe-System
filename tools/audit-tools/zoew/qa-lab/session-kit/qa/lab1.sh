#!/bin/bash
# lab1.sh <lab> [ENV=val …] : one lab in the foreground with the right database, fonts and node
S=/tmp/claude-0/s/055719161725/scratchpad; export SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin FONTCONFIG_FILE=$S/fc/fonts-ci.conf LAB_DIST=${LAB_DIST:-lab-sdk} PATH=/opt/node24/bin:$PATH; l=$1; shift
cd $S/pr510/tools/audit-tools/zoew/qa-lab && env "$@" timeout ${T:-100} node $l.mjs 2>&1 | stdbuf -oL cut -c1-${W:-420}
