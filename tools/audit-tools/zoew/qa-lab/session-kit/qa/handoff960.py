S='/tmp/claude-0/s/055719161725/scratchpad'
p=S+'/HANDOFF.md'; s=open(p,encoding='utf-8').read()
import re
def sub(a,b):
    global s
    assert s.count(a)==1,(a[:90],s.count(a)); s=s.replace(a,b)
i=s.index('| PR 510 head (`claude/qa-second-pass`) |'); j=s.index('\n',i)
s=s[:i]+'| PR 510 head (`claude/qa-second-pass`) | the commit «A957–A960» on top of `f4a95a3` (read it with `git log -3 origin/claude/qa-second-pass`) — ZoeW **2.50.301**, cache **`zoew-v565`**, findings **A858–A960**; next free id **A961**. `session-kit/wip.patch` holds whatever is not committed |'+s[j:]
i=s.index('| CI | `f4a95a3`'); j=s.index('\n',i)
s=s[:i]+'| CI | `f4a95a3`: all four workflows green (Audit `51791048513`). `affected.py` does not run `emu/` checkers: run `emu/crud-rules-flow` and `static-checker-contracts.test.ts` by hand after every change of `domain/pickup.ts`. A new test file needs a line in `tools/audit-tools/repository-file-coverage.json` and in the index of `docs/HISTORY.md` |'+s[j:]
i=s.index('**A957 + A958 are coded** (candidate 9).'); j=s.index('### What remains, in this order')
s=s[:i]+'''**A957–A960 are finished** (candidates 9, 12, 14 and one found on the way).
- A957/A958: a price change (or one cut in the middle) blanked all ten front totals on every phone ➜ a row in an unfinished v2 price operation counts with its own value (`priceValueUnproven()`); the parcel-count guard skipped each day with an edited price. Lab `pricecut.mjs`: 13/13 and 24/24 on both backends. Another account still cannot finish or unlock that one parcel (database rule; no rule changes in this PR) ➜ name it in the final report.
- A959: a session ended by another tab or by the server said nothing on a Firebase shop and two contradictory things for an expired or closed Supabase shop ➜ `closeOpenSession()` ➜ `explainSessionEnd()` in `features/session.ts`, once. Lab `whyout.mjs` firebase 11/11, supabase 23/23. Residual: a Firebase account closed before the page starts gives no message (the next sign-in does).
- A960: messages that came while the page was hidden were gone unread after 3 s ➜ `toastsUnseen()` in `ui/toast.ts`; news about the connection of this moment (`momentary`) never waits. Lab `hidden.mjs` 14/14 on both backends.

'''+s[j:]
open(p,'w',encoding='utf-8').write(s)
