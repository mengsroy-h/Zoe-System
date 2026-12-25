S='/tmp/claude-0/s/055719161725/scratchpad/pr510/tools/audit-tools/zoew/tests/'
def edit(name, pairs):
    p=S+name; s=open(p,encoding='utf-8').read()
    for a,b in pairs:
        assert s.count(a)==1,(name,s.count(a),a[:120]); s=s.replace(a,b)
    open(p,'w',encoding='utf-8').write(s)
edit('collected-mirror-durable.test.ts',[
("    if (proof === 'present') {\n        expect(getPath(PICKUP + '/' + DAY)).toEqual({ pickupRevision: pickupBefore.pickupRevision + 1,","    if (proof !== 'missing') {\n        expect(getPath(PICKUP + '/' + DAY)).toEqual({ pickupRevision: pickupBefore.pickupRevision + 1,"),
])
edit('pickup-transition-proof.test.ts',[
("it.each(['intent', 'actorUid',","it.each(['actorUid',"),
("""it('whole close គ្រាន់តែអនុញ្ញាត barcode ដែលប្ដូរពិត មិនរស់ឡើងវិញក្រោយ Reset', async () => {""","""it('A952 ៖ receipt ពេញលេញរបស់ប្រតិបត្តិការផ្សេងក្នុង epoch ដដែល ➜ កញ្ចប់បិទត្រូវរាប់ម្ដង ហើយ journal ចប់', async () => {
    await interrupted();
    tree[HISTORY].target.barcodes[0].pickupTransition.intent = 'other';
    await resumePickupIntents(); await resumePickupIntents();
    expect(tree[PICKUP][DAY].packagesPickedUp).toBe(1);
    expect(tree[PICKUP][DAY].pickedUpBarcodes).toEqual({ ONE: '012345678' });
    expect(readPickupJournal()).toEqual([]);
});

it('whole close គ្រាន់តែអនុញ្ញាត barcode ដែលប្ដូរពិត មិនរស់ឡើងវិញក្រោយ Reset', async () => {"""),
("it.each(['missing', 'overwritten', 'duplicate'])('proof គ្រប់ changed keys ត្រូវមាន មិនទាយពេល %s', async kind => {","it.each(['missing', 'duplicate'])('proof គ្រប់ changed keys ត្រូវមាន មិនទាយពេល %s', async kind => {"),
("    if (kind === 'overwritten') tree[HISTORY].target.barcodes[1].pickupTransition.intent = 'different-operation';\n",""),
("""it('history→trash pickup រក្សាភស្តុតាង និងគណនាម្ដង', async () => {""","""it('A952 ៖ receipt មួយរបស់ខ្លួន មួយទៀតរបស់ប្រតិបត្តិការផ្សេង ➜ កញ្ចប់បិទទាំង ២ រាប់តាម receipt រៀងខ្លួន', async () => {
    seed(['ONE', 'TWO']); await interrupted();
    tree[HISTORY].target.barcodes[1].pickupTransition.intent = 'different-operation';
    await resumePickupIntents();
    expect(tree[PICKUP][DAY].packagesPickedUp).toBe(2);
    expect(tree[PICKUP][DAY].pickedUpBarcodes).toEqual({ ONE: '012345678', TWO: '012345678' });
    expect(readPickupJournal()).toEqual([]);
});

it('history→trash pickup រក្សាភស្តុតាង និងគណនាម្ដង', async () => {"""),
])
