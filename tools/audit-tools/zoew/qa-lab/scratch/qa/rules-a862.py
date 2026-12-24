def sub(p,pairs):
    s=open(p,encoding='utf-8').read()
    for a,b in pairs:
        assert s.count(a)==1,(p,a[:140],s.count(a))
        s=s.replace(a,b)
    open(p,'w',encoding='utf-8').write(s)
sub('docs/HISTORY.md',[("(បន្ទាប់ពី ~៧៥ វិនាទី reload ម្តងដោយមិនលុប)","(បន្ទាប់ពី ៧៣ វិនាទី reload ម្តងដោយមិនលុប)")])
sub('.claude/rules/money.md',[
 ('"No data" needs a fresh view: `emptyViewMessage(pathKeys, emptyText)` (from `dbListenerViewIsStale()`) covers 5 screens · 5 exports ·',
  '"No data" and "not found" need a fresh view: `emptyViewMessage(pathKeys, emptyText)` (from `dbListenerViewIsStale()`; before the account is open — `isDatabaseInitialized` false, no listener attached — nothing is measurable) covers the list, statistics, report and trash screens · 5 exports · «🔎 មើលលេខ» and the Locker scan (same test) ·'),
 ('incompleteness enters the signature | `empty-state-truth-test` |','incompleteness enters the signature · a list emptied by its search or filter says so, never "no parcels yet" | `empty-state-truth-test` · `connection-state-fuzz-test` · `tools/audit-tools/zoew/tests/scan-before-account.test.tsx` |'),
])
sub('.claude/rules/ui.md',[
 ('⛔ never a scan of shop A saved into shop B (another tab saved shop B\'s Config) ·',
  '⛔ never a scan of shop A saved into shop B (another tab saved shop B\'s Config) · a dialog opened while the sign-in is still being restored (`early`) joins the first account that arrives, once ⛔ no second account, other database or sign-in after a "no account" answer; the shop turns out to use the scan queue ➜ the code goes there ·'),
 ('`tools/audit-tools/zoew/tests/shop-bound-ui-refresh.test.ts` |','`tools/audit-tools/zoew/tests/shop-bound-ui-refresh.test.ts` · `tools/audit-tools/zoew/tests/scan-before-account.test.tsx` |'),
])
sub('.claude/rules/network.md',[
 ('runs only while the tab is visible ⛔ never from a hidden tab (it waits for `visibilitychange`) |',
  'runs only while the tab is visible ⛔ never from a hidden tab (it waits for `visibilitychange`), and only when that storage itself is silent (row «Sign-in on a device») |'),
])
s=open('.claude/rules/network.md',encoding='utf-8').read()
lines=s.split('\n')
k=next(i for i,l in enumerate(lines) if l.startswith('| **Stale callbacks** |'))
row=("| **Sign-in on a device** | Every tab of the origin shares one stored sign-in. Firebase «ចងចាំ» keeps the persistence the SDK chose at start (`setPersistence()` of `firebase-auth-owner.ts` then does nothing); unticked ➜ `browserSessionPersistence` with a tab mark (`LOGIN_TAB_ONLY_KEY`); ticked again in such a tab ➜ `indexedDBLocalPersistence` after a write trial (`askAuthStorage()`), else `browserLocalPersistence` ⛔ never `browserLocalPersistence` while IndexedDB works: the next tab's SDK moves the user into IndexedDB and the first tab signs out · no first auth answer within `AUTH_SLOW_START_MS` ➜ ask the storage (`authStorageAnswers()`, ≤ `AUTH_STORAGE_CEILING_MS`): an answer means a slow server ➜ keep waiting, tell the user (`showLiveToast('start')`), at the very end one reload that deletes nothing; silence ➜ the recovery that deletes the storage, each step under a ceiling ⛔ never delete a stored sign-in because the line is slow · another tab's sign-out ends this tab's session but not the remembered login (`closeLocalSession()`: an expired session keeps it); an explicit sign-out or «ភ្លេច PIN» forgets it **before** noting the logout intent (the other tab fills its form at that event) | `tools/audit-tools/zoew/tests/two-tabs-login-browser.test.ts` · `tools/audit-tools/zoew/tests/two-tabs-signout-memory.test.tsx` · `tools/audit-tools/zoew/tests/auth-flow-race.test.ts` · `sdk-surface` |")
lines.insert(k+1,row)
open('.claude/rules/network.md','w',encoding='utf-8').write('\n'.join(lines))
sub('.claude/rules/scanning.md',[
 ('the queue is device storage per shop + account (`SCAN_QUEUE_KEY` v2, ≤ `SCAN_QUEUE_OWNERS_MAX` owners) ⛔ never shown, looked up or imported for another shop or account ·',
  'the queue is device storage per shop + account (`SCAN_QUEUE_KEY` v2, ≤ `SCAN_QUEUE_OWNERS_MAX` owners) ⛔ never shown, looked up or imported for another shop or account · two tabs share it: a save may drop only codes this tab stored before and keeps every code another tab added (`persistScanQueue()`), beyond `SCAN_QUEUE_MAX` too ·'),
])
