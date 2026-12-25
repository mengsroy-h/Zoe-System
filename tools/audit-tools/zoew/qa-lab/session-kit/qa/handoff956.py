import re
S='/tmp/claude-0/s/055719161725/scratchpad'; p=S+'/HANDOFF.md'; s=open(p,encoding='utf-8').read()
def sub(pat,new):
    global s
    n=len(re.findall(pat,s,re.M)); assert n==1,(n,pat); s=re.sub(pat,lambda m:new,s,count=1,flags=re.M)
sub(r'^\| PR 510 head \(`claude/qa-second-pass`\) \|.*$','| PR 510 head (`claude/qa-second-pass`) | `7fdc582` — ZoeW **2.50.301**, cache **`zoew-v565`**, findings **A858–A951**; **A952–A956 are coded, tested and written down** but not committed yet (`session-kit/wip.patch` = code, tests, rules, history text), next free id **A957** |')
a=s.index('**In work: A952 · A953 · A954 (coded, last checks running)**'); b=s.index('### What remains, in this order\n')
s=s[:a]+'''**In work: A952–A956 (coded and tested, last checks running, commit comes next)**

- A952 = unfinished close/reopen journal whose parcels moved on (purged, restored, closed again elsewhere, Reset) ➜ note for ever, missing «យករួច», wrong collected money. A953 = another phone cannot close a parcel whose «បើកវិញ» on phone A is unfinished. A954 = a known-landed close/reopen recovered inside another device's Delete gap retired without its key or its money ➜ now waits. A955 = a signed-out device with a wrong or old Config had no way to Config ➜ button in the sign-in window. A956 = text below 4.5:1 in the light theme (75 weak places in 30 looks) ➜ light tokens re-declared in the `:root` of `theme-dark.css`, overrides in `react-root.css` (`app.css` is locked and untouched).
- Labs on the final money code: `closestuck` 68/68 and `closetwo` 216/216 on **both** backends; `wrongconfig` 170/170 on five Chromium devices (iPhone rows only through Actions, not run yet); `lightlook`, `contrast`, `contrastbar` after A956: only «មិនគាំទ្រ» (a feature the device lacks) and the faded closed row stay below 4.5.
- Mutations: A952–A954 96/96, A955 7/7, A956 20/20.
- Still to do before the commit: affected checkers (`pre3.sh`), six emulator checks (`emu25.sh`, log `$Q/emu25-a952.log`), `TREE=mt bash $Q/related.sh a956 7fdc582` · then commit with `git add -u`, push, watch CI.

'''+s[b:]
open(p,'w',encoding='utf-8').write(s)
