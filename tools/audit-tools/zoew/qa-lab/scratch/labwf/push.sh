#!/bin/bash
# push.sh <workflow.yml> <base commit> : base + lab folder + workflow ➜ one commit on the designated branch (temporary, never merged)
S=/tmp/claude-0/s/055719161725/scratchpad; cd $S/pr510 || exit 1
B=claude/affectionate-archimedes-ifsvi4; base=$(git rev-parse "$2") || exit 1
export GIT_INDEX_FILE=$S/labwf/index; rm -f $GIT_INDEX_FILE; git read-tree "$base"
git add -f tools/audit-tools/zoew/qa-lab
blob=$(git hash-object -w "$1"); git update-index --add --cacheinfo 100644,$blob,.github/workflows/qa-lab.yml
tree=$(git write-tree); prev=$(git ls-remote origin refs/heads/$B | cut -f1)
parents="-p $base"; if [ -n "$prev" ]; then git fetch -q origin $B; git merge-base --is-ancestor "$prev" "$base" || parents="-p $prev $( git merge-base --is-ancestor "$base" "$prev" || echo -p $base )"; fi
commit=$(git commit-tree $tree $parents -F - <<MSG
QA lab បណ្តោះអាសន្ន ៖ សាក ZoeW លើ Safari និង Firefox (⛔ មិន merge) [skip netlify]

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01SoAF9YsqzkMLeismZENNLj
MSG
)
unset GIT_INDEX_FILE
git diff --stat "$base" $commit | tail -2 | cut -c1-160; git diff --name-only "$base" $commit | grep -v '^tools/audit-tools/zoew/qa-lab/' 
git push origin $commit:refs/heads/$B 2>&1 | tail -2; echo "commit $commit"
