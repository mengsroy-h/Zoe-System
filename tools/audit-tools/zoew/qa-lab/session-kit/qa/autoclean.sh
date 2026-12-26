#!/bin/bash
# autoclean.sh : the phone dies at every write of the automatic cleanup, both backends, opened again at once and after three days
S=/tmp/claude-0/s/055719161725/scratchpad; cd $S/qa; mkdir -p autoclean
one() { IFS=' ' read -r be op how days <<< "$1"; t=$be-$op-$how-$days; T=900 W=700 LAB_DIST=lab-sdk bash lab1.sh restday LAB_BACKEND=$be LAB_OPS=$op LAB_N=1,2,3,4,5,6,7,8,9,10 LAB_HOW=$how LAB_DAYS=$days LAB_ALONE=1 LAB_HEAL=150 > autoclean/$t.log 2>&1; echo "$(grep -a TOTAL autoclean/$t.log | cut -c1-80) :: $t"; grep -aE "^FAIL" autoclean/$t.log | head -4 | cut -c1-420; }
export -f one; export S
for be in supabase firebase; do for op in ${OPS:-twohours twohourspart sevendays sevendayspart returned returnedpart}; do for how in ${HOW:-down lost}; do for d in ${DAYS:-0 3}; do echo "$be $op $how $d"; done; done; done; done | xargs -P ${P:-2} -d '\n' -I{} bash -c 'one "$1"' _ {}
echo done
