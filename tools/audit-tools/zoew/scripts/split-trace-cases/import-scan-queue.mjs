/** `importScanQueue()` ៖ batch commit · ការបញ្ចូលម្តងមួយ (ផ្លូវស្របគ្នា) · timeout · ដាច់បណ្តាញ · ប្តូរ session ឬម្ចាស់ជួរ · កញ្ចប់ត្រឡប់មកជួរវិញ។ */
export default {
    entry: 'importScanQueue',
    quiet: ['quietFailure', 'getZoneDateKey', 'getServerNow', 'must', 'failureOf', 'ownerIsLive', 'captureClockOperation'],
    tools: '{ swapOwner() { owner = { swapped: true }; }, dropRun() { importRun = null; }, view: () => [entries, importRun === null, owner] }',
    world(w) {
        const calm = w.chance('calm', 0.5);
        const backend = w.pick('backend', 'firebase', 'supabase', 'supabase', 'supabase-old');
        const slow = w.chance('slow', 0.3);
        const answer = async (name, value) => { await w.wait(slow && w.chance(name + ' slow', 0.1) ? 40000 : 10 + w.roll(name + ' ms') * 900); trouble(name); return value; };
        const refuse = (name, share, message) => { if (w.chance(name + ' refuse', share)) throw new Error(message); };
        const offlineAt = !calm && w.chance('offline?', 0.25) ? w.now + w.roll('offline') ** 2 * 20000 - 300 : Infinity;
        const fb = w.chance('no fb', 0.03) ? null : backend === 'firebase' ? {} : backend === 'supabase' ? { __supabase: true, commitScanOperations() {} } : { __supabase: true };
        const firebaseState = { db: {}, authGeneration: 1, fb };
        const entries = Array.from({ length: Math.floor(w.roll('rows') * 22) }, (_, n) => ({ code: 'TEST' + (1000 + n), key: 'TEST' + (1000 + n), phone: '0' + w.pick('phone', '11', '12', '13', '14') + '000000', cod: n, dod: 0,
            from: w.pick('from', 'VN', 'CN', ''), state: w.pick('state', 'found', 'found', 'found', 'found', 'found', 'missing', 'failed', 'wait'), src: w.chance('old source', 0.03) ? 'sheet' : 'zto', note: 'n', tries: 1 }));
        const freeSome = () => entries.forEach((row) => { if (w.chance('freed ' + row.code, 0.6)) row.freed = true; });
        function trouble(name) {
            if (calm || !w.chance(name + ' trouble', 0.06)) return;
            w.pick(name + ' which', () => { firebaseState.db = {}; }, () => { firebaseState.authGeneration++; }, () => { firebaseState.fb = { other: 1 }; }, () => w.tools.swapOwner(), () => w.tools.dropRun(),
                freeSome, freeSome, freeSome, () => entries.forEach((row) => { if (w.chance('found ' + row.code, 0.3)) row.state = 'found'; }))();
        }
        const statuses = ['applied', 'applied', 'applied', 'applied', 'replayed', 'taken', 'bad_request', 'stale', 'in_progress', 'odd'];
        const scanQueueState = { rows: [], importing: false, progress: '' };
        return {
            navigator: { get onLine() { return w.now < offlineAt; } },
            firebaseState, scanQueueState, entries, importRun: w.chance('busy', 0.03) ? {} : null, owner: { me: 1 },
            SCAN_COMMIT_NOT_STARTED: new Set(['stale', 'bad_request']), SCAN_QUEUE_MODE: 'queue', SCAN_QUEUE_IMPORT_MAX: w.pick('ceiling', 200, 200, 12),
            sessionUserActionAllowed: () => w.chance('allowed', 0.97), writeLocked: () => w.chance('locked', 0.03), adoptOwner() {}, dropUsedEntries: () => w.pick('dropped', 0, 0, 2),
            currentScanSource: () => 'zto', sheetLookupConnected: () => w.chance('sheet', 0.5), scanQueueActive: () => w.chance('active', 0.7), pumpScanQueueLookups() {},
            publishScanQueue: (save) => w.log('publish ' + save + ' ' + scanQueueState.progress + ' ' + entries.map((one) => one.state + one.note).join('|')),
            captureClockOperation: () => ({ current: () => w.chance('clock', 0.97) }), getServerNow: () => w.now, getZoneDateKey: (at) => 'D' + Math.floor(at / 86400000),
            quietFailure() {}, showToast() {}, noteKnownOrigins() {}, warnPendingScans() {}, refreshCurrentHistoryView() {}, must: (one) => one, failureOf: (error) => error, ownerIsLive: () => w.chance('owner live', 0.97),
            isBarcodeAlreadyUsed: (code) => w.chance('used ' + code, 0.08), generateUniqueId: () => 'ID', settleLateScanAnswer() {},
            preparePendingScan: (code) => { refuse('prepare ' + code, 0.02, 'prepare'); return { id: 'E-' + code, record: { id: 'R-' + code, createdAt: 5 } }; },
            notePendingScan: (one) => refuse('note ' + one.id, 0.02, 'note'), finishPendingScan: (one) => w.chance('finish ' + one.id, 0.9), releasePendingScan() {}, releasePendingScanAfter() {},
            scanEvidenceRefusalText: (error) => 'R ' + error.message, pendingScanIsCurrent: (one) => w.chance('current ' + one.id, 0.7), cancelScanOperation() {},
            scanCommitItem: async (one) => { refuse('item ' + one.id, 0.02, 'item'); if (w.chance('item waits', 0.1)) await answer('item'); return { of: one.id }; },
            commitScanBatchOnServer: async (db, items) => { await answer('commit'); refuse('commit', 0.05, 'commit'); return w.chance('unsupported', 0.06) ? null : items.map(() => ({ status: w.pick('status', ...statuses) })); },
            scanVerdictAt: (out, n) => out[n], scansClosedElsewhere: (codes) => new Set(codes.filter((code) => w.chance('elsewhere ' + code, 0.4))),
            withTimeout: (work, ms, text) => new Promise((resolve, reject) => { const timer = w.timer(() => reject(new Error(text)), ms); work.then((value) => { w.cancel(timer); resolve(value); }, (error) => { w.cancel(timer); reject(error); }); }),
            claimBarcodeInRegistry: async (code) => { await answer('claim ' + code); refuse('claim ' + code, 0.05, 'claim'); return w.pick('claim ' + code, 'claimed', 'claimed', 'claimed', 'claimed', 'claimed', 'taken', 'unknown'); },
            releaseLateBarcodeClaim() {}, addOrUpdateEntry: async (code) => { await answer('save ' + code); refuse('save ' + code, 0.06, 'save'); return w.pick('saved ' + code, true, true, true, true, false, undefined); },
            armLateWrite: (write, landed, undo) => { write.then(landed, undo).catch((error) => w.log('late ' + error.message)); },
            saveBarcodeOrigins: async () => { await answer('origins'); refuse('origins', 0.1, 'origins'); }
        };
    },
    lane: (line) => /TEST\d+/.exec(line.startsWith('publish') ? '' : line)?.[0] || '',
    run: async (entry, w) => {
        const first = entry();
        if (w.chance('twice', 0.12)) { await w.wait(w.roll('gap') * 600); w.log('ចុចម្តងទៀត'); await entry(); }
        return first;
    },
    final: (g, w) => [g.scanQueueState, w.tools.view()]
};
