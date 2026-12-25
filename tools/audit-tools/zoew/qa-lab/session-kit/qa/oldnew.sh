#!/bin/bash
# oldnew.sh "<src files>" <test files…> : run the tests with the fix, then with the committed version of the named source files
cd /tmp/claude-0/s/055719161725/scratchpad/pr510 || exit 1; export PATH=/opt/node24/bin:$PATH
SRC="$1"; shift; F=(); for t in "$@"; do F+=("../tools/audit-tools/zoew/tests/$t"); done
run() { (cd ZoeW && timeout 170 node node_modules/vitest/vitest.mjs run --config ../tools/audit-tools/zoew/vitest.config.mts "${F[@]}" 2>&1 | grep -aE "×|Tests |Test Files|SyntaxError|No \"" | cut -c1-190); }
echo "== with the change"; run
K=$(mktemp -d); for f in $SRC; do mkdir -p "$K/$(dirname $f)"; cp "$f" "$K/$f"; git show "HEAD:$f" > "$f"; done
echo "== committed version of: $SRC"; run
for f in $SRC; do cp "$K/$f" "$f"; done; rm -r "$K"
