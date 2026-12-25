#!/bin/bash
# phone edits against a late pickup write: <dist> <backend> <case>
S=/tmp/claude-0/s/055719161725/scratchpad; export LAB_WAIT=45000
case $3 in
 phones) p='[{"op":"close","k":2},{"op":"phone","k":2,"mode":"stall","n":2,"ms":9500,"hit":"zoew_daily_pickup","second":"phone","late":3000}]';;
 closephone) p='[{"op":"close","k":2,"mode":"stall","n":2,"ms":9500,"hit":"zoew_daily_pickup","second":"phone","late":3000}]';;
 onereopen) p='[{"op":"one","k":3},{"op":"one","k":3,"mode":"stall","n":1,"ms":9500,"hit":"zoew_daily_collected","second":"one","late":3000}]';;
esac
exec bash $S/qa/plan.sh "$1-$2-$3" "$1" "$2:714" "$p"
