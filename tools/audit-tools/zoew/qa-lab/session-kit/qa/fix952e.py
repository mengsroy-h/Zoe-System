S='/tmp/claude-0/s/055719161725/scratchpad'
def edit(p,pairs):
    s=open(p,encoding='utf-8').read()
    for a,b in pairs:
        assert s.count(a)==1,(s.count(a),a[:120]); s=s.replace(a,b)
    open(p,'w',encoding='utf-8').write(s)
edit(S+'/pr510/ZoeW/src/domain/pickup.ts',[("""!await dropEndedCollected(stored, stored.closePlan.targets.filter((target) => target.closed
                    && ended.includes(target.key) && !held.includes(target.key) && !counted(target.key)), resumeIsCurrent)) return;
""","""!await dropEndedCollected(stored,
                    stored.closePlan.targets.filter((target) => ended.includes(target.key) && !held.includes(target.key) && !counted(target.key)), resumeIsCurrent)) return;
""")])
edit(S+'/pr510/tools/audit-tools/zoew/tests/pickup-reopen-delete-race.test.ts',[("""it('A954 ៖ a close known to have landed and counted, its money write lost ·""","""it('A954 control ៖ the trash copy never appears ➜ past the bound the journal retires with one report, the money is left alone', async () => {
    const capture = captureSpy();
    await changeLandsKnown(false, [MIRROR + '/']);
    deleteRowLeavingGap(ID, 'delete');
    await resumeNow();
    expect(journalHoldList()).toEqual(['recovery-pending']);
    vi.setSystemTime(new Date(NOW + BOUND + MIN));
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([[], CODES]);
    expect(dataReports(capture)).toHaveLength(1);
});

it('A954 control ៖ a settled close whose count write was refused · its counted neighbour is inside another device\\'s Remove ➜ no wait for the neighbour, the owed parcel is counted', async () => {
    seedItem(ID, CODES, [CODES[0]]);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.txGate = (path: string) => (path === HISTORY + '/' + ID ? new Promise<void>(() => {}) : null);
    void toggleCloseStatus(ID);
    await sleep(40);
    firebaseState.authGeneration++;
    removeBarcodeElsewhere(CODES[2]);
    closeElsewhere(CODES[1], false);
    lab.txGate = (path: string) => (path === PICKUP + '/' + DAY ? Promise.reject(new Error('network')) : null);
    await resumeNow();
    expect(pickup.readPickupJournal().map((e: any) => [e.transitionKnown, e.outcome]), 'លក្ខខណ្ឌមុន').toEqual([[true, 'settled']]);
    lab.txGate = null;
    editRow((row) => { row.barcodes = row.barcodes.filter((b: any) => b.code !== CODES[0]); });
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(CODES[0], CODES[1]));
});

it('A954 ៖ a close known to have landed and counted, its money write lost ·""")])
