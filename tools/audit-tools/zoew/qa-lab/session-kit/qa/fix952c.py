S='/tmp/claude-0/s/055719161725/scratchpad'
p=S+'/pr510/tools/audit-tools/zoew/tests/pickup-reopen-delete-race.test.ts'; s=open(p,encoding='utf-8').read()
def one(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:120]); s=s.replace(a,b)
one("""it('A954 ៖ a reopen known to have landed, its money write lost · the recovery reads inside another device\\'s Delete ➜ it waits for the trash copy, then the money of the reopened parcels goes', async () => {
    await changeLandsKnown(false, [MIRROR + '/']);
    const landTrash = deleteRowLeavingGap(ID, 'delete');
""","""it.each<[string, () => Promise<void>]>([
    ['counted when it began', async () => {}],
    ['picked up before a Reset', () => resetPickupDay()]
])('A954 ៖ a reopen known to have landed, its money write lost (parcels %s) · the recovery reads inside another device\\'s Delete ➜ it waits for the trash copy, then the money of the reopened parcels goes', async (_name, before) => {
    await changeLandsKnown(false, [MIRROR + '/'], before);
    const landTrash = deleteRowLeavingGap(ID, 'delete');
""")
one("""it('A954 ៖ a close known to have landed, its count was never written · the recovery reads inside""","""it('A954 ៖ a close known to have landed and counted, its money write lost · the recovery reads inside another device\\'s Delete ➜ it waits for the trash copy, then the money of the parcels is there', async () => {
    await changeLandsKnown(true, [MIRROR + '/']);
    expect([pickupKeys(), mirrorKeys()], 'លក្ខខណ្ឌមុន ៖ រាប់រួច គ្មានលុយ').toEqual([KEYS, []]);
    const landTrash = deleteRowLeavingGap(ID, 'delete');
    await resumeNow();
    expect(journalHoldList(), 'ចន្លោះ Delete ➜ រង់ចាំ').toEqual(['recovery-pending']);
    landTrash();
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([KEYS, CODES]);
});

it('A954 ៖ a close known to have landed, its count was never written · the recovery reads inside""")
one("""    expect(pickup.readPickupJournal().map((e) => [e.transitionKnown, e.pickupDone === true]), 'លក្ខខណ្ឌមុន ៖ ដឹងថាចុះ').toEqual([[true, !closing]]);
""","""    expect(pickup.readPickupJournal().map((e) => [e.transitionKnown, e.pickupDone === true]), 'លក្ខខណ្ឌមុន ៖ ដឹងថាចុះ').toEqual([[true, !hang.includes(PICKUP + '/')]]);
""")
open(p,'w',encoding='utf-8').write(s)
