/** ពិភពក្លែងរួមរបស់ការបិទ/បើក ៖ barcode មួយ (`applyBarcodeCloseChange`) និងជួរទាំងមូល (`toggleCloseStatus`)។ ⛔ កូដពិត ៖ តួ close និងការគណនាលើជួរ; journal · transaction · ស្ថិតិ ជាព្រំដែន។ */
const DAY = 86400000;
export const CLOSE_QUIET = ['getServerNow', 'dbOpStalled', 'getFormattedDate', 'pickupBarcodeKey', 'getPickupPhoneKey', 'deviceCloserKey'];

export function closeWorld(w) {
    const calm = w.chance('calm', 0.5), slow = w.chance('slow', 0.25);
    const copy = (value) => (value === undefined || value === null ? value : JSON.parse(JSON.stringify(value)));
    const firebaseState = { db: { d: 1 }, authGeneration: 1 };
    const dataState = { scanHistory: [], deletedItems: [] };
    const trouble = (name) => {
        if (calm || !w.chance(name + ' trouble', 0.1)) return;
        w.pick(name + ' which', () => { firebaseState.db = { d: 2 }; }, () => { firebaseState.authGeneration++; }, () => { dataState.scanHistory = copy(dataState.scanHistory); }, () => { dataState.scanHistory = []; },
            () => { const one = dataState.scanHistory[0]?.barcodes; if (Array.isArray(one)) one.reverse(); }, () => { if (dataState.scanHistory[0]) dataState.scanHistory[0].isClosed = !dataState.scanHistory[0].isClosed; },
            () => { if (dataState.scanHistory[0]) Object.assign(dataState.scanHistory[0], { callMark: 'busy', callMarkTime: 5 }); }, () => { dataState.scanHistory[0]?.barcodes?.forEach((one) => { one.closedBy = 'aaaaaaa5'; }); })();
    };
    const answer = async (name, value) => { await w.wait(slow && w.chance(name + ' slow', name === 'tx' ? 0.7 : 0.2) ? 40000 : 10 + w.roll(name + ' ms') * 900); trouble(name); return value; };
    const id = w.chance('bad id', 0.02) ? 'a/b' : 'id_1';
    const barcodes = Array.from({ length: 1 + Math.floor(w.roll('barcodes') * 3) }, (_, n) => {
        const isClosed = w.chance('closed', 0.4);
        return { code: 'TEST' + (n && w.chance('twin', 0.2) ? 100 : 100 + n), createdAt: w.now - 3 * DAY, cod: n + 1, dod: 2, ...(isClosed || w.chance('open flag', 0.5) ? { isClosed } : {}), ...(isClosed && w.chance('stamp', 0.9) ? { closedAt: w.now - DAY } : {}),
            ...(isClosed && w.chance('closer', 0.5) ? { closedBy: 'aaaaaaa0' } : {}), ...(w.chance('signed', 0.08) ? { ztoSignedAt: w.now - DAY, ztoSignedExact: true } : {}) };
    });
    const row = { id, phone: w.chance('phone', 0.9) ? '011000000' : '', ...(w.chance('dated', 0.9) ? { scanDate: '2027-01-01' } : {}), createdAt: w.now - 3 * DAY, count: barcodes.length, isClosed: barcodes.every((one) => one.isClosed), barcodes, ...(w.chance('marked', 0.3) ? { callMark: 'called', callMarkTime: w.now - DAY } : {}) };
    if (row.isClosed && w.chance('row stamp', 0.9)) row.closedAt = w.now - DAY;
    if (w.chance('no barcodes', 0.1)) row.barcodes = w.pick('odd barcodes', undefined, null);
    dataState.scanHistory.push(row);
    let server = copy(row);
    const key = (code) => (w.seed % 40 === 0 ? '' : 'k' + code);
    const note = (name, value) => (...args) => { w.log(name + ' ' + JSON.stringify(args)); return value(...args); };
    const marksOf = (item) => (Array.isArray(item?.barcodes) ? item.barcodes : []).filter(Boolean).slice(0, 1 + (w.seed % 2)).map((one) => ({ key: 'k' + one.code, phoneKey: 'p', closed: one.isClosed === true }));
    const work = async (name, ...values) => { await answer(name); return w.pick(name, ...values); };
    const slowError = () => Object.assign(new Error('Database operation timed out'), { stalled: true });
    const sdk = { ref: (db, path) => path, runTransaction: async (path, updater) => {
        w.log('runTransaction ' + path);
        if (w.chance('null first', 0.2)) w.log('ពិន្ទុ null ' + JSON.stringify(updater(null)));
        await answer('tx');
        if (w.chance('server changed', 0.3)) w.pick('server', () => { server = null; }, () => { server.barcodes = undefined; }, () => { server.barcodes = undefined; server.isClosed = true; server.closedAt = w.now - 5; }, () => { server.closedAt = null; }, () => { server.barcodes?.pop(); }, () => { server.barcodes?.forEach((one) => { one.isClosed = !one.isClosed; }); }, () => { server.scanDate = '2027-01-02'; }, () => { delete server.scanDate; },
            () => { server.barcodes?.forEach((one) => { one.ztoSignedAt = w.now; }); }, () => { server.barcodes?.forEach((one) => { one.isClosed = true; one.closedAt = w.now - 5; one.closedBy = 'aaaaaaa9'; }); server.isClosed = true; server.closedAt = w.now - 5; }, () => { server.barcodes?.push(null); }, () => { server.barcodes?.forEach((one) => { delete one.closedAt; }); })();
        const rounds = w.pick('rounds', 1, 1, 1, 2);
        let next;
        for (let n = 0; n < rounds; n++) { next = updater(copy(server)); w.log('ជួរ ' + JSON.stringify(next)); }
        trouble('tx landed');
        if (!calm && w.chance('tx refuse', slow ? 0.35 : 0.2)) throw Object.assign(new Error('tx'), { txOutcome: w.pick('outcome', 'not-applied', 'unknown', undefined) });
        const committed = next !== undefined && !(!calm && w.chance('not committed', 0.08));
        const landed = copy(next === undefined ? server : next);
        if (committed && w.chance('other closer', 0.3)) landed?.barcodes?.forEach?.((one) => { if (one) { if (w.chance('closer gone', 0.3)) delete one.closedBy; else one.closedBy = 'aaaaaaa7'; } });
        return w.chance('no result', 0.02) ? null : { committed, ...(w.chance('no snapshot', 0.02) ? {} : { snapshot: { val: () => landed } }) };
    } };
    firebaseState.fb = sdk;
    if (w.chance('offline', 0.02)) w.pick('missing', () => { firebaseState.db = null; }, () => { firebaseState.fb = null; })();
    const limit = (task, ms, error) => new Promise((resolve, reject) => { const timer = w.timer(() => reject(error()), ms); task.then((value) => { w.cancel(timer); resolve(value); }, (reason) => { w.cancel(timer); reject(reason); }); });
    const planned = (item) => {
        const kind = w.pick('planned', null, null, 'conflict', 'before', 'after');
        if (!kind) return null;
        if (kind === 'conflict') return { kind, ...w.pick('conflict why', {}, { restoreHeld: true }, { signed: true }, { claimed: true }) };
        if (!item) return { kind: 'conflict' };
        if (kind === 'before' && Array.isArray(item.barcodes)) item.barcodes.forEach((one) => { if (one && !one.isClosed) { one.isClosed = true; one.closedAt = w.now; } });
        return { kind, item, marks: marksOf(item) };
    };
    return {
        window: { ZoeErrors: w.chance('no reporter', 0.05) ? undefined : {} }, ZoeErrors: { capture: (error, more) => w.log('capture ' + error.message + ' ' + JSON.stringify(more)) },
        firebaseState, dataState, uiState: {}, ztoState: {}, getServerNow: () => w.now, getFormattedDate: () => '2027-01-09', deviceCloserKey: () => w.pick('device', 'aaaaaaa1', 'aaaaaaa1', ''),
        rowOperationActive: (one) => !!one && w.chance('row busy', 0.02), askInApp: async (text, label, holds) => { await answer('ask'); w.log('នៅត្រូវ ' + holds()); return w.chance('asked', 0.95); },
        pickupIntentTracker: (current) => ({
            prepare: note('prepare', async (date) => { await answer('prepare'); w.log('current ' + current()); return w.chance('prepared', 0.95) ? { date: w.chance('other date', 0.05) ? '2027-01-08' : date, intent: 'pk' } : null; }),
            startClose: (item, desired, whole, at) => { w.log('startClose ' + JSON.stringify([item, desired, whole, at || 0])); return w.chance('started', 0.96); },
            release: note('release', () => {}), cancel: note('cancel', () => true), note: note('note', () => {}), stampTransition: note('stampTransition', () => true),
            finish: (more) => { w.log('finish ' + (more === undefined ? 'ទទេ' : 'ការងារ')); return Promise.resolve(more).then(() => work('finish', true, true, true, true, 'pending', null)); },
            add: note('add', () => w.chance('add', 0.96)), confirm: note('confirm', () => w.chance('confirm', 0.95)), closeTime: () => w.now + 7,
            applyClose: (item) => planned(item), acknowledgedClose: (item) => { w.log('acknowledged ' + JSON.stringify(item)); return w.pick('acknowledged', undefined, undefined, undefined, null, marksOf(item), []); },
            originalCloseAborted: () => w.chance('aborted', 0.5)
        }),
        preparePickupClose: (item, date) => { w.log('ត្រៀម ' + date); const held = !!item && w.chance('held', 0.05); return { item: held || w.chance('moved date', 0.04) ? undefined : item, restoreHeld: held }; },
        failPickupClose: (journal, error, heal) => { const undone = error?.txOutcome === 'not-applied'; if (undone) journal.cancel(); journal.finish(heal(undone ? Object.assign(new Error('x'), { txOutcome: 'not-applied' }) : error)); return undone; },
        pickupBarcodeKey: key, getPickupPhoneKey: (item) => 'p' + (item?.phone || ''),
        markPickupBarcodes: (date, marks) => (w.chance('marks', 0.95) ? { scanDate: date, marks, mine: 1 } : null), reapplyPickupMarks: (applied, marks) => ({ marks, from: !!applied?.mine }), healPickupKeysLeftRow: (one, applied) => ({ ...applied, healed: one }),
        revertPickupMarks: (applied) => ({ reverted: applied }), holdCollectedSettle: () => () => w.log('លែង settle'), reconcileCollectedHistory: () => work('collected', true, true, true, 'pending', null),
        refreshCurrentHistoryView: () => {}, viewListModalShowing: () => w.chance('modal', 0.5), openViewListModal: () => {}, showToast: () => {},
        dbOp: (task) => limit(task, 15000, slowError), dbOpStalled: (error) => !!error?.stalled,
        armLateCommit: (task, landed, undone) => { if (w.chance('no late', 0.04)) return false; task.then((result) => (result?.committed ? landed(result) : undone(null, result)), (error) => undone(error, null)).catch((error) => w.log('late ' + error.message)); return true; }, quietFailure() {}
    };
}
