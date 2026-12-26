#!/bin/bash
# odd.sh < rows «kinds ops» : answers of the server's front door at every write of an action (P runs at once), logs $Q/odd976/
S=/tmp/claude-0/s/055719161725/scratchpad; cd $S/qa; mkdir -p odd976; export S
one() { IFS=' ' read -r k ops <<< "$1"; t=$(echo "$k-$ops" | tr ';,' '--'); T=2400 W=1500 LAB_DIST=${LAB_DIST:-lab-976} bash lab1.sh restday "LAB_ODD=$k" LAB_N=1,2,3,4,5,6,7,8 LAB_OPS=$ops > odd976/$t.log 2>&1; echo "$(grep -a TOTAL odd976/$t.log | cut -c1-80) :: $t"; grep -aE "^FAIL" odd976/$t.log | head -6 | cut -c1-420; }
export -f one; xargs -P ${P:-2} -d '\n' -I{} bash -c 'one "$1"' _ {}; echo done
