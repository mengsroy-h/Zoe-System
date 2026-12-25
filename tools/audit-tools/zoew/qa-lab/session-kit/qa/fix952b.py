S='/tmp/claude-0/s/055719161725/scratchpad'
p=S+'/pr510/ZoeW/src/domain/pickup.ts'; s=open(p,encoding='utf-8').read()
def one(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:120]); s=s.replace(a,b)
one("const owed = resetChanged ? [] : pickupClosedReceiptKeys(","const owed = pickupClosedReceiptKeys(")
one("(stored.outcome === 'not-applied' || stored.closePlan !== undefined && stored.pickupDone !== true)\n","(stored.outcome === 'not-applied' || stored.closePlan !== undefined)\n")
one("""                const itemId = pickupJournalItemId(stored.item);
                const groups: any[] = settled && !stored.closePlan.desiredClosed
""","""                const itemId = pickupJournalItemId(stored.item);
                const held = itemId ? pickupCollectedKeys(itemId, stored.keys, truth.history, truth.trash, !transitionUnknown) : [];
                const groups: any[] = settled && !stored.closePlan.desiredClosed
""")
one("""                    : [[itemId, itemId ? pickupCollectedKeys(itemId, stored.keys, truth.history, truth.trash, !transitionUnknown) : []]];
""","""                    : [[itemId, held]];
""")
one("""stored.closePlan.targets.filter((target) => target.closed
                    && ended.includes(target.key) && stored.allowedAddKeys.includes(target.key) && !counted(target.key) && !marks.some((mark) => mark.key === target.key)), resumeIsCurrent)) return;
""","""stored.closePlan.targets.filter((target) => target.closed
                    && ended.includes(target.key) && !held.includes(target.key) && !counted(target.key)), resumeIsCurrent)) return;
""")
open(p,'w',encoding='utf-8').write(s)
p=S+'/pr510/tools/audit-tools/zoew/tests/pickup-reopen-delete-race.test.ts'; s=open(p,encoding='utf-8').read()
one("""its key is still on the way ➜ key and money of that parcel stay, the rest goes', async () => {
    await changeLandsKnown(false, [MIRROR + '/']);
    closeElsewhere(CODES[1], false);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([keysOf(CODES[1]), [CODES[1]]]);
""","""its key is still on the way ➜ the money of that parcel stays, its key is left to that device', async () => {
    await changeLandsKnown(false, [MIRROR + '/']);
    closeElsewhere(CODES[1], false);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([[], [CODES[1]]]);
""")
open(p,'w',encoding='utf-8').write(s)
