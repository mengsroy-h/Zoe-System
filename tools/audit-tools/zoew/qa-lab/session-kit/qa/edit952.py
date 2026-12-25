p='ZoeW/src/domain/pickup.ts'; s=open(p,encoding='utf-8').read()
def one(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:120]); s=s.replace(a,b)
# 1. own receipts: the checked map, and the complete proof on top of it
one("""export function pickupTransitionProofKeys(entry, historyItems, trashItems) {
    const found = new Map<string, any>();""","""function pickupOwnReceipts(entry, historyItems, trashItems) {
    const found = new Map<string, any>();""")
one("""    return changes && found.size === changes ? [...found].filter(([, proof]) => proof.closed).map(([key]) => key) : null;
}
""","""    return { found, changes };
}

export function pickupTransitionProofKeys(entry, historyItems, trashItems) {
    const own = pickupOwnReceipts(entry, historyItems, trashItems);
    return own?.changes && own.found.size === own.changes ? [...own.found].filter(([, proof]) => proof.closed).map(([key]) => key) : null;
}
""")
# 2. the two settle proofs become one
i=s.index("function pickupCloseTargetsStayOpen(entry, historyItems, trashItems) {"); j=s.index("function pickupTargetsAtRest(")
s=s[:i]+s[j:]
one("""function pickupTargetsAtRest(entry, targets, historyItems, trashItems) {
    const found = new Map<string, Array<{ item: any; barcode: any }>>(targets.map((target) => [target.key, []]));
    for (const item of [...historyItems, ...trashItems]) {
        for (const { barcode } of barcodeEntriesOf(item?.barcodes)) {
            if (barcode?.pickupTransition?.intent === entry.id) return null;
            found.get(pickupBarcodeKey(barcode?.code))?.push({ item, barcode });
        }
    }
""","""function pickupTargetsAtRest(entry, targets, historyItems, trashItems) {
    const found = new Map<string, Array<{ item: any; barcode: any }>>(targets.map((target) => [target.key, []]));
    for (const item of [...historyItems, ...trashItems]) {
        for (const { barcode } of barcodeEntriesOf(item?.barcodes)) found.get(pickupBarcodeKey(barcode?.code))?.push({ item, barcode });
    }
""")
one("""            || inTrash && !['delete', 'remove', 'returned', 'pickup'].includes(item.trashReason)) return false;""",
"""            || inTrash && !['delete', 'remove', 'returned', 'pickup'].includes(item.trashReason)
            || inTrash && !basis.closed && item.trashReason === 'pickup' && entry.closePlan?.desiredClosed === true) return false;""")
i=s.index("function pickupReopenTargetsSettled(entry, historyItems, trashItems) {"); j=s.index("function pickupRestoreCannotLand(entry, truth) {")
s=s[:i]+"""async function pickupEndedKeys(targets, context, truth) {
    const births = new Map<string, number[]>(targets.map((target) => [target.key, []]));
    for (const item of [...truth.history, ...truth.trash]) {
        for (const { barcode } of barcodeEntriesOf(item?.barcodes)) births.get(pickupBarcodeKey(barcode?.code))?.push(barcode?.createdAt);
    }
    const ended = [];
    for (const target of targets) {
        const found = births.get(target.key);
        if (found.length ? found.length === 1 && found[0] > target.birth
            : await readPickupNode(context, 'zoew_barcode_registry/' + target.key) === null) ended.push(target.key);
    }
    return ended;
}

async function pickupPlanSettled(entry, context, truth) {
    if (!pickupClosePlanValid(entry) || entry.protocol === 3) return null;
    const closing = entry.closePlan.desiredClosed;
    const changed = entry.closePlan.targets.filter((target) => target.closed !== closing);
    const own = truth.history.find((item) => item?.id === entry.item), receipts = pickupOwnReceipts(entry, truth.history, truth.trash);
    if (!changed.length || !receipts || receipts.changes && receipts.changes !== changed.length || closing && !pickupCloseAddsNothingAdmitted(entry)
        || own && pickupClosePlanState(entry, own).kind === 'before') return null;
    const ended = await pickupEndedKeys(changed, context, truth);
    const alive = changed.filter((target) => !ended.includes(target.key)), open = pickupTargetsAtRest(entry, alive, truth.history, truth.trash);
    return open && { open, ended, alive: alive.map((target) => target.key), landed: receipts.changes > 0 };
}

"""+s[j:]
one("""    const records = [...truth.history, ...truth.trash].flatMap((item) => barcodeEntriesOf(item?.barcodes).map(({ barcode }) => barcode));
    const alive = [];
    for (const target of entry.restorePlan.targets) {
        const matches = records.filter((barcode) => pickupBarcodeKey(barcode?.code) === target.key);
        if (matches.some((barcode) => (barcode.scanIntent ?? null) !== target.scanIntent && !(barcode.createdAt > target.birth))) return null;
        const ended = matches.length ? matches.length === 1 && matches[0].createdAt > target.birth
            : await readPickupNode(context, 'zoew_barcode_registry/' + target.key) === null;
        if (!ended) alive.push(target);
    }
    return pickupTargetsAtRest(entry, alive, truth.history, truth.trash) && alive.map((target) => target.key);""","""    const targets = entry.restorePlan.targets, records = [...truth.history, ...truth.trash].flatMap((item) => barcodeEntriesOf(item?.barcodes).map(({ barcode }) => barcode));
    if (targets.some((target) => records.some((barcode) => pickupBarcodeKey(barcode?.code) === target.key
        && (barcode.scanIntent ?? null) !== target.scanIntent && !(barcode.createdAt > target.birth)))) return null;
    const ended = await pickupEndedKeys(targets, context, truth), alive = targets.filter((target) => !ended.includes(target.key));
    return pickupTargetsAtRest(entry, alive, truth.history, truth.trash) && alive.map((target) => target.key);""")
open(p,'w',encoding='utf-8').write(s)
