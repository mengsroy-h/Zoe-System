p='ZoeW/src/domain/pickup.ts'; s=open(p,encoding='utf-8').read()
def one(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:120]); s=s.replace(a,b)
one("import { reconcileCollectedHistory } from './collected';","import { collectedDayOfStamp, commitCollectedMarks, reconcileCollectedHistory } from './collected';")
one("""function pickupForeignCloseTargets(entry, historyItems, trashItems) {""","""function pickupEndedReopen(entry, ended, present, marks, landed, resetChanged) {
    const counted = (key) => Object.prototype.hasOwnProperty.call(present, key);
    const stale = landed && !resetChanged && entry.pickupDone !== true ? ended.filter((key) => counted(key) && !marks.some((mark) => mark.key === key && mark.closed)) : [];
    return { stale: stale.map((key) => ({ key, phoneKey: '', closed: false })), cleared: ended.filter((key) => stale.includes(key) || (resetChanged ? landed : !counted(key))) };
}

async function dropEndedCollected(entry, keys, truth, isCurrent) {
    const holders = [...truth.history.flatMap((item) => pickupCopyMarks(item, false).map((mark) => ({ item, mark }))), ...truth.trash.flatMap((item) => pickupCopyMarks(item, true).map((mark) => ({ item, mark })))]
        .filter(({ mark }) => mark.closed && keys.includes(mark.key));
    const marks = entry.closePlan.targets.filter((target) => keys.includes(target.key)).map((target) => ({ key: target.key, day: collectedDayOfStamp(target.closedAt), value: null }))
        .filter((leaf) => leaf.day && !holders.some(({ item, mark }) => mark.key === leaf.key && barcodeEntriesOf(item.barcodes)
            .some(({ barcode }) => pickupBarcodeKey(barcode?.code) === leaf.key && collectedDayOfStamp(barcode.closedAt) === leaf.day)));
    if (!marks.length) return true;
    const saved = await dbOp(commitCollectedMarks(marks, true));
    if (!isCurrent()) return false;
    if (saved !== true) notePickupCollectedRefused(readPickupJournal().find((candidate) => candidate.id === entry.id) || entry);
    return saved === true;
}

async function settlePickupPlan(entry, context, truth, resetChanged, isCurrent) {
    const plan = await pickupPlanSettled(entry, context, truth);
    if (!plan || !isCurrent()) return false;
    const day = await readPickupDay(context), present = pickupSetFromRecord(day), closing = entry.closePlan.desiredClosed;
    if (!isCurrent() || pickupDayMapsMalformed(day)) return false;
    const stored = resetChanged ? entry : admitPickupKeysClosedAgain(entry.id, entry.keys, truth.history, truth.trash) || entry;
    const marks = resetChanged ? [] : pickupTruthMarks(stored.date, stored.keys, truth.history, truth.trash);
    const missing = marks.filter((mark) => mark.closed && !Object.prototype.hasOwnProperty.call(present, mark.key));
    if (closing && missing.some((mark) => plan.alive.includes(mark.key) && !stored.allowedAddKeys.includes(mark.key))) return false;
    const gone = pickupEndedReopen(stored, closing ? [] : plan.ended, present, marks, plan.landed, resetChanged);
    const repair = [...missing.filter((mark) => stored.allowedAddKeys.includes(mark.key)), ...gone.stale,
        ...marks.filter((mark) => plan.open.includes(mark.key) && Object.prototype.hasOwnProperty.call(present, mark.key))];
    if (repair.length && (pickupCommitWaits(stored) || await commitPickupMarks(stored.date, repair, false, true, undefined, context, true) !== true)) return true;
    const collected = pickupCollectedKeys(stored.item, stored.keys.filter((key) => !plan.ended.includes(key)), truth.history, truth.trash, true);
    if (isCurrent() && (!collected.length || await settlePickupCollected(stored, [[stored.item, collected]], isCurrent))
        && await dropEndedCollected(stored, gone.cleared, truth, isCurrent)) removePickupJournalEntry(stored.id);
    return true;
}

function pickupForeignCloseTargets(entry, historyItems, trashItems) {""")
one("""                    if (proven === null && !ownReceiptSeen && pickupClosePlanValid(stored)) {
                        proven = await replayPickupClosePlan(stored, context);
                        if (!resumeIsCurrent()) return;
                        truth = await readPickupTruthViews();
                        if (!resumeIsCurrent()) return;
                        if (pickupRecoveryRowBusy(stored, truth)) { patchPickupJournalEntry(stored.id, { hold: 'recovery-pending' }); return; }
                        if (!proven && (pickupClosePlanNeverLanded(stored, truth.history, truth.trash) || pickupCloseTargetsStayOpen(stored, truth.history, truth.trash))) {
                            if (await settlePickupCollected(stored, pickupRetireOpenGroups(stored, truth.history, truth.trash), resumeIsCurrent)) removePickupJournalEntry(stored.id);
                            return;
                        }
                        const openKeys = proven ? null : pickupReopenTargetsSettled(stored, truth.history, truth.trash);
                        if (openKeys) {
                            const raw = await readPickupDay(context);
                            if (!resumeIsCurrent()) return;
                            if (pickupDayMapsMalformed(raw)) { patchPickupJournalEntry(stored.id, { hold: 'recovery-pending' }); return; }
                            const present = Object.keys(pickupSetFromRecord(raw));
                            if (!resetChanged) stored = admitPickupKeysClosedAgain(stored.id, stored.keys, truth.history, truth.trash) || stored;
                            const repair = resetChanged ? [] : pickupTruthMarks(stored.date, stored.keys, truth.history, truth.trash)
                                .filter((mark) => mark.closed ? stored.allowedAddKeys.includes(mark.key) && !present.includes(mark.key) : openKeys.includes(mark.key) && present.includes(mark.key));
                            if (repair.length && await commitPickupMarks(stored.date, repair, false, true, undefined, context, true) !== true) return;
                            if (resumeIsCurrent() && await settlePickupCollected(stored, pickupRetireOpenGroups(stored, truth.history, truth.trash), resumeIsCurrent)) removePickupJournalEntry(stored.id);
                            return;
                        }
                    }
""","""                    if (proven === null && !ownReceiptSeen && pickupClosePlanValid(stored)) {
                        proven = await replayPickupClosePlan(stored, context);
                        if (!resumeIsCurrent()) return;
                        truth = await readPickupTruthViews();
                        if (!resumeIsCurrent()) return;
                        if (pickupRecoveryRowBusy(stored, truth)) { patchPickupJournalEntry(stored.id, { hold: 'recovery-pending' }); return; }
                        if (!proven && pickupClosePlanNeverLanded(stored, truth.history, truth.trash)) {
                            if (await settlePickupCollected(stored, pickupRetireOpenGroups(stored, truth.history, truth.trash), resumeIsCurrent)) removePickupJournalEntry(stored.id);
                            return;
                        }
                    }
                    if (planned && !proven && await settlePickupPlan(stored, context, truth, resetChanged, resumeIsCurrent)) return;
                    if (!resumeIsCurrent()) return;
""")
open(p,'w',encoding='utf-8').write(s)
