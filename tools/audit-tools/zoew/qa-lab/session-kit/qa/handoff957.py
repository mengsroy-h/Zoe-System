import re
S='/tmp/claude-0/s/055719161725/scratchpad'; p=S+'/HANDOFF.md'; s=open(p,encoding='utf-8').read()
def sub(pat,new):
    global s
    n=len(re.findall(pat,s,re.M)); assert n==1,(n,pat); s=re.sub(pat,lambda m:new,s,count=1,flags=re.M)
sub(r'^\| PR 510 head \(`claude/qa-second-pass`\) \|.*$','| PR 510 head (`claude/qa-second-pass`) | `f4a95a3` — ZoeW **2.50.301**, cache **`zoew-v565`**, findings **A858–A956** all pushed. In work: **A957** (not committed; `session-kit/wip.patch` holds whatever is not committed), next free id **A958** |')
sub(r'^\| CI \|.*$','| CI | `f4a95a3`: Audit run `51791048513` started 13:17 UTC (read it with `$Q/actlogs.sh` or `gh api`). `7fdc582` was red in 1/5 and 2/5 for one cause, a checker only: the sandbox of `emu/crud-rules-flow.js` lacked `NATIVE_RECEIPT_RETENTION_MS` ➜ fixed in `f4a95a3`. `affected.py` does not run `emu/` checkers: run `emu/crud-rules-flow` and `static-checker-contracts.test.ts` by hand after every change of `domain/pickup.ts` |')
a=s.index('**In work: A952–A956 (coded and tested'); b=s.index('### What remains, in this order\n')
s=s[:a]+'''**A952–A956 are finished and pushed (`f4a95a3`)**: unfinished close/reopen whose parcels moved on · another phone blocked by an unfinished «បើកវិញ» · recovery inside another device's Delete gap · way to Config from the sign-in window · light theme text ≥ 4.5. Labs: `closestuck` 68/68, `closetwo` 216/216 on both backends, `wrongconfig` 170/170 on five Chromium devices (iPhone rows only through Actions, not run yet), `lightlook`/`contrast`/`contrastbar`. Before the commit: 10701 related Vitest tests, six emulator checks, affected checkers, all green.

**In work: A957** (candidate 9). `qa-lab/pricecut.mjs`: a phone that stops in the middle of a price change blanks all ten totals of the front card on every other phone (for 1 s on every normal price change; for minutes, or until that ACCOUNT signs in again, when the change was cut). The v2 price operation moves the row and the ledger in one atomic update, so the row's own value is right in every phase ➜ count such rows, export them, keep «—» only for a marker that is not v2 or not valid. No database rule changes in this PR: another account still cannot finish or unlock that one parcel (rule: `pricePending/actorUid` = `auth.uid`) ➜ stays, name it in the final report.

'''+s[b:]
open(p,'w',encoding='utf-8').write(s)
