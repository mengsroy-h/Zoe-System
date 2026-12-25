import re
S='/tmp/claude-0/s/055719161725/scratchpad'; p=S+'/HANDOFF.md'; s=open(p,encoding='utf-8').read()
def sub(pat,new):
    global s
    n=len(re.findall(pat,s,re.M)); assert n==1,(n,pat); s=re.sub(pat,lambda m:new,s,count=1,flags=re.M)
sub(r'^\| PR 510 head \(`claude/qa-second-pass`\) \|.*$','| PR 510 head (`claude/qa-second-pass`) | `7fdc582` — ZoeW **2.50.301**, cache **`zoew-v565`**, findings **A858–A951**; **A952 · A953 are being worked on** (draft in `session-kit/wip.patch`, tests still red), next free id **A954** |')
sub(r'^\| CI \|.*$','| CI | `7fdc582`: everything green except `run-all.sh` 1/5 and 2/5 (3/5 was still running). One cause, a checker only: the sandbox of `emu/crud-rules-flow.js` lacks the constant `NATIVE_RECEIPT_RETENTION_MS` (used by `pickupRestoreCannotLand()` since A951); 2/5 is the test that runs the same preflight (`static-checker-contracts.test.ts` «crud checker …»). Fix = add `optionalConst(src, \'NATIVE_RECEIPT_RETENTION_MS\', …)` to the sandbox source and commit it with A952. `affected.py` does not run `emu/` checkers: run `emu/crud-rules-flow` by hand after every change of `domain/pickup.ts` |')
mark='### What remains, in this order\n'; assert s.count(mark)==1
new='''**In work: A952 · A953 (third session, not finished)**

- Labs: `closestuck.mjs` (one parcel) and `closetwo.mjs` (rows with two parcels). Measured on `7fdc582`: phone A closes a row, its line dies, phone B then removes, reopens or deletes for good ONE parcel ➜ note «⏳ ការផ្ទៀងទិន្នន័យ» for ever; when the close had landed (answer lost) the parcel that stays closed is missing from «យករួច» for ever. A953: phone B cannot close a parcel while phone A's «បើកវិញ» is unfinished (its old key is still counted).
- **A952 design (decided).** `settlePickupPlan()` in `domain/pickup.ts` settles each changed parcel by itself, for close and reopen: *ended* (nowhere and registry null, or one holder with a later birth) ➜ nothing owed · open ➜ key deleted if present · closed and key present ➜ nothing owed · closed, key absent ➜ added only with a sound closed receipt of this Reset epoch (own or foreign) · after a Reset nothing is owed. Every day write compares the revision. Money mirror follows from the server rows. An ended parcel of a reopen: key present ➜ leave key and money as they are (nobody can prove whether it was closed again).
- **Still to do in the draft:** 35 older expectations are red. Most are HOLDs on states that daily use can reach (close cut, another phone closes the parcel, the clean-up moves it to the bin; Reset; a restored parcel has no receipt because `restore.ts` deletes it; a sibling reopened later) ➜ change them to «retires without any write». Keep these holding by checks in the settle step: day maps malformed or its own numbers disagree (`wrong-count`, `wrong-phone-count`) · key present with another phone (`wrong-phone`) · day revision moved since the context was read · a closed parcel with a contradictory receipt, or without a receipt and not restored since (`receipt-missing/epoch/birth/scope`) · copies, claims, busy rows, an EARLIER birth. The path `pickupForeignClose*` stays as it is.
- **A953 design (decided).** Close only, before `startClose()`: a captured key of a parcel that is open in the row ➜ read the server rows, delete those stale keys with `commitPickupMarks(…, compareRevision = true)` and the captured context without `intent`, capture again, go on. Not provable ➜ today's refusal message stays.
- After that: mutations, `affected.py` + `pre3.sh`, `emu/crud-rules-flow`, build, both labs on both backends, emulator list, `related.sh`, docs (HISTORY, `.claude/rules/pickup-cleanup.md` lines about the admission gate and «Three exceptions»), commit, push.

'''
i=s.find('**In work: A952'); 
if i>=0: s=s[:i]+s[s.index(mark):]
s=s.replace(mark,new+mark); open(p,'w',encoding='utf-8').write(s)
