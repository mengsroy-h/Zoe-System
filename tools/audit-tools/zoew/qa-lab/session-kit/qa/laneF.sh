#!/bin/bash
# the same on Firebase (one emulator, one at a time)
cd /tmp/claude-0/s/055719161725/scratchpad/qa
LAB_DIST=lab-new P=1 T=900 F=8 bash lab.sh \
 "restday;LAB_BACKEND=firebase;LAB_OPS=close,reopen,delete;LAB_N=1,2,3,4" \
 "restday;LAB_BACKEND=firebase;LAB_OPS=remove,removeclosed;LAB_N=1,2,3,4,5,6" \
 "restday;LAB_BACKEND=firebase;LAB_OPS=scan,rate;LAB_N=1,2,3,4,5,6" \
 "restday;LAB_BACKEND=firebase;LAB_OPS=restore;LAB_N=1,2,3,4,5,6" \
 "restday;LAB_BACKEND=firebase;LAB_OPS=clear,forgood;LAB_N=1,2,3,4,5" \
 "restday;LAB_BACKEND=firebase;LAB_OPS=price,priceclosed;LAB_N=1,2,3" \
 "restday;LAB_BACKEND=firebase;LAB_OPS=burst" \
 "restday;LAB_BACKEND=firebase;LAB_LOCKED=1"
