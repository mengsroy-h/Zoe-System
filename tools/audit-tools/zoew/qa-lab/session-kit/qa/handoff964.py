S='/tmp/claude-0/s/055719161725/scratchpad/'; p=S+'HANDOFF.md'; s=open(p,encoding='utf-8').read()
def one(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:90]); s=s.replace(a,b)
i=s.index("| PR 510 head (`claude/qa-second-pass`) |"); j=s.index("\n",i)
s=s[:i]+"| PR 510 head (`claude/qa-second-pass`) | `ec53c7c` or newer (read it with `git log -3 origin/claude/qa-second-pass`) — ZoeW **2.50.301**, cache **`zoew-v565`**, findings **A858–A964**; next free id **A965**. `session-kit/wip.patch` holds whatever is not committed |"+s[j:]
i=s.index("| CI | `f4a95a3`: all four workflows green"); j=s.index("\n",i)
s=s[:i]+"| CI | `90ba8f3`: all four workflows green (Audit `51821351131`); `ec53c7c`: Audit `51828347347`, F03 `51828347477`, Registration `51828347464`, Android build `51828347392`. `affected.py` does not run `emu/` checkers: run `emu/crud-rules-flow` and `static-checker-contracts.test.ts` by hand after every change of `domain/pickup.ts`. A new test file needs a line in `tools/audit-tools/repository-file-coverage.json` and in the index of `docs/HISTORY.md` |"+s[j:]
one("### What remains, in this order\n","""**A961–A964 are finished and pushed.**
- A961: the APK's «🔔» said «✅ on» while the phone blocked the app's notifications ➜ `DeviceInfoPlugin.notifications()` (Java: a new APK must be installed); proven on real Android 10–16 through Actions (`notif-emu.sh`).
- A962/A963: first column of the parcel list (head «ល.រ» and wide 3–4-digit numbers broke into two lines). Sizes are registered lengths at `:root` (⛔ never `vw` on the rows: a keyboard resize then restyles every row; `perf-check` caught it). Safari cuts a table cell to whole pixels ➜ limits a little lower and the guard uses whole-pixel cells. Lab `firstcol.mjs` (all engines), `LAB_BARS=1` = classic scroll bars.
- A964: the wrapped line of «ចងចាំពាក្យសម្ងាត់…» was centred. Lab `wrapcentre.mjs` (172 looks): only place.
- Tests that depended on machine speed: `history-reading-place-browser`, `chrome-autohide-intent` (virtual clock), `pickup-reopen-delete-race` (counts timer turns), `second-tap-browser` (waits in the page's clock). Tool: `python3 $Q/freeze.py <tree> <pause ms> <every ms> <test files…>` stops all processes of its own Vitest run again and again; `$Q/changed-tests.txt` = the 132 changed test files; last round 4838 green.
- Actions round k (48 jobs) and l (35 jobs, run `51828346643`): `$S/labwf/round-{k,l}.txt`. Open question: `hidden firefox supabase` once missed the message of a closed parcel (locally never) ➜ round l repeats it with notes.
- Android WebView 109/113 + Play services restart kills the app's process («dependency died»): not ZoeW, in HISTORY part 2.

### What remains, in this order
""")
i=s.index("1. Read CI of the head. Tick the CI line"); j=s.index("4. QA areas not finished:",i)
s=s[:i]+"""1. Read CI of the head and round l. Update the PR text (A933–A964 are missing there; `$S/pr-body-current.md`, `gh api -X PATCH repos/mengsroy-h/zoe-system/pulls/510 --input <json>`).
2. Read the checkers and tests of the PR diff once more as if wrong (171 files; list with `git diff --stat origin/main...HEAD -- tools/audit-tools`).
3. More storm seeds on both backends, storm 701 again on the final build. The former «owner decision» candidates are all measured: what stays is named in section 6 and in the final report.
"""+s[j:]
open(p,'w',encoding='utf-8').write(s)
