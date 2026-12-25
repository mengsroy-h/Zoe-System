# refresh of section 1 of the hand-over after A965-A969 (run once)
p='/tmp/claude-0/s/055719161725/scratchpad/HANDOFF.md'
s=open(p,encoding='utf-8').read()
def r(a,b):
    global s
    assert s.count(a)==1,(a[:80],s.count(a)); s=s.replace(a,b)
r("| PR 510 head (`claude/qa-second-pass`) | `ec53c7c` or newer (read it with `git log -3 origin/claude/qa-second-pass`) — ZoeW **2.50.301**, cache **`zoew-v565`**, findings **A858–A964**; next free id **A965**. `session-kit/wip.patch` holds whatever is not committed |",
  "| PR 510 head (`claude/qa-second-pass`) | read it with `git log -3 origin/claude/qa-second-pass` (`ec53c7c` = A964; the commit after it = A965–A969) — ZoeW **2.50.301**, cache **`zoew-v565`**, findings **A858–A969**; next free id **A970**. `session-kit/wip.patch` holds whatever is not committed |")
r("`90ba8f3`: all four workflows green (Audit `51821351131`); `ec53c7c`: Audit `51828347347`, F03 `51828347477`, Registration `51828347464`, Android build `51828347392`.",
  "`ec53c7c`: all four workflows green (Audit `51828347347`).")
a="- Actions round k (48 jobs) and l (35 jobs, run `51828346643`): `$S/labwf/round-{k,l}.txt`. Open question: `hidden firefox supabase` once missed the message of a closed parcel (locally never) ➜ round l repeats it with notes.\n"
r(a,"""- Actions round k (48 jobs) and l (35 jobs, run `51828346643`): `$S/labwf/round-{k,l}.txt`; both read completely, no app fault left (the red rows were lab artefacts, fixed). Next = round m (list in `$S/labwf/round-m.txt`).

**A965–A969 are finished** (found by the lab `restday.mjs`: a phone switched off at the n-th write of an action, rested 3 days, opened again).
- A965: a journal row past its proof locked the whole device until the owner's PIN way out. Now `domain/unproven-write.ts` `unprovenWriteOwner()` names the record that decides the work instead (cleanup, purge, scan, price, restore, clear, collected, evidence, sweep, rate) ➜ the row is removed, **never replayed**; no owner ➜ HOLD as before (manual stats, whole history rows of old paths, unknown shapes, other shop, hash mismatch, contradicting receipt). Firebase scans: `scanNeverSent()` (journal proof, needs Web Locks and a server clock). Lost exchange rate ➜ `reportUnsavedRate()`.
- A966: on a really locked device every action that must write says why and the way out before it starts (`services/write-lock.ts`), scanned parcels stay in «📥».
- A967: an interrupted deduction whose ledger tokens rolled out of the ring of 12 was never finished ➜ `ledgerReceiptsStand()` (keyed receipts in `ded` prove absence).
- A968: Firebase, a newer write overtook the second recovery round ➜ `verified()` waits until no round is left.
- A969: after opening again the person read «don't scan again» and a moment later «not saved, try again» ➜ only the end of a scan recovery pass speaks; a pass with a scan to judge first waits (≤ 15 s) for the native recovery round.
- These refine the owner's earlier decisions A546 (C04), A842/A847 and A606/A647 ➜ name them in the final report.
- Labs: `restday.mjs` (`LAB_OPS=close,reopen,remove,removeclosed,scan,price,priceclosed,delete,restore,forgood,clear,rate,twohours,start` or `burst`; `LAB_N`, `LAB_HOW=down|lost`, `LAB_DAYS`, `LAB_LOCKED=1`, `LAB_BUSY=1|plain|scans`, `LAB_TOLD=<s>`), `exits.mjs` (`LAB_ONLY=blocked,evidence,stuckprice,bell,crash,zto`), `seldom.mjs`. Results after the fix: Supabase 172/0, Firebase 192/0, `burst` 3/0, locked Firebase 30/0.
- Mutations: `$Q/mut965/*.json` with `bash $Q/mutqueue.sh <name>…`: 183/183 caught.
""")
open(p,'w',encoding='utf-8').write(s)
