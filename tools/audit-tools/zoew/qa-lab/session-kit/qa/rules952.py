S='/tmp/claude-0/s/055719161725/scratchpad/pr510/'
p=S+'.claude/rules/pickup-cleanup.md'; s=open(p,encoding='utf-8').read()
def one(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:160]); s=s.replace(a,b)
one("""- Before business effects, reject a new valid desired-close plan whose OPEN target is already in captured pickup membership.
  Report Sync/Refresh and remove only its owned, current, prepared entry. Preserve unchanged closed siblings, reopen and clean
  retries; this admission gate does not establish safety for already-issued packets or no-plan legacy live compatibility.
""","""- A new desired-close plan whose OPEN target is already in captured pickup membership (another device's reopen landed without its count) first
  drops that key: the server lists, read after the captured day, must hold the barcode open; one day write compares `pickupRevision`; the day is
  captured again (`prepare()` · `closing` keys; an ordinary close reads no whole list). Still a member (closed on the server · lists unreadable · write refused) ➜ reject the plan before
  business effects, report Sync/Refresh and remove only its owned, current, prepared entry. Preserve unchanged closed siblings, reopen and clean
  retries; this admission gate does not establish safety for already-issued packets or no-plan legacy live compatibility.
""")
one("""additions or set transition permission. Legacy, partial, claimed, reset-changed or drifting evidence remains HOLD.
""","""additions or set transition permission. Legacy, partial, claimed, reset-changed or drifting evidence never takes this path.
""")
a=s.index("  reopen, malformed/legacy plan or previously admitted changing target supplies no such cancellation proof. Three exceptions (owner")
b=s.index("  The live rollback of a refused close/reopen takes its revision fence only after")
s=s[:a]+"""  reopen, malformed/legacy plan or previously admitted changing target supplies no such cancellation proof. Two exceptions (owner
  decisions). First: a fresh recovery replay of a valid close plan that meets a basis conflict, while a changing target is still at its
  exact plan basis (prior receipt included), no barcode carries this intent's receipt and no changing target holds an admitted key, proves the
  atomic history CAS never landed ➜ the entry retires with no history or pickup write once the collected mirror of each changing target now open answers `true` (A745) (`pickupClosePlanNeverLanded()`);
  a plan whose targets all keep their basis stays replayable (a network failure never retires it).
- Second, in recovery when no complete own receipt group and no replay settles a valid close or reopen plan (`transitionKnown` not true; a close whose changing targets hold no admitted
  key) and its own row is not in the plan's `before` state: every changing target is settled by itself from what the server holds (`pickupPlanSettled()`; owner decisions A625 · A740 · A742).
  - Each one is either ended (`pickupEndedKeys()`: found nowhere **and** `zoew_barcode_registry/<key>` null, or found once with a later birth ⛔ never "found nowhere" alone, a Delete gap looks the same)
    or rests once in its planned lifecycle (`pickupTargetsAtRest()`: same birth · same `scanDate`, unclaimed, in a history row, a `delete` · `remove` · `returned` copy or a closed `pickup` copy, without
    `clearClaim`, restore marker or live operation).
  - One sound receipt of the intent proves its whole CAS landed (a row changes in one CAS); an unsound one, or one that names another number of changes, keeps holding.
  - Open ➜ its present key and its collected leaf go. Closed with a sound receipt of this Reset epoch, or a key the reopen had captured ➜ its missing key is written with a compare on `pickupRevision`. Closed, counted under its
    own phone and without receipt (a restore drops it) ➜ nothing. Ended ➜ nothing is counted from memory; only a reopen proven to have landed drops the leaf of a captured key that is gone (`dropEndedCollected()`). After a Reset ➜ no pickup write.
  - The verdict is one journal write (`transitionKnown`, the admitted keys, `outcome: 'settled'` when no receipt proved the landing) before any effect ⛔ never the admitted keys alone: a refused day write must find a verdict to resume.
  - Keep holding: two copies · another day · an earlier birth · a claim · a closed target neither proven nor counted · a key under another phone · a day record malformed or in contradiction with itself · a `pickupRevision` that moved
    since the capture (`tools/audit-tools/zoew/tests/pickup-reopen-delete-race.test.ts` · `pickup-close-plan.test.ts`). Any other shape stays HOLD.
"""+s[b:].replace("  The live rollback of a refused close/reopen takes its revision fence only after","- The live rollback of a refused close/reopen takes its revision fence only after",1)
one("""A `not-applied` intent whose recovery finds a key it may re-add (in `allowedAddKeys`, absent from the
  day) in neither history nor trash holds""","""A `not-applied` intent, or a close/reopen known to have landed whose day write is not confirmed, that finds a key it may add (in `allowedAddKeys`, absent from the
  day, its target not ended) in neither history nor trash holds""")
one("""mirror answers, then it retires; a Reset adds nothing. A target owes nothing only when its lifecycle ended: found nowhere **and** `zoew_barcode_registry/<key>` null, or found once with a later birth ⛔ never "found nowhere" alone. Two copies,
  a busy row,""","""mirror answers, then it retires; a Reset adds nothing. An ended target (`pickupEndedKeys()`) owes nothing. Two copies,
  a busy row,""")
open(p,'w',encoding='utf-8').write(s)
