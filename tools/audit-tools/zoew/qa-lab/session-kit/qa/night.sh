#!/bin/bash
# night.sh : long checks on the pushed head, two lanes, all summaries into night.txt
S=/tmp/claude-0/s/055719161725/scratchpad; Q=$S/qa; export PATH=/opt/node24/bin:$PATH FONTCONFIG_FILE=$S/fc/fonts-ci.conf; O=$Q/night.txt; : > $O
( cd $S/mut && TREE=$PWD/tree2 N=1 MINUTES=100 node run.mjs kill again > again.txt 2>&1; echo "again: $(tail -1 $S/mut/again.txt)" >> $O ) &
{ bash $Q/build.sh; export LAB_DIST=lab-new
P=1 T=280 F=8 bash $Q/lab.sh "note;LAB_DEVICES=pc-chrome" "desk;LAB_DEVICES=pc-chrome" "desk;LAB_DEVICES=android"
P=1 T=500 F=8 bash $Q/lab.sh "droid;LAB_ONLY=push" "droid;LAB_ONLY=label,web" "droid;LAB_ONLY=back,lock" "keynew;LAB_DEVICES=android" "signtwo;LAB_DEVICES=android,pc-chrome" "health;LAB_DEVICES=android" "upgrade;LAB_DEVICES=pc-chrome"
P=1 bash $Q/race.sh 16 supabase:501 firebase:502; P=1 bash $Q/storm.sh 12 supabase:503 firebase:504; } 2>&1 | cut -c1-420 >> $O
wait; echo done >> $O
