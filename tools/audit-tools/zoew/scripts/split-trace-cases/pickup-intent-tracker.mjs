/** `pickupIntentTracker()` ៖ journal «យករួច» មួយ ៖ រៀបចំ · ចាប់ផ្តើមបិទ · ទទួលស្គាល់ · ភ្ជាប់ការស្តារ · បោះបង់ · បញ្ចប់ · session ឬនាឡិកាប្តូរពាក់កណ្តាលផ្លូវ។ */
const METHODS = ['prepare', 'prepare', 'startClose', 'startClose', 'applyClose', 'originalCloseAborted', 'closeTime', 'acknowledgedClose', 'stampTransition', 'start', 'startPhoneMove',
    'bindRestore', 'confirm', 'cancel', 'setItem', 'add', 'note', 'note', 'abort', 'release', 'finish', 'finish', 'context'];
export default {
    entry: 'pickupIntentTracker',
    quiet: ['barcodeEntriesOf', 'pickupBarcodeKey', 'getServerNow', 'generateUniqueId', 'captureClockOperation', 'getPickupPhoneKey', 'pickupCloseTimestamp', 'pickupCloseBasis'],
    world(w) {
        const calm = w.chance('calm', 0.45);
        const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
        let live = true, clockLost = false, ids = 0;
        const trouble = (name) => { if (!calm && w.chance(name + ' trouble', 0.06)) w.pick(name + ' how', () => { live = false; }, () => { clockLost = true; }, () => { live = true; clockLost = false; })(); };
        const journal = [];
        const codes = ['A1', 'A2', 'A3'].slice(0, 1 + Math.floor(w.roll('codes') * 3));
        const item = { id: 'item1', scanDate: '2027-01-01', phone: '011', barcodes: codes.map((code) => ({ code, isClosed: w.chance('closed ' + code, 0.3), ...(w.chance('transition ' + code, 0.3) ? { pickupTransition: { intent: 'pk0001', at: 1 } } : {}) })) };
        const keys = codes.map((code) => 'k' + code);
        const entryOf = (id) => journal.find((one) => one.id === id);
        const dataState = { scanHistory: [copy(item)] };
        w.isCurrent = () => { trouble('current'); return live; };
        w.item = item; w.keys = keys;
        w.peek = () => ({ journal, dataState });
        return {
            dataState, pickupPageOwner: 'page',
            barcodeEntriesOf: (barcodes) => (Array.isArray(barcodes) ? barcodes : []).map((barcode, index) => ({ barcode, index })),
            pickupBarcodeKey: (code) => (code ? 'k' + code : ''), getServerNow: () => w.now, generateUniqueId: () => 'id_' + String(++ids).padStart(4, '0'),
            captureClockOperation: () => ({ current: () => !clockLost }), getPickupPhoneKey: (one) => 'p' + (one && one.phone), pickupCloseTimestamp: () => 1234,
            pickupCloseBasis: (one, barcode) => (one && barcode ? { prior: barcode.isClosed ? 1 : 0, code: barcode.code } : null),
            tellMoneyOutcome: () => {}, readPickupJournal: () => journal.map((one) => copy(one)),
            patchPickupJournalEntry: (id, patch) => { const one = entryOf(id); if (!one || !calm && w.chance('patch fails', 0.08)) return false; Object.assign(one, copy(patch)); return true; },
            removePickupJournalEntry: (id) => { const at = journal.findIndex((one) => one.id === id); if (at >= 0) journal.splice(at, 1); return at >= 0 && (calm || !w.chance('remove fails', 0.05)); },
            createPickupClosePlan: (entry, one, desiredClosed, whole, at) => (w.chance('no plan', 0.1) ? null : { desiredClosed, whole, at, targets: entry.keys.map((key) => ({ key, closed: w.chance('target closed ' + key, 0.3), prior: 0 })) }),
            applyPickupClosePlan: () => ({ kind: w.pick('apply kind', 'conflict', 'apply', 'apply', 'noop') }),
            pickupClosePlanValid: () => w.chance('plan valid', 0.7), pickupContextIsCurrent: () => w.chance('context current', 0.9),
            pickupCloseAcknowledgedKeys: () => w.pick('ack keys', null, ['kA1'], ['kA1', 'kA2']), pickupCloseBasisSame: () => w.chance('basis same', 0.6),
            pickupClosePlanState: () => w.pick('plan state', { kind: 'conflict' }, { kind: 'ok', marks: [{ key: 'kA1', closed: true }] }),
            stampPickupTransition: () => w.chance('stamped', 0.8),
            acquirePickupIntent: async () => { await w.wait(20); trouble('acquire'); if (!calm && w.chance('acquire throws', 0.08)) throw new Error('lock'); return w.chance('locked', 0.8); },
            releasePickupIntent: () => {},
            beginPickupIntent: (date, wanted, itemId, more) => { if (w.chance('begin fails', 0.08)) return null; journal.push({ id: more.id, stage: 'prepared', owner: 'page', keys: [...wanted], date, item: itemId, uid: 'u1', scope: 's', kind: more.kind }); return more.id; },
            capturePickupContext: async (date) => { await w.wait(30); trouble('capture'); if (!calm && w.chance('capture throws', 0.06)) throw new Error('capture'); return { date, epoch: 3, uid: 'u1', scope: 's', presentKeys: keys.filter((key) => w.chance('present ' + key, 0.7)) }; },
            readPickupTruthViews: async () => { await w.wait(40); return { history: [], trash: [] }; },
            pickupTruthMarks: (date, wanted) => wanted.map((key) => ({ key, closed: w.chance('truth closed ' + key, 0.5) })),
            commitPickupMarks: async () => { await w.wait(50); trouble('commit'); return w.chance('commit ok', 0.8); },
            pickupRestorePlanValid: () => w.chance('restore valid', 0.7), admitPickupKeys: () => w.chance('admitted', 0.8), addPickupIntentKeys: () => w.chance('added', 0.85),
            notePickupIntentDone: () => {},
            endPickupIntent: (id, value) => Promise.resolve(value).then((settled) => { w.log('end value ' + id + ' ' + JSON.stringify(settled)); const at = journal.findIndex((one) => one.id === id); if (at >= 0 && settled === true) journal.splice(at, 1); return settled === true; })
        };
    },
    async run(entry, w) {
        const tracker = entry(w.isCurrent, w.chance('no item', 0.1) ? undefined : 'item1', w.pick('kind', undefined, undefined, 'restore', 'phone'));
        const steps = 6 + Math.floor(w.roll('steps') * 10);
        const out = (name, value) => w.log(name + ' ➜ ' + (value && typeof value.then === 'function' ? 'promise' : JSON.stringify(value)));
        const gate = () => { let open; const promise = new Promise((resolve) => { open = resolve; }); return { promise, open }; };
        const applied = () => ({ commit: w.pick('commit value', true, false, gate().promise, Promise.resolve(true)), ...(w.chance('own pickup commit', 0.3) ? { pickupCommit: Promise.resolve(w.chance('pc', 0.7)) } : {}),
            marks: [{ key: 'kA1', closed: w.chance('mark closed', 0.8), phoneKey: 'p011' }], ...(w.chance('existing only', 0.2) ? { existingOnly: true } : {}), ...(w.chance('reverted', 0.1) ? { reverted: true } : {}) });
        for (let n = 0; n < steps; n++) {
            const name = n === 0 && w.chance('prepare first', 0.9) ? 'prepare' : w.pick('method', ...METHODS);
            let value;
            if (name === 'prepare') value = await tracker.prepare('2027-01-01', w.chance('all keys', 0.7) ? w.keys : w.keys.slice(0, 1), w.chance('existing', 0.2), w.chance('closing', 0.3) ? w.keys.slice(0, 1) : []);
            else if (name === 'startClose') value = tracker.startClose(w.item, w.chance('desired', 0.7), w.chance('whole', 0.3), w.pick('at', 0, 0, 5000, -1, 1.5));
            else if (name === 'applyClose' || name === 'acknowledgedClose') value = tracker[name](w.item);
            else if (name === 'originalCloseAborted') value = tracker.originalCloseAborted(w.pick('result', { committed: false }, { committed: true }, null, undefined));
            else if (name === 'stampTransition') value = tracker.stampTransition(w.item, w.item.barcodes);
            else if (name === 'start') value = tracker.start(w.chance('start plan', 0.5) ? { desiredClosed: true, targets: [] } : null, w.chance('phone', 0.5) ? 'p011' : undefined);
            else if (name === 'startPhoneMove') value = tracker.startPhoneMove('p012');
            else if (name === 'bindRestore') value = tracker.bindRestore(w.chance('consumption', 0.8) ? { token: 't', targetId: 'x' } : null, { id: 'f' }, w.chance('other item', 0.1) ? { ...w.item, id: 'item2' } : w.item, w.chance('bind all', 0.7) ? w.keys : w.keys.slice(0, 1));
            else if (name === 'confirm') value = tracker.confirm(w.keys);
            else if (name === 'setItem') value = tracker.setItem('item' + Math.floor(w.roll('set item') * 3));
            else if (name === 'add') value = tracker.add(w.pick('add date', '2027-01-01', '2027-01-02'), w.keys);
            else if (name === 'note') value = tracker.note(w.chance('no applied', 0.1) ? null : applied());
            else if (name === 'finish') value = await tracker.finish(w.pick('collected', undefined, true, Promise.resolve(true), false));
            else value = tracker[name]();
            out(name, value);
            await w.wait(5);
        }
    },
    final: (g, w) => w.peek()
};
