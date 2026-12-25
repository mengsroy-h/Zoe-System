#!/bin/bash
# vt.sh <test files...> — run Vitest files of the worktree and print a short result
export PATH=/opt/node24/bin:$PATH
cd /tmp/claude-0/s/055719161725/scratchpad/pr510/ZoeW; L=/tmp/claude-0/s/055719161725/scratchpad/qa/vt-$$.log
A=(); for f in "$@"; do case "$f" in -t) A+=("-t");; -*) A+=("$f");; *.test.ts|*.test.tsx) A+=("../tools/audit-tools/zoew/tests/$f");; *) A+=("$f");; esac; done
timeout 115 node node_modules/vitest/vitest.mjs run --config ../tools/audit-tools/zoew/vitest.config.mts "${A[@]}" > $L 2>&1
grep -E "Tests |Test Files |Unhandled|Errors " $L; grep "×" $L | cut -c1-250 | sort -u | head -40; grep -n -A${CTX:-14} "AssertionError" $L | cut -c1-220 | head -${HEAD:-60}; echo "log $L"
