#!/bin/bash
# mutlist.sh <name:file:tests>… : run mutation lists mut965/<name>.json one after another (each split over mt + mt2); result mut965/<name>.out
S=/tmp/claude-0/s/055719161725/scratchpad; Q=$S/qa; cd $Q
export FONTCONFIG_FILE=$S/fc/fonts-ci.conf SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin
for r in "$@"; do IFS=: read -r n f t <<< "$r"; s=$(date +%s); bash mutsplit.sh $Q/mut965/$n.json $f $t > mut965/$n.out 2>&1; cp ms-a.log mut965/$n.a.log; cp ms-b.log mut965/$n.b.log; echo "== $n $(( $(date +%s) - s ))s :: $(tr '\n' '|' < mut965/$n.out | cut -c1-900)"; done; echo "== mutlist done"
