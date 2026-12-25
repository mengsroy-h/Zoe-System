#!/bin/bash
# lanes of the rest-day lab on Supabase (2 at a time)
cd /tmp/claude-0/s/055719161725/scratchpad/qa
LAB_DIST=lab-new P=2 T=900 F=8 bash lab.sh \
 "restday;LAB_BACKEND=supabase;LAB_OPS=close,reopen,delete;LAB_N=1,2,3,4" \
 "restday;LAB_BACKEND=supabase;LAB_OPS=remove;LAB_N=1,2,3,4,5,6" \
 "restday;LAB_BACKEND=supabase;LAB_OPS=removeclosed;LAB_N=1,2,3,4,5,6" \
 "restday;LAB_BACKEND=supabase;LAB_OPS=restore;LAB_N=1,2,3,4,5,6" \
 "restday;LAB_BACKEND=supabase;LAB_OPS=clear,rate,scan,forgood;LAB_N=1,2,3,4,5" \
 "restday;LAB_BACKEND=supabase;LAB_OPS=price,priceclosed;LAB_N=1,2,3" \
 "restday;LAB_BACKEND=supabase;LAB_OPS=burst" \
 "restday;LAB_BACKEND=supabase;LAB_LOCKED=1"
