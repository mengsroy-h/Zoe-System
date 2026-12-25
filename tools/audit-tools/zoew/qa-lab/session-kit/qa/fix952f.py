S='/tmp/claude-0/s/055719161725/scratchpad'
def edit(p,pairs):
    s=open(p,encoding='utf-8').read()
    for a,b in pairs:
        assert s.count(a)==1,(s.count(a),a[:120]); s=s.replace(a,b)
    open(p,'w',encoding='utf-8').write(s)
edit(S+'/pr510/ZoeW/src/domain/pickup.ts',[("landed = entry.closePlan !== undefined && entry.outcome === undefined;","landed = entry.outcome === undefined;")])
edit(S+'/pr510/tools/audit-tools/zoew/tests/pickup-reopen-delete-race.test.ts',[("""it('A954 control ៖ a settled close whose count write was refused ·""","""it('A954 control ៖ a close the server refused (nothing admitted) · the row is inside another device\\'s Delete ➜ nothing owed, no wait', async () => {
    await closeThenPageDies(CODES[0]);
    const [entry] = pickup.readPickupJournal();
    expect([entry.allowedAddKeys, pickup.patchPickupJournalEntry(entry.id, { transitionKnown: true, outcome: 'not-applied' })], 'លក្ខខណ្ឌមុន').toEqual([[], true]);
    deleteRowLeavingGap(ID, 'delete');
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
});

it('A954 control ៖ a settled close whose count write was refused ·""")])
