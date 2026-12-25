cd /tmp/claude-0/s/055719161725/scratchpad/pr510/ZoeW && export PATH=/opt/node24/bin:$PATH && timeout 220 node node_modules/vitest/vitest.mjs run --reporter=verbose --config ../tools/audit-tools/zoew/vitest.config.mts ../tools/audit-tools/zoew/tests/history-reading-place-browser.test.ts > ../../qa/reading.log 2>&1
grep -aE "^ +[×✓]|Tests " ../../qa/reading.log | sed 's/.*វាស់ទីតាំង//' | awk '{print substr($0,1,400)}' | sed -E 's/^.*> (Android|PC)/\1/' | cut -c1-230
grep -aE "AssertionError" ../../qa/reading.log | sort -u | cut -c1-${W:-330} | head -${L:-14}
