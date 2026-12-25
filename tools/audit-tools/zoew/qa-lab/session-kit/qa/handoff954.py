import re
S='/tmp/claude-0/s/055719161725/scratchpad'; p=S+'/HANDOFF.md'; s=open(p,encoding='utf-8').read()
def sub(pat,new):
    global s
    n=len(re.findall(pat,s,re.M)); assert n==1,(n,pat); s=re.sub(pat,lambda m:new,s,count=1,flags=re.M)
sub(r'^\| PR 510 head \(`claude/qa-second-pass`\) \|.*$','| PR 510 head (`claude/qa-second-pass`) | `7fdc582` — ZoeW **2.50.301**, cache **`zoew-v565`**, findings **A858–A951**; **A952 · A953 · A954 are coded and tested** but not committed yet (`session-kit/wip.patch` = code, tests, rules, history text), next free id **A955** |')
sub(r'^\| CI \|.*$','| CI | `7fdc582`: green except `run-all.sh` 1/5 and 2/5. One cause, a checker only: the sandbox of `emu/crud-rules-flow.js` lacked the constant `NATIVE_RECEIPT_RETENTION_MS` (used by `pickupRestoreCannotLand()` since A951) ➜ fixed in the A952–A954 change. `affected.py` does not run `emu/` checkers: run `emu/crud-rules-flow` and `static-checker-contracts.test.ts` by hand after every change of `domain/pickup.ts` |')
mark='### What remains, in this order\n'; assert s.count(mark)==1
new='''**In work: A952 · A953 · A954 (coded, last checks running)**

- A952 = unfinished close/reopen journal whose parcels moved on (purged, restored, closed again elsewhere, Reset) ➜ note for ever, missing «យករួច», wrong collected money. A953 = another phone cannot close a parcel whose «បើកវិញ» on phone A is unfinished. A954 = a known-landed close/reopen recovered inside another device's Delete gap retired without its key or its money ➜ now waits.
- Code: `domain/pickup.ts` (`pickupOwnReceipts`, `pickupClosedReceiptKeys`, `pickupTargetsAtRest`, `pickupEndedKeys`, `pickupPlanSettled`, `pickupDayAgrees`, `pickupKeyInFlight`, `dropEndedCollected`, `prepare(…, closing)`), callers in `barcode-ops.ts` and `entry-ops.ts`; checker `emu/crud-rules-flow.js`; rule text `pickup-cleanup.md`; four test files.
- Done: typecheck, build, 16 recovery test files green before the last small edits, 12/12 of the last mutation list, pre3 + affected checkers green, history text written (placeholders `@LABS@`, `@MUT@` in `docs/HISTORY.md` still to be filled).
- Still to do before the commit: labs `labs952.sh a952-sb supabase` and `labs952.sh a952-fb firebase` (≈1 h each) · the 16 recovery test files again · `$Q/mutall952.json` (72 mutations) · `emu/crud-rules-flow` + 5 emulator checkers with Java 25 · `static-checker-contracts.test.ts` · lint, `strip-comments.js --check`, typecheck · `TREE=mt bash $Q/related.sh a952 7fdc582` · commit with `git add -u`, push, watch CI.

'''
i=s.find('**In work: A952'); 
if i>=0: s=s[:i]+s[s.index(mark):]
s=s.replace(mark,new+mark); open(p,'w',encoding='utf-8').write(s)
