#!/bin/bash
# slowline.sh : one old bin row on a very slow line (each request +3 s): does it ever leave the bin? old app and new app, both backends
S=/tmp/claude-0/s/055719161725/scratchpad; cd $S/qa
true
for d in lab-main lab-new; do LAB_DIST=$d P=2 T=150 F=8 bash lab.sh "cleantime;LAB_BACKEND=firebase;LAB_N=1;LAB_RTT=3000;LAB_MAX=80000;LAB_TAG=$d" "cleantime;LAB_BACKEND=supabase;LAB_N=1;LAB_RTT=3000;LAB_MAX=80000;LAB_TAG=$d" & done; wait
