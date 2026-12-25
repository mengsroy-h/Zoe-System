S='/tmp/claude-0/s/055719161725/scratchpad'
p=S+'/pr510/tools/audit-tools/zoew/tests/pickup-reopen-delete-race.test.ts'; s=open(p,encoding='utf-8').read()
def one(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:120]); s=s.replace(a,b)
one("""async function changeLandsKnown(closing: boolean, hang: string[]) {
    seedItem(ID, CODES, closing ? [] : CODES);
    await pickup.capturePickupContext(DAY);
""","""async function changeLandsKnown(closing: boolean, hang: string[], before: () => Promise<void> = async () => {}) {
    seedItem(ID, CODES, closing ? [] : CODES);
    await before();
    await pickup.capturePickupContext(DAY);
""")
one("""    ['closes one again, its key is still on the way', () => closeElsewhere(CODES[0], false), [CODES[0]]],
""","""    ['closes one again, its key is still on the way', () => closeElsewhere(CODES[0], false), [CODES[0]]],
    ['closes one again, its key and its money are still on the way', () => { closeElsewhere(CODES[0], false); dropMoney(CODES[0]); }, [CODES[0]]],
""")
one("""const keysOf = (...codes: string[]) => codes.map(key).sort();
""","""const keysOf = (...codes: string[]) => codes.map(key).sort();
const dropMoney = (code: string) => Object.keys(getAt(MIRROR) || {}).forEach((day) => setAt(MIRROR + '/' + day + '/' + key(code), null));
""")
one("""it('A954 ៖ a close known to have landed, its count was never written · the recovery reads inside""","""it('A952 ៖ parcels picked up before a Reset, then reopened (known to have landed, its money write lost) and deleted for good ➜ their collected money goes', async () => {
    await changeLandsKnown(false, [MIRROR + '/'], resetPickupDay);
    expect([pickupKeys(), mirrorKeys(), pickup.readPickupJournal()[0].allowedAddKeys], 'លក្ខខណ្ឌមុន ៖ មិនរាប់ពេលចាប់ផ្តើម').toEqual([[], CODES, []]);
    deleteRowLeavingGap(ID, 'delete')();
    purgeForGood(...CODES);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([[], []]);
});

it('A952 ៖ a reopen known to have landed, its money write lost · another device closed one again, its key is still on the way ➜ key and money of that parcel stay, the rest goes', async () => {
    await changeLandsKnown(false, [MIRROR + '/']);
    closeElsewhere(CODES[1], false);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([keysOf(CODES[1]), [CODES[1]]]);
});

it('A952 ៖ the same, but the parcels were deleted for good and one was scanned again and picked up (no receipt, its key is still on the way) ➜ the money of the new parcel stays', async () => {
    await changeLandsKnown(false, [MIRROR + '/']);
    deleteRowLeavingGap(ID, 'delete')();
    purgeForGood(...CODES);
    const again = { code: CODES[0], isClosed: true, closedAt: NOW - H / 2, cod: 9, dod: 2, isDeducted: false, isFromDeletion: false, createdAt: NOW - H, time: '15:30:00', locker: 'N/A' };
    setAt(HISTORY + '/r2', { id: 'r2', phone: PHONE, scanDate: DAY, isClosed: true, closedAt: again.closedAt, createdAt: NOW - H, cod: 9, dod: 2, price: 11, count: 1,
        barcode: CODES[0], time: '15:30:00 (' + DAY + ')', barcodes: [again] });
    setAt('zoew_barcode_registry/' + key(CODES[0]), true);
    setAt(MIRROR + '/' + getZoneDateKey(again.closedAt, 0) + '/' + key(CODES[0]), { c: 9, d: 2 });
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(mirrorKeys()).toEqual([CODES[0]]);
    expect(getAt(MIRROR + '/' + getZoneDateKey(again.closedAt, 0) + '/' + key(CODES[0]))).toEqual({ c: 9, d: 2 });
});

it('A952 control ៖ a reopen known to have landed, its money write lost · another device closed one again, a Reset cleared the count, the row was deleted for good ➜ nobody can tell any more: the journal retires, the money stays', async () => {
    await changeLandsKnown(false, [MIRROR + '/']);
    closeElsewhere(CODES[1]);
    await resetPickupDay();
    deleteRowLeavingGap(ID, 'delete')();
    purgeForGood(...CODES);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([[], CODES]);
});

it('A952 control ៖ a whole close landed beside a parcel picked up earlier · another device reopened that parcel and deleted it for good, its money write still to come ➜ this journal leaves that money alone', async () => {
    seedItem(ID, CODES, [CODES[0]]);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.ackLost = [HISTORY + '/' + ID];
    void toggleCloseStatus(ID);
    await sleep(40);
    lab.ackLost = [];
    firebaseState.authGeneration++;
    expect(rowState(), 'លក្ខខណ្ឌមុន ៖ ការបិទចុះ server').toEqual(CODES.map((c) => [c, true]));
    reopenElsewhere(CODES[0]);
    removeBarcodeElsewhere(CODES[0]);
    purgeForGood(CODES[0]);
    const day = getAt(PICKUP + '/' + DAY), metadata = pickup.pickupMetadata(day);
    setAt(PICKUP + '/' + DAY, { packagesPickedUp: 0, pickupRevision: metadata.revision + 1, pickupResetEpoch: metadata.epoch });
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(CODES[1], CODES[2]));
    expect(mirrorKeys()).toEqual(CODES);
});

it('A954 ៖ a reopen known to have landed, its money write lost · the recovery reads inside another device\\'s Delete ➜ it waits for the trash copy, then the money of the reopened parcels goes', async () => {
    await changeLandsKnown(false, [MIRROR + '/']);
    const landTrash = deleteRowLeavingGap(ID, 'delete');
    await resumeNow();
    expect(journalHoldList(), 'ចន្លោះ Delete ➜ រង់ចាំ').toEqual(['recovery-pending']);
    expect(mirrorKeys()).toEqual(CODES);
    landTrash();
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([[], []]);
});

it('A954 ៖ a close known to have landed, its count was never written · the recovery reads inside""")
one("""it('A952 ៖ the count write of a close that never landed is refused once (another device closed""","""it('A952 control ៖ another device closed another row, its key is still on the way ➜ this journal admits and counts only its own parcels', async () => {
    await closeLandsAnswerLost();
    removeBarcodeElsewhere(CODES[0]);
    const other: any = { ...getAt(HISTORY + '/' + ID).barcodes[0], code: 'ZZW0009' };
    other.pickupTransition = { ...other.pickupTransition, intent: 'pk_foreign_close', itemId: 'r9', code: other.code, changes: 1 };
    setAt(HISTORY + '/r9', { ...getAt(HISTORY + '/' + ID), id: 'r9', barcode: other.code, count: 1, barcodes: [other] });
    lab.txGate = (path: string) => (path === PICKUP + '/' + DAY ? Promise.reject(new Error('network')) : null);
    await resumeNow();
    expect(pickup.readPickupJournal().map((e: any) => [...e.allowedAddKeys].sort())).toEqual([KEYS]);
    lab.txGate = null;
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(CODES[1], CODES[2]));
});

it('A952 ៖ the count write of a close that never landed is refused once (another device closed""")
one("""    ['never landed · the parcel is closed and counted under another phone',""","""    ['never landed · the parcel is closed and uncounted, its receipt names another moment', false, () => { closeElsewhere(CODES[0], false); editRow((row) => { row.barcodes[0].closedAt += 1; }); }],
    ['never landed · the parcel is closed and counted under another phone',""")
open(p,'w',encoding='utf-8').write(s)
