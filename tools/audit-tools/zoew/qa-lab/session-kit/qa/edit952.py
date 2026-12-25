import sys
S='/tmp/claude-0/s/055719161725/scratchpad'
p=S+'/pr510/ZoeW/src/domain/pickup.ts'; s=open(S+'/qa/pickup-head.ts',encoding='utf-8').read()
def one(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:140]); s=s.replace(a,b)
def cut(a,b,new):
    global s
    assert s.count(a)==1,(s.count(a),a); i=s.index(a); j=s.index(b,i); s=s[:i]+new+s[j:]
one("import { reconcileCollectedHistory } from './collected';","import { collectedDayOfStamp, commitCollectedMarks, reconcileCollectedHistory } from './collected';")
# own receipts: every receipt seen is sound; complete = the whole transition is still visible
one("""export function pickupTransitionProofKeys(entry, historyItems, trashItems) {
    const found = new Map<string, any>();""","""function pickupOwnReceipts(entry, historyItems, trashItems) {
    const found = new Map<string, any>();""")
one("""    return changes && found.size === changes ? [...found].filter(([, proof]) => proof.closed).map(([key]) => key) : null;
}

export function admitPickupKeysClosedAgain(id, keys, historyItems, trashItems) {
    const entry = readPickupJournal().find((candidate) => candidate.id === id);
    if (!entry || !Array.isArray(entry.allowedAddKeys)) return entry;
    const proven = [...(historyItems || []), ...(trashItems || [])].filter((item) => item && item.scanDate === entry.date && !itemHasRestoreMarkers(item))
""","""    return { found, changes };
}

export function pickupTransitionProofKeys(entry, historyItems, trashItems) {
    const own = pickupOwnReceipts(entry, historyItems, trashItems);
    return own?.changes && own.found.size === own.changes ? [...own.found].filter(([, proof]) => proof.closed).map(([key]) => key) : null;
}

function pickupClosedReceiptKeys(entry, historyItems, trashItems) {
    return [...(historyItems || []), ...(trashItems || [])].filter((item) => item && item.scanDate === entry.date && !itemHasRestoreMarkers(item))
""")
one("""                && proof.restored === (barcode.restoredAt ?? 0) && barcode.isClosed === true && proof.closedAt === barcode.closedAt;
        }).map((barcode) => pickupBarcodeKey(barcode.code)).filter((key) => keys.includes(key) && !entry.allowedAddKeys.includes(key));
""","""                && proof.restored === (barcode.restoredAt ?? 0) && barcode.isClosed === true && proof.closedAt === barcode.closedAt;
        }).map((barcode) => pickupBarcodeKey(barcode.code));
}

export function admitPickupKeysClosedAgain(id, keys, historyItems, trashItems) {
    const entry = readPickupJournal().find((candidate) => candidate.id === id);
    if (!entry || !Array.isArray(entry.allowedAddKeys)) return entry;
    const proven = pickupClosedReceiptKeys(entry, historyItems, trashItems).filter((key) => keys.includes(key) && !entry.allowedAddKeys.includes(key));
""")
# one settle proof per parcel, for both directions
cut("function pickupCloseTargetsStayOpen(entry, historyItems, trashItems) {","function pickupTargetsAtRest(","")
cut("function pickupTargetsAtRest(","function pickupRestoreCannotLand(entry, truth) {","""function pickupTargetsAtRest(entry, targets, historyItems, trashItems) {
    const found = new Map<string, Array<{ item: any; barcode: any }>>(targets.map((target) => [target.key, []]));
    for (const item of [...historyItems, ...trashItems]) {
        for (const { barcode } of barcodeEntriesOf(item?.barcodes)) found.get(pickupBarcodeKey(barcode?.code))?.push({ item, barcode });
    }
    const resting = targets.map((target) => ({ target, copies: found.get(target.key) }));
    return resting.every(({ target, copies }) => {
        if (copies.length !== 1) return false;
        const { item, barcode } = copies[0];
        return pickupCloseBasis(item, barcode)?.birth === target.birth && item.scanDate === entry.date && !item.clearClaim && !itemHasRestoreMarkers(item)
            && !rowOperationActive(item) && barcode.trashClaim === undefined && barcode.trashClaimAt === undefined
            && (!trashItems.includes(item) || ['delete', 'remove', 'returned'].includes(item.trashReason) || item.trashReason === 'pickup' && barcode.isClosed === true);
    }) ? resting.map(({ target, copies }) => ({ target, ...copies[0], mark: pickupCopyMarks(copies[0].item, trashItems.includes(copies[0].item)).find((mark) => mark.key === target.key) })) : null;
}

async function pickupEndedKeys(targets, context, truth) {
    const births = new Map<string, number[]>(targets.map((target) => [target.key, []]));
    for (const item of [...truth.history, ...truth.trash]) {
        for (const { barcode } of barcodeEntriesOf(item?.barcodes)) births.get(pickupBarcodeKey(barcode?.code))?.push(barcode?.createdAt);
    }
    const ended: string[] = [];
    for (const target of targets) {
        const found = births.get(target.key);
        if (found.length ? found.length === 1 && found[0] > target.birth
            : await readPickupNode(context, 'zoew_barcode_registry/' + target.key) === null) ended.push(target.key);
    }
    return ended;
}

async function pickupPlanSettled(entry, context, truth, resetChanged, ended) {
    const closing = entry.closePlan.desiredClosed, changed = entry.closePlan.targets.filter((target) => target.closed !== closing);
    const own = truth.history.find((item) => item?.id === entry.item), receipts = pickupOwnReceipts(entry, truth.history, truth.trash);
    if (!changed.length || !receipts || receipts.changes && receipts.changes !== changed.length || closing && !pickupCloseAddsNothingAdmitted(entry)
        || own && pickupClosePlanState(entry, own).kind === 'before') return null;
    const resting = pickupTargetsAtRest(entry, changed.filter((target) => !ended.includes(target.key)), truth.history, truth.trash);
    const open = resting?.filter(({ barcode }) => barcode.isClosed !== true).map(({ target }) => target.key);
    if (!resting || resetChanged) return open || null;
    const day = await readPickupDay(context), set = pickupSetFromRecord(day), proven = pickupClosedReceiptKeys(entry, truth.history, truth.trash);
    if (pickupMetadata(day).revision !== context.revision || !pickupDayAgrees(day)) return null;
    return !closing || resting.every(({ target, barcode, mark }) => {
        if (!mark?.closed) return true;
        const counted = Object.prototype.hasOwnProperty.call(set, target.key), receipt = barcode.pickupTransition;
        if (counted && set[target.key] !== mark.phoneKey || target.prior !== null && receipt?.intent === JSON.parse(target.prior)[0]) return false;
        return proven.includes(target.key) || counted && receipt === undefined && (barcode.restoredAt ?? 0) !== target.restored;
    }) ? open : null;
}

""")
cut("""    const records = [...truth.history, ...truth.trash].flatMap((item) => barcodeEntriesOf(item?.barcodes).map(({ barcode }) => barcode));
    const alive = [];""","""    return pickupTargetsAtRest(entry, alive""","""    const targets = entry.restorePlan.targets, records = [...truth.history, ...truth.trash].flatMap((item) => barcodeEntriesOf(item?.barcodes).map(({ barcode }) => barcode));
    if (targets.some((target) => records.some((barcode) => pickupBarcodeKey(barcode?.code) === target.key
        && (barcode.scanIntent ?? null) !== target.scanIntent && !(barcode.createdAt > target.birth)))) return null;
    const ended = await pickupEndedKeys(targets, context, truth), alive = targets.filter((target) => !ended.includes(target.key));
""")
# the money leaf of a parcel that was opened again and has left for good
one("""function pickupForeignCloseTargets(entry, historyItems, trashItems) {""","""async function dropEndedCollected(entry, targets, isCurrent) {
    const marks = targets.map((target) => ({ key: target.key, day: collectedDayOfStamp(target.closedAt), value: null })).filter((mark) => mark.day);
    if (!marks.length) return true;
    const saved = await dbOp(commitCollectedMarks(marks, true));
    if (saved !== true && isCurrent()) notePickupCollectedRefused(readPickupJournal().find((candidate) => candidate.id === entry.id) || entry);
    return saved === true;
}

function pickupForeignCloseTargets(entry, historyItems, trashItems) {""")
# one meaning of «the day agrees with itself»
one("""    return [day?.pickedUpBarcodes, day?.pickedUpPhones].some((map) => map != null && (typeof map !== 'object' || Array.isArray(map)));
}
""","""    return [day?.pickedUpBarcodes, day?.pickedUpPhones].some((map) => map != null && (typeof map !== 'object' || Array.isArray(map)));
}

function pickupDayAgrees(day) {
    const set = pickupSetFromRecord(day);
    return !pickupDayMapsMalformed(day) && !Object.values(set).some((phone) => typeof phone !== 'string' || !phone)
        && day?.packagesPickedUp === pickupSetSize(set) && txSameValue(day?.pickedUpPhones || {}, tallyPickupPhones(set));
}
""")
one("""    const set = pickupSetFromRecord(after), phones = tallyPickupPhones(set);
    if (pickupDayMapsMalformed(after) || Object.values(set).some((phone) => typeof phone !== 'string' || !phone)
        || after?.packagesPickedUp !== pickupSetSize(set) || !txSameValue(after?.pickedUpPhones || {}, phones)) return false;
""","""    const set = pickupSetFromRecord(after);
    if (!pickupDayAgrees(after)) return false;
""")
# a key whose parcel has left for good is not on its way
one("""function pickupKeyInFlight(entry, truth, presentKeys) {""","""function pickupKeyInFlight(entry, truth, presentKeys, ended) {""")
one("""    return entry.keys.some((key) => entry.allowedAddKeys.includes(key) && !seen.has(key) && !present.has(key));""","""    return entry.keys.some((key) => entry.allowedAddKeys.includes(key) && !seen.has(key) && !present.has(key) && !ended.includes(key));""")
# the recovery loop
one("""                        if (!proven && (pickupClosePlanNeverLanded(stored, truth.history, truth.trash) || pickupCloseTargetsStayOpen(stored, truth.history, truth.trash))) {""","""                        if (!proven && pickupClosePlanNeverLanded(stored, truth.history, truth.trash)) {""")
cut("""                        const openKeys = proven ? null : pickupReopenTargetsSettled(stored, truth.history, truth.trash);""","""                    if (proven && patchPickupJournalEntry(stored.id, { transitionKnown: true""","""                    }
""")
one("""                if (!resumeIsCurrent() || !stored) return;
                const transitionUnknown = stored.transitionKnown !== true && (!resetChanged || stored.closePlan !== undefined);
                if (transitionUnknown) patchPickupJournalEntry(stored.id, { hold: 'recovery-pending' });
                else if (!restore && !resetChanged && stored.outcome !== 'not-applied' && stored.closePlan?.desiredClosed === false) {
""","""                if (!resumeIsCurrent() || !stored) return;
                const planned = !restore && !foreignSatisfied && pickupClosePlanValid(stored);
                const landed = stored.transitionKnown === true ? stored.outcome === undefined : planned && !!pickupOwnReceipts(stored, truth.history, truth.trash)?.changes;
                const ended = planned ? await pickupEndedKeys(stored.closePlan.targets, context, truth) : [];
                const settled = planned && stored.transitionKnown !== true ? await pickupPlanSettled(stored, context, truth, resetChanged, ended) : null;
                if (!resumeIsCurrent()) return;
                if (settled && patchPickupJournalEntry(stored.id, { transitionKnown: true, ...(landed ? {} : { outcome: 'settled' }) })) stored = readPickupJournal().find((e) => e.id === entry.id);
                if (!stored) return;
                const transitionUnknown = stored.transitionKnown !== true && (!resetChanged || stored.closePlan !== undefined);
                if (transitionUnknown) patchPickupJournalEntry(stored.id, { hold: 'recovery-pending' });
                else if (!restore && !resetChanged && stored.outcome !== 'not-applied' && (settled || stored.closePlan?.desiredClosed === false)) {
""")
one("""                if (!restore && !resetChanged && !transitionUnknown && (stored.outcome === 'not-applied' || stored.closePlan?.desiredClosed === false && stored.pickupDone !== true)
                    && pickupKeyInFlight(stored, truth, day.presentKeys)) {""","""                if (!restore && !resetChanged && !transitionUnknown && (stored.outcome === 'not-applied' || stored.closePlan !== undefined && stored.pickupDone !== true)
                    && pickupKeyInFlight(stored, truth, day.presentKeys, ended)) {""")
one("""                if (!resetChanged && !transitionUnknown) {
                    if (pickupCommitWaits(stored)) return;
""","""                const counted = (key) => Object.prototype.hasOwnProperty.call(day.present, key);
                if (!resetChanged && !transitionUnknown && (!settled || marks.some((mark) => mark.closed !== counted(mark.key)))) {
                    if (pickupCommitWaits(stored)) return;
""")
one("""                const collectedKeys = itemId ? pickupCollectedKeys(itemId, stored.keys, truth.history, truth.trash, !transitionUnknown) : [];
                if (collectedKeys.length && !await settlePickupCollected(stored, [[itemId, collectedKeys]], resumeIsCurrent)) return;
                if (!resumeIsCurrent()) return;
""","""                const reopened = settled && !stored.closePlan.desiredClosed;
                const collectedKeys = !itemId ? [] : reopened ? marks.filter((mark) => mark.closed && !counted(mark.key)).map((mark) => mark.key)
                    : pickupCollectedKeys(itemId, stored.keys, truth.history, truth.trash, !transitionUnknown);
                const groups: any[] = [...(reopened ? pickupRetireOpenGroups(stored, truth.history, truth.trash) : []), ...(collectedKeys.length ? [[itemId, collectedKeys]] : [])];
                if (!await settlePickupCollected(stored, groups, resumeIsCurrent)) return;
                if (!resetChanged && landed && planned && !stored.closePlan.desiredClosed && !await dropEndedCollected(stored, stored.closePlan.targets
                    .filter((target) => target.closed && ended.includes(target.key) && stored.allowedAddKeys.includes(target.key) && !counted(target.key) && !marks.some((mark) => mark.key === target.key)), resumeIsCurrent)) return;
                if (!resumeIsCurrent()) return;
""")
one("""                        && (!mark.closed || stored.existingOnly === true || stored.allowedAddKeys.includes(mark.key)) && (stored.pickupDone""","""                        && (mark.closed ? stored.existingOnly === true || stored.allowedAddKeys.includes(mark.key) : !settled || settled.includes(mark.key)) && (stored.pickupDone""")
open(p,'w',encoding='utf-8').write(s)
