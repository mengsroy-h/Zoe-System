#!/bin/bash
# backup.sh "<message line>" : PR head + lab folder (with session-kit) ➜ one commit on the lab branch, no CI
case "${1:-}" in ''|-*) echo 'backup.sh "<message>": nothing saved, a message is needed'; exit 2;; esac
S=/tmp/claude-0/s/055719161725/scratchpad; cd $S/pr510 || exit 1; B=claude/affectionate-archimedes-ifsvi4; base=$(git rev-parse HEAD)
export GIT_INDEX_FILE=$S/labwf/index-backup; git read-tree "$base" && git add -f tools/audit-tools/zoew/qa-lab; tree=$(git write-tree); unset GIT_INDEX_FILE
git fetch -q origin $B; prev=$(git rev-parse FETCH_HEAD); parents="-p $prev"; git merge-base --is-ancestor "$base" "$prev" || parents="$parents -p $base"
commit=$(git commit-tree $tree $parents -F - <<MSG
$1 (⛔ មិន merge) [skip ci] [skip netlify]

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_012woBW9fzq6wx6Q3z8Yfv7f
MSG
)
git diff --stat "$base" $commit | tail -1; git push origin $commit:refs/heads/$B 2>&1 | tail -1; echo "commit $commit"
