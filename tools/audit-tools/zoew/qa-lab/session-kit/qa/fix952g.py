S='/tmp/claude-0/s/055719161725/scratchpad'
p=S+'/pr510/tools/audit-tools/zoew/tests/pickup-reopen-delete-race.test.ts'; s=open(p,encoding='utf-8').read()
a="it('control ៖ the rollback is refused, then a Reset clears the day ➜"
assert s.count(a)==1
s=s.replace(a,"""it('the same with a journal entry that carries no plan (older protocol) ➜ it waits as well, then restores the keys', async () => {
    const landTrash = await reopenDuringDelete({ refuseRollback: true });
    const [entry] = pickup.readPickupJournal(), slot = pickup.PICKUP_JOURNAL_V2_PREFIX + entry.id;
    const stored = JSON.parse(appLocalStore.getItem(slot)!);
    expect([entry.outcome, stored.closePlan?.desiredClosed], 'លក្ខខណ្ឌមុន').toEqual(['not-applied', false]);
    delete stored.closePlan;
    appLocalStore.setItem(slot, JSON.stringify(stored));
    await resumeNow();
    expect(pickup.readPickupJournal().map((e) => [e.hold, e.closePlan])).toEqual([['recovery-pending', undefined]]);
    landTrash();
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expectKeysKept();
});

"""+a)
open(p,'w',encoding='utf-8').write(s)
