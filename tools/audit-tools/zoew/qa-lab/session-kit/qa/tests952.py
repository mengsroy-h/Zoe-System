S='/tmp/claude-0/s/055719161725/scratchpad'; T=S+'/pr510/tools/audit-tools/zoew/tests/'
p=T+'pickup-close-plan.test.ts'; s=open(p,encoding='utf-8').read()
def one(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:160]); s=s.replace(a,b)
one("if (kind === 'claim' || both && ['birth', 'membership-remove', 'duplicate', 'trash-claim'].includes(kind)) {","if (kind === 'claim' || both && ['membership-remove', 'duplicate', 'trash-claim'].includes(kind)) {")
one("""it('Reset មិនលុបផែនការដែល basis មិនច្បាស់', async () => {
    await offlineClose(); tree[PICKUP][DAY] = pickupResetRecord(tree[PICKUP][DAY]); tree[HISTORY].target.barcodes[0].createdAt++;
    await resumePickupIntents(); expect(tree[PICKUP][DAY].packagesPickedUp).toBe(0); expect(readPickupJournal()).toHaveLength(1);
""","""it.each([['ខុសវដ្ត (កំណើតមុនផែនការ) ➜ HOLD', -1, 1], ['ស្កេនថ្មី (កំណើតក្រោយផែនការ) ➜ វដ្តចាស់ចប់ ➜ ចូលនិវត្តន៍ (A952)', 1, 0]])('Reset មិនលុបផែនការដែល basis មិនច្បាស់ ៖ %s', async (_kind, step, left) => {
    await offlineClose(); tree[PICKUP][DAY] = pickupResetRecord(tree[PICKUP][DAY]); tree[HISTORY].target.barcodes[0].createdAt += step;
    await resumePickupIntents(); expect(tree[PICKUP][DAY].packagesPickedUp).toBe(0); expect(readPickupJournal()).toHaveLength(left);
""")
one("""it.each(['receipt-missing', 'receipt-epoch', 'receipt-birth', 'receipt-partial', 'receipt-scope', 'duplicate-copy', 'wrong-phone', 'wrong-count', 'wrong-phone-count', 'reset', 'birth', 'restored', 'membership', 'claim', 'legacy-plan'])('foreign completion %s មិនអាចលុប unknown journal ឬផ្ដល់ pickup permission', async kind => {
    const entry = await foreignCloseWins(); const item = tree[HISTORY].target, barcode = item.barcodes[0], day = tree[PICKUP][DAY];
""","""const FOREIGN_UNPROVEN = ['receipt-missing', 'receipt-epoch', 'receipt-birth', 'receipt-scope', 'duplicate-copy', 'wrong-phone', 'wrong-count', 'wrong-phone-count', 'earlier-birth', 'restored', 'claim', 'legacy-plan'];
// A952 ៖ barcode ដែលការបិទនេះប្តូរ ឥឡូវបិទដោយឧបករណ៍ផ្សេងដោយមានបង្កាន់ដៃត្រឹមត្រូវ ហើយ key មាន (ឬ Reset បានសម្អាត · វដ្តជីវិតចប់) ➜ ការបិទនេះមិនជំពាក់អ្វី ➜ ចូលនិវត្តន៍ដោយមិនសរសេរ
const FOREIGN_SETTLED = ['receipt-partial', 'reset', 'birth', 'membership'];
it.each([...FOREIGN_UNPROVEN.map(kind => [kind, 1]), ...['receipt-missing', 'receipt-epoch', 'receipt-birth', 'receipt-scope', 'restored'].map(kind => [kind + ' · key បាត់', 1]), ...FOREIGN_SETTLED.map(kind => [kind, 0])] as Array<[string, number]>)('foreign completion %s ➜ journal នៅ %s · មិនសរសេរ history/pickup/លុយ · មិនផ្ដល់ pickup permission', async (name, left) => {
    const kind = name.split(' ')[0];
    const entry = await foreignCloseWins(); const item = tree[HISTORY].target, barcode = item.barcodes[0], day = tree[PICKUP][DAY];
    if (name.endsWith('key បាត់')) tree[PICKUP][DAY] = { ...day, pickedUpBarcodes: null, pickedUpPhones: null, packagesPickedUp: 0 };
""")
one("""    if (kind === 'birth') barcode.createdAt++;
    if (kind === 'restored') barcode.restoredAt = NOW;
    if (kind === 'membership') item.barcodes.push({ ...clone(barcode), code: 'EXTRA' });
""","""    if (kind === 'birth') barcode.createdAt++;
    if (kind === 'earlier-birth') barcode.createdAt--;
    if (kind === 'restored') barcode.restoredAt = NOW;
    if (kind === 'membership') item.barcodes.push({ code: 'EXTRA', cod: 1, dod: 0, isClosed: false, isDeducted: false, createdAt: NOW, locker: 'A1' });
""")
one("""    const before = clone(tree); await resumePickupIntents();
    for (const root of [HISTORY, PICKUP, 'zoew_daily_revenue_cod_dod', 'zoew_monthly_revenue_cod_dod', 'zoew_barcode_registry']) expect(tree[root]).toEqual(before[root]);
    expect(readPickupJournal()).toHaveLength(1); expect(readPickupJournal()[0].transitionKnown).not.toBe(true);
    expect(readPickupJournal()[0].allowedAddKeys).toEqual([]);
});
""","""    const before = clone(tree); await resumePickupIntents();
    for (const root of [HISTORY, PICKUP, 'zoew_daily_revenue_cod_dod', 'zoew_monthly_revenue_cod_dod', 'zoew_barcode_registry']) expect(tree[root]).toEqual(before[root]);
    expect(readPickupJournal()).toHaveLength(left);
    for (const held of readPickupJournal()) { expect(held.transitionKnown).not.toBe(true); expect(held.allowedAddKeys).toEqual([]); }
});
""")
one("""it('foreign receipt group ដែលមាន changed key ក្រៅ plan ត្រូវផ្ទៀងផ្ទាត់ទាំងមូល', async () => {""","""it('A952 ៖ foreign receipt group ដែលបាត់ receipt របស់ key ក្រៅ plan ➜ barcode ក្នុង plan បិទដោយបង្កាន់ដៃត្រឹមត្រូវ ហើយ key មាន ➜ ចូលនិវត្តន៍ដោយមិនសរសេរ', async () => {""")
one("""    const proof = clone(tree[HISTORY].target.barcodes[1].pickupTransition); delete tree[HISTORY].target.barcodes[1].pickupTransition;
    await resumePickupIntents(); expect(readPickupJournal()).toHaveLength(1); expect(readPickupJournal()[0].id).toBe(entry.id);
    tree[HISTORY].target.barcodes[1].pickupTransition = proof;
    const before = clone(tree); await resumePickupIntents(); expect(readPickupJournal()).toEqual([]); expect(tree).toEqual(before);
""","""    delete tree[HISTORY].target.barcodes[1].pickupTransition;
    expect(readPickupJournal().map((candidate: any) => candidate.id)).toEqual([entry.id]);
    const before = clone(tree); await resumePickupIntents(); expect(readPickupJournal()).toEqual([]); expect(tree).toEqual(before);
""")
one("""    const before = clone(tree); await resumePickupIntents(); expect(readPickupJournal()).toHaveLength(changed ? 1 : 0);
    before.zoew_daily_collected_cod_dod[DAY].TWO""","""    const before = clone(tree); await resumePickupIntents(); expect(readPickupJournal()).toEqual([]);
    before.zoew_daily_collected_cod_dod[DAY].TWO""")
one("""('foreign group មាន duplicate key ក្រៅ loser plan ក្នុង active restore copy receipt %s ត្រូវ HOLD', async kind => {""","""('A952 ៖ foreign group មាន duplicate key ក្រៅ loser plan ក្នុង active restore copy receipt %s ➜ មិនមែនរឿងរបស់ plan នេះ ➜ ចូលនិវត្តន៍ដោយមិនសរសេរ', async kind => {""")
one("""    const before = clone(tree); await resumePickupIntents();
    expect(readPickupJournal()).toHaveLength(1); expect(readPickupJournal()[0].transitionKnown).not.toBe(true);
    expect(tree).toEqual(before); expect(readPickupJournal()[0].allowedAddKeys).toEqual([]);
});
""","""    const before = clone(tree); await resumePickupIntents();
    expect(readPickupJournal()).toEqual([]); expect(tree).toEqual(before);
});
""")
one("""('foreign group merge ៖ sibling ក្រៅ loser keys មាន %s ត្រូវផ្ទៀងសោទាំងក្រុម', async kind => {""","""('A952 ៖ foreign group merge ៖ sibling ក្រៅ loser keys មាន %s ➜ សម្រេចតែ barcode ក្នុង plan · mirror ម្តងគត់', async kind => {""")
one("""    const before = clone(tree); await resumePickupIntents();
    expect(readPickupJournal()).toHaveLength(kind === 'settled' ? 0 : 1);
    expect(tree).toEqual(before);
    expect(writes).toEqual(['zoew_daily_collected_cod_dod']);""","""    const before = clone(tree); await resumePickupIntents();
    expect(readPickupJournal()).toEqual([]);
    expect(tree).toEqual(before);
    expect(writes).toEqual(['zoew_daily_collected_cod_dod']);""")
one("""        ...Object.fromEntries(priorDays.map(day => [day + '/ONE', null])) } }]);
    if (kind !== 'settled') { expect(readPickupJournal()[0].transitionKnown).not.toBe(true); expect(readPickupJournal()[0].allowedAddKeys).toEqual([]); }
});
""","""        ...Object.fromEntries(priorDays.map(day => [day + '/ONE', null])) } }]);
});
""")
one("""➜ គោលដៅនៅ basis ផែនការ = CAS មិនដែលចុះ ➜ ចប់ journal (proof=%s)', async (proof) => {""","""➜ ចប់ journal ដោយមិនសរសេរ ៖ គោលដៅនៅ basis ផែនការ = CAS មិនដែលចុះ (true) · គោលដៅមួយបើក មួយបិទរាប់រួច (false · A952)', async (proof) => {""")
one("""    const { entry } = await offlineClose('whole');
    const target = tree[HISTORY].target;
    foreignReceipt(target.barcodes.find""","""    await offlineClose('whole');
    const target = tree[HISTORY].target;
    foreignReceipt(target.barcodes.find""")
one("""    if (proof) expect(readPickupJournal()).toEqual([]);
    else expect(readPickupJournal().map((e: any) => [e.id, e.stage, e.hold])).toEqual([[entry.id, 'started', 'recovery-pending']]);
""","""    expect(readPickupJournal()).toEqual([]);
""")
one("""    expect(rootReads).toBe(proof ? 0 : 18);""","""    expect(rootReads, 'គ្មាន entry ➜ គ្មានការអានទាំងមូលទៀត').toBe(0);""")
one("""ហើយការសម្អាតផ្លាស់ទៅធុងសំរាម ➜ មិនសន្និដ្ឋានថាចប់ពី copy (HOLD) · ចំនួន និងលុយនៅដដែល', async () => {
    seed(['ONE', 'TWO']);
    const { entry } = await offlineClose('barcode');
""","""ហើយការសម្អាតផ្លាស់ទៅធុងសំរាម ➜ បិទ · រាប់រួច ➜ ចូលនិវត្តន៍ (A952) · ចំនួន និងលុយនៅដដែល', async () => {
    seed(['ONE', 'TWO']);
    await offlineClose('barcode');
""")
one("""    expect(readPickupJournal().map((e: any) => [e.id, e.hold])).toEqual([[entry.id, 'recovery-pending']]);
    expect(tree.zoew_daily_collected_cod_dod[DAY]).toEqual({ ONE: { c: 12.5, d: 0 } });""","""    expect(readPickupJournal()).toEqual([]);
    expect(tree.zoew_daily_collected_cod_dod[DAY]).toEqual({ ONE: { c: 12.5, d: 0 } });""")
open(p,'w',encoding='utf-8').write(s)
