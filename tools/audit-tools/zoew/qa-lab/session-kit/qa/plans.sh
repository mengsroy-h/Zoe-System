#!/bin/bash
# plans.sh <dist> <backend:seed> <mode> <late ms> <first op: reopen|close> [hit]  : the other phone toggles the same parcel while the line of the first one is bad
S=/tmp/claude-0/s/055719161725/scratchpad; hit=${6:-zoew_daily_collected}
step="{\"op\":\"close\",\"k\":2,\"mode\":\"$3\",\"n\":1,\"ms\":${MS:-9500},\"hit\":\"$hit\",\"second\":\"${SECOND:-close}\",\"late\":$4}"
[ "$5" = reopen ] && plan="[{\"op\":\"close\",\"k\":2},$step]" || plan="[$step]"
LAB_WAIT=${LAB_WAIT:-45000} exec bash $S/qa/plan.sh "$1-${2%%:*}-$3-$4-$5${7:+-$7}" "$1" "$2" "$plan"
