/** `claimAndCleanupItem()` ៖ យករួច (shop · palm) · ត្រឡប់ (តាមអាយុ · តាម ZTO) ៖ claim ➜ transaction ➜ ធុងសំរាម ➜ លុយ ➜ journal · timeout · ប្តូរ session · ជួរប្តូរ។ */
const DAY = 86400000;
export default {
    entry: 'claimAndCleanupItem',
    quiet: ['captureClockOperation', 'getServerNow', 'getServerClockBounds', 'captureTrashGenerationOwner', 'barcodeHoldMs', 'dbOpStalled', 'parseTimestampFromId', 'getFormattedDate', 'collectedDayOfStamp', 'pickupBarcodeKey', 'captureConnectionOperation', 'trashMoveWitness', 'trashSendTracker'],
    world(w) {
        const calm = w.chance('calm', 0.55);
        const reason = w.pick('reason', 'close', 'close', 'abandon');
        const id = 'id_' + (w.now - 30 * DAY);
        const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
        const slow = w.chance('slow', 0.2);
        let lost = false, clockLost = false;
        const firebaseState = { db: { d: 1 }, authGeneration: 1, auth: { currentUser: { uid: 'u1' } } };
        let mode = w.pick('mode', 'palm', 'palm', 'api', 'api', 'manual', '');
        const trouble = (name) => {
            if (calm || !w.chance(name + ' trouble', 0.12)) return;
            w.pick(name + ' which', () => { lost = true; }, () => { firebaseState.db = { d: 2 }; }, () => { firebaseState.authGeneration++; }, () => { clockLost = true; }, () => { mode = mode === 'palm' ? 'api' : 'palm'; })();
        };
        const answer = async (name, value) => { await w.wait(slow && w.chance(name + ' slow', name === 'tx' ? 0.6 : 0.25) ? 40000 : 10 + w.roll(name + ' ms') * 900); trouble(name); return value; };
        const refuse = (name, share, message, more = {}) => { if (!calm && w.chance(name + ' refuse', share)) throw Object.assign(new Error(message), more); };
        const barcodes = Array.from({ length: 1 + Math.floor(w.roll('barcodes') * 4) }, (_, n) => ({ code: 'TEST' + (100 + n), createdAt: w.now - Math.floor(w.roll('age') * 20) * DAY, cod: n + 0.005, dod: '2',
            isClosed: w.chance('closed', reason === 'close' ? 0.85 : 0.1), closedAt: w.now - Math.floor(w.roll('closed at') * 12) * DAY, ...(w.chance('restored', 0.1) ? { restoredAt: w.now - DAY } : {}), ...(w.chance('claimed', 0.06) ? { trashClaim: 'other', trashClaimAt: w.now } : {}) }));
        const row = { id, phone: '011000000', scanDate: '2027-01-01', ...(w.chance('created', 0.8) ? { createdAt: w.now - w.pick('born', 15, 15, 15, 3) * DAY } : {}), ...(w.chance('counted', 0.9) ? { count: barcodes.length } : {}),
            isClosed: w.chance('row closed', reason === 'close' ? 0.5 : 0.05), barcodes: w.chance('no barcodes', 0.03) ? undefined : w.chance('barcode map', 0.05) ? { ...barcodes } : barcodes, ...(w.chance('clear', 0.03) ? { clearClaim: 'c' } : {}), ...(w.chance('restoring', 0.03) ? { restoreClaim: 'r' } : {}) };
        const codes = barcodes.map((one) => one.code);
        const returnedAt = new Map(codes.map((code) => [code, w.now - Math.floor(w.roll('returned at') * 20) * DAY]));
        const opts = reason === 'abandon' || w.chance('odd opts', 0.15) ? w.pick('opts', undefined, null, { hold: codes.slice(0, 1) }, { codes }, { codes: codes.slice(1), returnedAt }, { codes, returnedAt }) : undefined;
        w.args = [w.chance('bad id', 0.02) ? 'a/b' : id, reason, opts];
        const journalMax = w.chance('journal full', 0.03) ? 0 : 50;
        const operation = { journal: new Map(), scope: 's', journalId: 'j', trashGeneration: 1, trashTargetId: null, deletedAt: 0 };
        const inFlight = new Set(w.chance('busy', 0.03) ? [id] : []);
        const slowError = () => Object.assign(new Error('Database operation timed out'), { stalled: true });
        const limit = (work, ms, error) => new Promise((resolve, reject) => { const timer = w.timer(() => reject(error()), ms); work.then((value) => { w.cancel(timer); resolve(value); }, (reasonOf) => { w.cancel(timer); reject(reasonOf); }); });
        let server = row, tries = 0;
        const sdk = { ref: (db, path) => path, runTransaction: async (path, updater) => {
            w.log('runTransaction ' + path + ' witness ' + typeof updater.txOutcomeWitness);
            if (w.chance('null first', 0.2)) w.log('ពិន្ទុ null ' + JSON.stringify(updater(null)));
            await answer('tx');
            if (!calm && w.chance('row changed', 0.12)) server = { ...server, note: 'x' };
            if (!calm && w.chance('barcode changed', 0.08) && Array.isArray(server?.barcodes)) { server = copy(server); server.barcodes[0].closedAt = w.pick('new closed', 0, w.now); }
            if (w.chance('row left', 0.03)) server = null;
            const rounds = w.pick('rounds', 1, 1, 1, 2);
            let next;
            for (let n = 0; n < rounds; n++) { next = updater(copy(server)); w.log('ជួរ ' + JSON.stringify(next)); }
            if (updater.txOutcomeWitness) w.log('ភស្តុតាង ' + updater.txOutcomeWitness(copy(server)) + ' ' + updater.txOutcomeWitness(next ?? null));
            const partner = next !== undefined && updater.txPartner && w.chance('partner', 0.5);
            if (partner) w.log('ដៃគូ ' + updater.txPartner.path + ' ' + JSON.stringify(updater.txPartner.next(null)));
            trouble('tx landed');
            refuse('tx', slow ? 0.3 : 0.12, 'tx', { txOutcome: w.pick('outcome', 'not-applied', 'unknown', undefined) });
            return { committed: next !== undefined && !(!calm && w.chance('not committed', slow ? 0.25 : 0.06)), ...(partner ? { partner: true } : {}) };
        } };
        firebaseState.fb = sdk;
        const world = {
            window: { ZoeErrors: w.chance('no reporter', 0.05) ? undefined : {} }, ZoeErrors: { capture: (error, more) => w.log('capture ' + error.message + ' ' + JSON.stringify(more)) },
            firebaseState, dataState: { scanHistory: [row], deletedItems: [] }, ztoState: {}, cleanupInFlight: inFlight, CLEANUP_JOURNAL_MAX: journalMax,
            ABANDON_AGE_MS: 7 * DAY, TRASH_WRITE_SLOW_NOTICE_MS: 4000, LOCK_STALL_RELEASE_MS: 60000, CLEANUP_STAGE_SLOT: 'slot', CLEANUP_STAGE_FLIP: 'flip',
            sessionVerificationRequired: () => w.chance('verify', 0.02), captureClockOperation: () => ({ current: () => !clockLost }), getServerNow: () => w.now,
            getServerClockBounds: () => (clockLost ? null : { lowerMs: w.now - 1000, upperMs: w.now + 1000 }), cleanupClockIsTrustworthy: () => w.chance('trusted', 0.97),
            rowOperationActive: () => w.chance('row busy', 0.02), collectedSettleHeld: () => w.chance('settle held', 0.02), readCleanupJournal: () => { if (w.chance('journal unread', 0.03)) throw new Error('journal'); return []; },
            getShopZtoTrashMode: () => mode, getManualZtoTrashMode: () => (mode === 'palm' ? 'manual' : mode), cleanupClaimJournaled: () => false,
            beginTrashClaim: () => ({ token: 'T1', start: async () => { await answer('start'); refuse('start', 0.04, 'start'); }, settle: async (used) => { w.log('settle ' + used); await answer('settle'); } }),
            beginCleanupOperation: (one) => { inFlight.add(one); return operation; }, releaseCleanupOperation: (one) => { if (one) inFlight.delete(one); },
            captureTrashGenerationOwner: () => (w.seed % 40 === 0 ? null : { sdk }), trashGenerationOwnerCurrent: () => !lost,
            patchCleanupJournalEntry: () => refuse('patch', 0.05, 'patch'), noteCleanupJournalEntry: () => refuse('note', 0.05, 'note'), markCleanupJournalLive: () => refuse('live', 0.03, 'live'),
            markCleanupJournalStage: () => refuse('stage', 0.05, 'stage'), clearCleanupJournalEntry: () => refuse('clear', 0.08, 'clear'),
            trashClaimHeldByOther: (one) => one.trashClaim === 'other', trashClaimOwned: (one) => one.trashClaim === 'T1', trashMoveWitness: (token, moved) => () => token + moved().map((one) => one.code).join(),
            stripTrashClaim: (one) => { delete one.trashClaim; delete one.trashClaimAt; }, barcodeHoldMs: () => (7 + (w.seed % 3)) * DAY,
            barcodeCloseIsRipe: (one, at) => !!one && !!one.isClosed && at - one.closedAt > 2 * DAY, barcodeAbandonIsRipe: (one, born, at, hold) => !!one && !one.isClosed && at - (one.createdAt || born) > hold, barcodeReturnCounts: (one, born, at) => !!one && at > (one.createdAt || born || 0),
            collectedRetentionCutoffKey: () => 'D' + Math.floor(w.now / DAY - 7), collectedDayOfStamp: (at) => (at ? 'D' + Math.floor(at / DAY) : ''), pickupBarcodeKey: (code) => (w.seed % 30 === 0 ? '' : 'k' + code), collectedMarkValueOf: (one) => ({ c: Number(one.cod), d: Number(one.dod) }),
            readRestoreServerNode: async (api, db, path) => { await answer('read'); refuse('read', 0.05, 'fetch failed'); if (path.includes('history')) return w.chance('gone', 0.03) ? null : copy(server);
                const one = barcodes.find((x) => path.endsWith(x.code)); return w.pick('collected', { c: Number(one.cod), d: 2 }, { c: Number(one.cod), d: 2 }, { c: Number(one.cod), d: 2 }, { c: 99, d: 2 }, { c: Number(one.cod), d: 9 }, { c: Number(one.cod), d: 2, e: 1 }, null, [1, 2]); },
            claimTrashBarcodes: async (one, token, choose) => {
                const seen = copy(server), picked = [...choose(copy(server), w.now)]; await answer('claim');
                const again = [...choose(seen, w.now)]; w.log('ជ្រើស ' + picked + ' ' + again);
                const state = w.chance('claim fails', calm ? 0.02 : 0.15) ? w.pick('claim state', 'none', 'idle', 'busy', 'failed', 'stale') : again.length ? 'claimed' : 'idle';
                if (state !== 'claimed') return { state, codes: [] };
                server = copy(server); Object.values(server.barcodes).forEach((x) => { if (again.includes(x.code)) { x.trashClaim = token; x.trashClaimAt = w.now; } });
                return { state, codes: again, source: w.chance('no source', 0.02) ? undefined : copy(server) };
            },
            prepareCleanupTrashGeneration: async () => { await answer('generation'); refuse('generation', 0.04, 'generation'); return w.chance('generation ok', 0.95); },
            prepareCleanupClaim: (one, why, whole, partial, how) => { refuse('prepare', 0.04, 'prepare'); const from = copy(partial || whole); return { id: one, reason: why, ...(w.chance('journal id', 0.8) ? { journalId: 'j' } : {}), ...(w.chance('claim id', 0.8) ? { claim: 'T1' } : {}),
                trashItem: { ...from, id: 'trash_' + one, deletedAt: w.now, trashGeneration: 4, trashMode: w.pick('trash mode', how, '') }, ...(w.chance('epoch', 0.3) ? { pickupDate: '2027-01-02', pickupResetEpoch: w.pick('epoch', 3, 'x'), pickupUid: 'u1' } : {}) }; },
            trashPartner: (one, next) => ({ path: one, next }), showTrashCopy: (item) => { world.dataState.deletedItems.push(item); refuse('show', 0.02, 'show'); },
            trashSendTracker: () => ({ claim: (work) => work, holds: () => w.chance('holds', 0.3) }), claimCleanupTrashSlot: async () => { await answer('slot'); refuse('slot', 0.35, 'slot', w.chance('final', 0.5) ? { noRetry: true } : {}); return w.chance('slot ours', 0.93); },
            retryAsync: async (work, times) => { for (tries = 1; ; tries++) { try { return await work(); } catch (error) { if (error.noRetry || tries >= times) throw error; await w.wait(1500); } } }, notifyIfSlow: (work) => work, captureConnectionOperation: () => ({}),
            restoreClaimedItemToScanHistory: async () => { await answer('return'); refuse('return', 0.4, 'return'); }, awaitReturnedItem: () => w.chance('awaits', 0.4), tellMoneyOutcome() {},
            deductCleanupRevenue: async () => { await answer('deduct'); refuse('deduct', 0.05, 'deduct'); return w.pick('deduct', 'deducted', 'deducted', 'deducted', 'deducted', 'stale', 'unread', 'unproven'); }, settleCleanupDeduction: async () => { await answer('flip'); refuse('flip', 0.04, 'flip'); return w.chance('flipped', 0.9); },
            dbOp: (work) => limit(work, 15000, slowError), dbOpStalled: (error) => !!error?.stalled, settleLockWithin: (work, ms) => limit(work, ms, () => new Error('lock')).catch((error) => { if (error.message !== 'lock') throw error; w.log('lock ដោះ'); }),
            armLateCommit: (work, landed, undone) => { work.then((result) => (result.committed ? landed(result) : undone(null, result)), (error) => undone(error)).catch((error) => w.log('late ' + error.message)); }, cleanupReadFailureTransient: (error) => /fetch/.test(error.message), quietFailure() {}
        };
        return world;
    },
    run: (entry, w) => entry(...w.args),
    final: (g) => [g.dataState.deletedItems, [...g.cleanupInFlight]]
};
