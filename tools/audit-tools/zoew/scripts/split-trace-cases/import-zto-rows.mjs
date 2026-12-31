/** `importZtoListRows()` ៖ batch commit · ការបញ្ចូលម្តងមួយ (ផ្លូវស្របគ្នា) · timeout · ដាច់បណ្តាញ · ប្តូរ session · បិទតាម ZTO។ */
export default {
    entry: 'importZtoListRows',
    quiet: ['quietFailure', 'getZoneDateKey', 'captureZtoSession', 'captureClockOperation', 'getServerNow', 'anyDbListenerViewIsStale', 'dailyScopeLoaded', 'ztoStatusFeatureConfig'],
    world(w) {
        const calm = w.chance('calm', 0.6);
        let lostAt = !calm && w.chance('lost?', 0.4) ? w.now + w.roll('lost') ** 2 * 45000 : Infinity;
        let clockAt = !calm && w.chance('clock?', 0.3) ? w.now + w.roll('clock') ** 2 * 45000 - 200 : Infinity;
        const offlineAt = !calm && w.chance('offline?', 0.2) ? w.now + w.roll('offline') * 40000 - 500 : Infinity;
        let staleAt = !calm && w.chance('stale?', 0.1) ? w.now + w.roll('stale') * 3000 - 500 : Infinity;
        const backend = w.pick('backend', 'firebase', 'supabase', 'supabase', 'supabase-old');
        const slow = w.chance('slow', 0.25);
        const answer = (name, value) => w.wait(slow && w.chance(name + ' slow', 0.08) ? 40000 : 10 + w.roll(name + ' ms') * 900, value);
        const refuse = (name, share, message, more = {}) => { if (w.chance(name + ' refuse', share)) throw Object.assign(new Error(message), more); };
        const code = (n) => 'TEST' + String(1000 + n);
        const rowOf = (n, more = {}) => ({ key: code(n), barcode: code(n), phone: '0' + w.pick('phone', '11', '12', '13') + '000000', cod: n, dod: 0, from: w.pick('from', 'VN', 'CN', ''),
            stampMs: w.chance('stamp', 0.85) ? w.now - Math.floor(w.roll('age') * 4) * 86400000 : 0, closedAtZto: w.chance('closed', 0.4), signedAt: w.now - 5000, signedOnly: w.chance('signedOnly', 0.2), ...more });
        const fresh = Array.from({ length: Math.floor(w.roll('fresh') * 14) }, (_, n) => rowOf(n));
        const existing = Array.from({ length: Math.floor(w.roll('existing') * 5) }, (_, n) => rowOf(100 + n));
        const result = w.chance('no result', 0.04) ? null : { rows: w.chance('no rows', 0.05) ? [] : [{}], signedRows: w.chance('signed rows', 0.5) ? [{}] : null, from: '2027-01-01', to: '2027-01-15' };
        let asked = 0, loaded = w.chance('scope', 0.8);
        const statuses = ['applied', 'applied', 'applied', 'applied', 'replayed', 'taken', 'bad_request', 'stale', 'in_progress', 'odd'];
        const ztoState = { ztoListSyncInFlight: w.chance('busy', 0.03), ztoListSyncResult: result };
        const trouble = (name) => { if (calm || !w.chance(name + ' trouble', 0.4)) return; w.pick(name + ' which', () => { lostAt = w.now; }, () => { clockAt = w.now; }, () => { staleAt = w.now; }, () => { ztoState.ztoListSyncInFlight = true; }, () => { ztoState.ztoListSyncResult = { rows: [] }; })(); };
        return {
            navigator: { get onLine() { return w.now < offlineAt; } },
            ztoState,
            dataState: { scanHistory: [], deletedItems: [], dailyPickupData: {} },
            firebaseState: { db: {}, auth: { currentUser: { uid: 'u1' } }, fb: backend === 'firebase' ? w.pick('no backend', {}, {}, {}, null) : backend === 'supabase' ? { __supabase: true, commitScanOperations() {} } : { __supabase: true } },
            ZTO_LIST_IMPORT_MAX: 12, ZTO_LIST_IMPORT_CONCURRENCY: 3, VIEW_NOT_MEASURABLE_TEXT: 'V', ZTO_SYNC_VIEW_KEYS: ['h'], DB_LISTENER_KEY_DAILY_PICKUP: 'p',
            SCAN_COMMIT_NOT_STARTED: new Set(['stale', 'bad_request']), ztoListSignedProbe: new Map([[1, 1]]), ztoListSignedEvidence: new Map([[2, 2]]),
            captureZtoSession: () => ({ current: () => w.now < lostAt, ownsLock: () => w.now < lostAt + 20000 }),
            captureClockOperation: () => ({ current: () => w.now < clockAt }), getServerNow: () => w.now,
            quietFailure() {}, showToast() {}, setZtoListSyncNote() {}, renderZtoListSyncPreview() {}, noteKnownOrigins() {}, warnPendingScans() {}, refreshCurrentHistoryView() {}, debouncedRenderAfterHistorySync() {},
            dailyScopeLoaded: () => loaded && w.now < staleAt, dailyArchiveNote: () => w.pick('archive note', null, 'N'), requestDailyArchive: () => w.chance('archive', 0.7),
            waitDailyArchive: async () => { await answer('archive'); trouble('archive'); loaded = w.chance('scope later', 0.8); }, anyDbListenerViewIsStale: () => w.now >= staleAt,
            classifyZtoListRows: () => ({ fresh: asked && w.chance('fewer', 0.05) ? fresh.slice(1) : fresh, existing }),
            ztoListCloseTargets: (rows) => rows.filter((row) => row.closedAtZto).map((row) => ({ key: row.key, code: row.barcode })),
            saveBarcodeOrigins: async (rows) => { await answer('origins'); refuse('origins', 0.1, 'origins'); return rows.length % 3; },
            lookupApiIsPalm: () => w.seed % 2 === 0, ztoStatusFeatureConfig: () => ({}),
            askInApp: async (text, ok, holds) => { await answer('ask'); trouble('ask'); asked++; return w.chance('yes', 0.95) && holds(); },
            isBarcodeAlreadyUsed: (code) => w.chance('used ' + code, 0.08), getZoneDateKey: (at) => new Date(at).toISOString().slice(0, 10),
            ztoListImportProof: (one, row) => (row.closedAtZto && w.chance('proof ' + row.key, 0.7) ? { provider: 'zto', identity: row.key } : undefined),
            importPickupEpoch: async (date) => { await answer('epoch ' + date); refuse('epoch ' + date, 0.02, 'epoch'); return 3; },
            preparePendingScan: (barcode, cod, dod, birth, ...rest) => { refuse('prepare ' + barcode, 0.02, 'prepare'); return { id: 'E-' + barcode, record: { v: w.pick('v ' + barcode, 1, 2), createdAt: birth }, rest: rest.length }; },
            notePendingScan: (one) => refuse('note ' + one.id, 0.02, 'note'), finishPendingScan: (one) => w.chance('finish ' + one.id, 0.9), releasePendingScan() {}, releasePendingScanAfter() {}, scanEvidenceRefusalText: (e) => 'R ' + e.message,
            pendingScanIsCurrent: (one) => w.chance('evidence current ' + one.id, 0.7), cancelScanOperation() {}, ztoListCloseStamp: (row, birth) => (row.closedAtZto ? birth + 1 : 0),
            scanCommitItem: async (one, phone, locker, closed, id) => { refuse('item ' + one.id, 0.02, 'item'); return { scope: 's', birth: one.record.createdAt, closed, id }; }, generateUniqueId: () => 'ID',
            commitScanBatchOnServer: async (db, items) => { await answer('commit'); refuse('commit', 0.04, 'commit'); return w.chance('unsupported', 0.05) ? null : items.map((item, n) => ({ opId: 'op' + n, targetId: 't' + n, status: w.pick('status', ...statuses),
                holderVerified: w.chance('holder', 0.9), collectedSaved: w.chance('collected', 0.9), pickupSaved: w.chance('pickup', 0.9) })); },
            scanVerdictAt: (out, n) => out[n], persistZtoImportVerdict: () => w.pick('persist', 'stored', 'stored', 'stored', 'full'), settleLateScanAnswer() {},
            claimBarcodeInRegistry: async (code) => { await answer('claim ' + code); refuse('claim ' + code, 0.04, 'claim'); return w.pick('claim ' + code, 'claimed', 'claimed', 'claimed', 'claimed', 'claimed', 'taken', 'unknown'); },
            releaseLateBarcodeClaim() {}, releaseBarcodesInRegistry() {}, dropOptimisticBarcode() {},
            addOrUpdateEntry: async (code) => { await answer('save ' + code); refuse('save ' + code, 0.06, 'save', { scanReleaseHandled: w.chance('handled ' + code, 0.5) }); return w.pick('saved ' + code, true, true, true, true, false, undefined); },
            markZtoListRowPickedUp: async (code) => { await answer('mark ' + code); return w.chance('marked ' + code, 0.9); }, finishScanImportCollected: async (one) => { await answer('collected ' + one.id); },
            armLateWrite: (write, landed, undo) => { write.then(landed, undo).catch((error) => w.log('late ' + error.message)); },
            autoCloseBarcodeFromZto: async () => { await answer('close'); return w.pick('closed', true, true, false, undefined); }, setZtoPickupVerdict() {}
        };
    },
    lane: (line) => /TEST\d+/.exec(line)?.[0] || '',
    run: async (entry, w) => {
        const first = entry();
        if (w.chance('twice', 0.12)) { await w.wait(w.roll('gap') * 600); w.log('ចុចម្តងទៀត'); await entry(); }
        return first;
    },
    final: (g) => [g.ztoState, g.ztoListSignedProbe, g.ztoListSignedEvidence]
};
