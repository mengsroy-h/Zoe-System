#!/bin/bash
# after.sh <pid> <out file> <P> <lab;ENV…> … : wait until a process of mine is gone, then start labs
S=/tmp/claude-0/s/055719161725/scratchpad; pid=$1 out=$2 p=$3; shift 3
while kill -0 "$pid" 2>/dev/null; do sleep 3; done
env LAB_DIST=lab-new P=$p T=900 F=8 bash $S/qa/lab.sh "$@" > "$out" 2>&1
