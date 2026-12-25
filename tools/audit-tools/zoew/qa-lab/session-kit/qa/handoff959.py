import re
p='/tmp/claude-0/s/055719161725/scratchpad/HANDOFF.md'; s=open(p,encoding='utf-8').read()
s=s.replace("findings **A858–A956** all pushed. In work: **A957** (not committed; `session-kit/wip.patch` holds whatever is not committed), next free id **A958**","findings **A858–A956** all pushed. **A957 + A958** coded and tested, not committed yet (`session-kit/wip.patch` holds whatever is not committed); in work: **A959**, next free id **A960**",1)
a=s.index("**In work: A957** (candidate 9)."); b=s.index("### What remains, in this order")
s=s[:a]+"""**A957 + A958 are coded** (candidate 9). `qa-lab/pricecut.mjs`: a phone that stops in the middle of a price change blanked all ten totals of the front card on every other phone (for 1 s on every normal price change; for minutes, or until that ACCOUNT signed in again, when the change was cut). The v2 price operation moves the row and the ledger in one atomic update, so the row's own value is right in every phase ➜ such rows are counted and exported; «—» only for a marker that is not v2 or not valid (`priceValueUnproven()` in `row-operation-lock.ts`). A958: the parcel-count guard skipped every day on which a price was ever edited. Lab after the fix: normal, commit lost, admit lost = 13/13 on both backends. No database rule changes in this PR: another account still cannot finish or unlock that one parcel (rule: `pricePending/actorUid` = `auth.uid`) ➜ stays, name it in the final report.

**In work: A959** (candidates 12 and 14). `qa-lab/whyout.mjs`: on a Firebase shop a tab that is signed out by another tab, or by the server (account closed), goes to the sign-in window without a word; Supabase says why. Plan: one text for both backends, shown once by `features/auth.ts`.

"""+s[b:]
open(p,'w',encoding='utf-8').write(s)
