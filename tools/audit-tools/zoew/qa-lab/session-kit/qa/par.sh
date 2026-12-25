#!/bin/bash
# par.sh <timeout s> <checker>... : run measure-tree checkers four at a time and print one line each
T=$1; shift; export T
one() { s=$(date +%s); (cd "$M" && timeout $T node tools/audit-tools/$1.js > $Q/c-${1//\//_}.log 2>&1; echo "exit $? in $(( $(date +%s) - s )) s" >> $Q/c-${1//\//_}.log); }
export -f one
printf '%s\n' "$@" | xargs -P 4 -I{} bash -c 'one {}'
for f in "$@"; do l=$Q/c-${f//\//_}.log; echo "$f :: $(tail -qn 1 $l) :: $(tail -qn 2 $l | head -1 | cut -c1-120)"; done
