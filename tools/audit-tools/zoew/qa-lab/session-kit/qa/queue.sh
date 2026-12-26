#!/bin/bash
# queue.sh <file of lab rows> <out>: runs the rows of lab.sh in the background, P at a time, results in <out>
S=/tmp/claude-0/s/055719161725/scratchpad; mapfile -t R < <(grep -v '^#' "$1" | grep .); FONTCONFIG_FILE=$S/fc/fonts-ci.conf bash $S/qa/lab.sh "${R[@]}" > "$2" 2>&1; echo "queue done" >> "$2"
