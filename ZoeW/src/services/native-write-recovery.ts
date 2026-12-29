import { REGISTRY_RELEASES_ROOT, REGISTRY_PURGE_MAX_BYTES, boundedRegistryPurgeIntent, registryPurgeIntent, registryPurgeReceiptMatches } from '../domain/registry-purge-proof';
import { createLocalWriteJournal } from './write-journal';
import { TX_ROOT_READ_TIMEOUT_MS, txHoldServerValue, txReadServerValue, txReadWasRefused, txRestUrl, txSameValue } from './tx-outcome';
import { ledgerCompanionCopyState, ledgerCompanionState, ledgerJournalRecord, ledgerJournalUpdate, ledgerJournalWitness, ledgerRecordTokens, ledgerOpRing, ledgerRowProof } from '../domain/ledger';
import { txMutationSources } from './tx-disconnect';
import { captureClockOperation, getServerClockBounds, getServerNow } from '../core/clock';
import { elapsedSince } from '../core/elapsed';
import { appLocalStore, safeStoreGet, safeStoreRemove, safeStoreSet } from '../core/storage';
import { scanTransportIntent, scanTransportReceipt } from '../domain/scan-transport-proof';
import { SCAN_OPERATIONS_ROOT } from '../domain/scan-protocol';
import { unprovenWriteOwner } from '../domain/unproven-write';
import type { LedgerCompanion, LedgerJournalIntent } from '../domain/ledger';
import type { BackendAuth, BackendDatabase, BackendRecoveryNote, BackendRecoveryState, BackendReference, BackendSdk, BackendTransactionResult, BackendUpdateProof, BackendUpdater, CaughtFailure } from './backend-types';
import type { WriteJournalBase } from './write-journal';
import type { LedgerBucketView } from '../domain/statistics';
import { quietly } from '../core/quiet';

type NativeOp = { k: string; p: string[]; v?: unknown; x?: unknown };
interface NativeRow extends WriteJournalBase { ops: NativeOp[]; stage?: string; intent?: LedgerJournalIntent; hash?: string; refused?: boolean; proof?: BackendUpdateProof }
type NativeFailure = NonNullable<CaughtFailure> & { nativeUnsent?: boolean; receiptRefused?: boolean };
type NativeRecoveryState = BackendRecoveryState & { deferred: boolean; external: number; pendingSince: number | null; purged: boolean;
    round: () => Promise<void>; owes: (test: (op: NativeOp) => boolean) => boolean };
type TokenRing = Record<string, unknown>;
type TokenRecord = { op?: string; ops?: TokenRing | null };
type NativeReceipt = { uid?: unknown; hash?: unknown; at?: unknown };
type ClockOperation = { current: () => boolean };
type ConnectionLease = { current: () => boolean; watch: (onEnd: () => void) => () => void };
type CopyRoots = () => Promise<unknown[]>;
type NativeMutation = 'runTransaction' | 'set' | 'update';
export type NativeWriteRecovery = ReturnType<typeof createNativeWriteRecovery>;

const nativeRecoveryStates = new WeakMap<object, NativeRecoveryState>();
export const NATIVE_WRITE_RECEIPTS = 'zoew_write_receipts';
export const NATIVE_RECOVERY_RETRY_GAP_MS = 2000;
export const NATIVE_RECEIPT_RETENTION_MS = 2 * 86400000;
export const NATIVE_RECEIPT_PURGE_MAX = 500;
export const NATIVE_RECEIPT_PURGE_MARGIN_MS = 60000;
export const NATIVE_RECEIPT_PURGE_ROUNDS = 10;
export const NATIVE_RECEIPT_PURGE_GAP_MS = 86400000;
export const NATIVE_RECEIPT_PURGE_STAMP_KEY = 'zoew_receipt_purge_v1:';
const NATIVE_COPY_ROOTS = ['zoew_scan_history_cod_dod', 'zoew_recently_deleted_cod_dod'];

export function nativeWriteRecoveryState(db: BackendDatabase | null | undefined): BackendRecoveryState {
    return db && nativeRecoveryStates.get(db) || { blocked: 0, recovering: false, deferred: false, pending: 0, pendingSince: null };
}

export async function nativeRecoveryRound(db: BackendDatabase | null | undefined) {
    const state = db && nativeRecoveryStates.get(db);
    if (state) await state.round();
}

export function nativeScanUnsent(db: BackendDatabase | null | undefined, id: string) {
    const state = db && nativeRecoveryStates.get(db);
    return !!state && !state.pending && !state.owes((op) => op?.p?.[0] === SCAN_OPERATIONS_ROOT && op.p[1] === id);
}

export function createNativeWriteRecovery(sdk: BackendSdk, auth: BackendAuth, db: BackendDatabase, current: () => boolean,
    report: (note: BackendRecoveryNote) => void, leaseFactory: () => ConnectionLease) {
    const journal = createLocalWriteJournal<NativeRow>();
    const uid = (auth.currentUser && auth.currentUser.uid) as string;
    const root = sdk.ref(db);
    let endpointScope = String(root);
    try {
        const options = db && db.app && db.app.options || {};
        const configured = options.databaseURL || (options.projectId ? 'https://' + options.projectId + '-default-rtdb.firebaseio.com' : '');
        if (configured) {
            const raw = String(configured);
            const endpoint = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : 'https://' + raw);
            let namespace: string | undefined;
            const queryAt = raw.indexOf('?');
            if (queryAt >= 0) for (const segment of raw.slice(queryAt + 1).split('&')) {
                const pair = segment.split('=');
                if (pair.length === 2 && decodeURIComponent(pair[0]) === 'ns') namespace = decodeURIComponent(pair[1]);
            }
            if (namespace !== undefined || endpoint.origin !== new URL(endpointScope).origin) {
                endpointScope += '|database:' + endpoint.origin + (namespace !== undefined ? '?ns=' + encodeURIComponent(namespace) : '');
            }
        }
    } catch (e) { throw new Error('Database recovery scope unavailable'); }
    const scope = endpointScope + '|' + uid;
    const topic = 'firebase';
    const pendingStarts: number[] = [];
    const externalRows: NativeRow[] = [];
    const journaled = journal.available();
    const state: NativeRecoveryState = { blocked: 0, recovering: true, deferred: false, external: 0, pending: 0, pendingSince: null, purged: false,
        round: () => recovery, owes: (test) => journal.list(scope, topic).some((row) => row.ops.some(test)) };
    nativeRecoveryStates.set(db, state);
    const retired: Array<{ owner: string; ops: NativeOp[] }> = [];
    const changed = () => { if (current()) report({ blocked: state.blocked, retired: retired.splice(0) }); };
    const remove = (id: string) => journal.remove(scope, topic, id);
    const holdRow = (row: NativeRow) => {
        const owner = unprovenWriteOwner(row.ops, row.intent);
        if (owner && remove(row.opId)) retired.push({ owner, ops: row.ops });
        else state.blocked++;
    };
    const dropRefused = (row: NativeRow) => {
        if (remove(row.opId) && row.proof) retired.push({ owner: 'adjust', ops: row.ops });
    };
    const payloadHash = async (ops: NativeOp[]) => {
        const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(ops)));
        return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
    };
    const read = async (path: string, budgetMs?: number): Promise<unknown> => {
        if (!current()) throw new Error('Connection session changed');
        const ref = sdk.ref(db, path);
        const result = await txReadServerValue(txRestUrl(ref), budgetMs);
        if (!current()) throw new Error('Connection session changed');
        return result;
    };
    const receiptMatches = (receipt: unknown, row: NativeRow) => !!receipt && (receipt as NativeReceipt).uid === uid && (receipt as NativeReceipt).hash === row.hash;
    const purgeLike = (ops: NativeOp[]) => ops.some(op => op?.p?.[0] === REGISTRY_RELEASES_ROOT && op.v !== null
        || op?.p?.[0] === 'zoew_trash_consumptions' && (op?.v as { kind?: unknown } | null | undefined)?.kind === 'purge');
    const purgeRefused = (code: string) => Object.assign(new Error('Purge requires complete durable evidence'), { code, txOutcome: 'not-applied', noRetry: true, nativeUnsent: true });
    const sendAtomic = async (row: NativeRow, clockOperation?: ClockOperation): Promise<false | void> => {
        if (!current()) throw new Error('Connection session changed');
        const updates: Record<string, unknown> = {};
        for (const op of row.ops) updates[op.p.join('/')] = op.v;
        updates[NATIVE_WRITE_RECEIPTS + '/' + row.opId] = { uid, at: { '.sv': 'timestamp' }, hash: row.hash };
        const purge = boundedRegistryPurgeIntent(row.ops);
        if (purgeLike(row.ops) && !purge) {
            const legacy = registryPurgeIntent(row.ops);
            if (!legacy || legacy.receipts.some(receipt => receipt.v !== 1)) {
                const oversized = new TextEncoder().encode(JSON.stringify(row.ops)).byteLength > REGISTRY_PURGE_MAX_BYTES;
                throw purgeRefused(oversized ? 'write_purge_oversize' : 'write_purge_invalid');
            }
        }
        if (purge) {
            if (purge.receipts.some(receipt => receipt.releasedBy !== uid)) throw purgeRefused('permission_denied');
            if (new TextEncoder().encode(JSON.stringify(updates)).byteLength > REGISTRY_PURGE_MAX_BYTES) throw purgeRefused('write_purge_oversize');
        }
        if (clockOperation && !clockOperation.current()) { state.deferred = true; return false; }
        let started: Promise<void>;
        try { started = sdk.update(root, updates); } catch (e) { (e as NativeFailure).nativeUnsent = true; throw e; }
        try { await started; }
        catch (e) {
            if (!current()) throw e;
            if (!/permission[_ ]denied/i.test(String((e as NativeFailure).code || (e as NativeFailure).message))) {
                let receipt: unknown;
                try { receipt = await read(NATIVE_WRITE_RECEIPTS + '/' + row.opId); }
                catch (readError) {
                    if (purgeLike(row.ops)) throw Object.assign(new Error('Purge outcome needs verification'), {
                        code: 'write_recovery_pending', txOutcome: 'unknown', noRetry: true, cause: readError
                    });
                    throw readError;
                }
                if (!receiptMatches(receipt, row)) throw e;
                return;
            }
            let receipt: unknown;
            try { receipt = await read(NATIVE_WRITE_RECEIPTS + '/' + row.opId); }
            catch (readError) {
                if (!current() || !txReadWasRefused(readError)) {
                    row.refused = true;
                    if (!journal.put(row)) remove(row.opId);
                    throw Object.assign(new Error('Write outcome unknown'), { code: 'write_outcome_unknown', txOutcome: 'unknown', cause: e });
                }
                (e as NativeFailure).receiptRefused = true; throw e;
            }
            if (receiptMatches(receipt, row)) return;
            (e as NativeFailure).receiptRefused = true; throw e;
        }
    };
    const operationLock = <Result>(id: string, available: boolean, action: (allowed: boolean) => Promise<Result>): Promise<Result | null> => {
        const locks = typeof navigator !== 'undefined' && navigator.locks;
        if (!locks || typeof locks.request !== 'function') return action(false);
        if (available) return locks.request('zoew-write:' + id, { ifAvailable: true }, lock => lock ? action(true) : null);
        const lease = leaseFactory(); const controller = new AbortController();
        let endScope: (() => void) | undefined;
        const ended = new Promise<never>((_, reject) => { endScope = () => reject(Object.assign(new Error('Connection session changed'), { code: 'CONNECTION_SCOPE_CHANGED', txOutcome: 'unknown', noRetry: true })); });
        const stop = lease.watch(() => { controller.abort(); (endScope as () => void)(); });
        const running = locks.request('zoew-write:' + id, { signal: controller.signal }, () => Promise.race([action(true), ended]));
        running.finally(stop).catch(quietly('native-write-recovery'));
        ended.catch(quietly('native-write-recovery'));
        return running;
    };
    const identityBody = (value: object) => { const body: { op?: unknown; ops?: unknown } = { ...value }; delete body.op; delete body.ops; return body; };
    const identityOnlyCas = (op: NativeOp) => op.k === 'cas' && !!op.v && typeof op.v === 'object' && !Array.isArray(op.v)
        && !!op.x && typeof op.x === 'object' && !Array.isArray(op.x) && txSameValue(identityBody(op.v), identityBody(op.x));
    const plainCasRow = (row: NativeRow) => !row.hash && !row.intent && row.ops.every((op) => !(op.v && typeof op.v === 'object' && (op.v as { op?: unknown }).op) || identityOnlyCas(op));
    const recoverRow = async (row: NativeRow, canReplay: boolean, copyRoots?: CopyRoots) => {
        try { await settleRow(row, canReplay, copyRoots || copyRootsReader()); }
        catch (e) {
            if (!current() || (e as NativeFailure).code === 'CONNECTION_SCOPE_CHANGED') throw e;
            if (purgeLike(row.ops) && txReadWasRefused(e)) { state.blocked++; return; }
            if ((e as NativeFailure).receiptRefused || (row.hash || plainCasRow(row)) && txReadWasRefused(e)) { dropRefused(row); return; }
            if (txReadWasRefused(e) || (e as NativeFailure).noRetry || /permission[_ ]denied/i.test(String((e as NativeFailure).code || (e as NativeFailure).message))) { holdRow(row); return; }
            throw e;
        }
    };
    const purgeStampKey = NATIVE_RECEIPT_PURGE_STAMP_KEY + encodeURIComponent(scope);
    const purgeReceipts = async () => {
        if (state.purged || !current()) return;
        const clockOperation = captureClockOperation();
        if (!clockOperation.current()) return;
        if (elapsedSince(Number(safeStoreGet(appLocalStore, purgeStampKey))) < NATIVE_RECEIPT_PURGE_GAP_MS) return;
        const receiptsRef = sdk.ref(db, NATIVE_WRITE_RECEIPTS);
        const ownReceipts = typeof sdk.query === 'function' && typeof sdk.orderByChild === 'function' && typeof sdk.equalTo === 'function'
            ? sdk.query(receiptsRef, sdk.orderByChild('uid'), sdk.equalTo(uid)) : receiptsRef;
        if (!clockOperation.current()) return;
        state.purged = true;
        let snapshot: Awaited<ReturnType<BackendSdk['get']>>;
        try { snapshot = await sdk.get(ownReceipts); }
        catch (e) {
            if (clockOperation.current()) safeStoreSet(appLocalStore, purgeStampKey, Date.now());
            else state.purged = false;
            throw e;
        }
        if (!current()) return;
        if (!clockOperation.current()) { state.purged = false; return; }
        const receipts = (snapshot && typeof snapshot.val === 'function' ? snapshot.val() : null) as Record<string, NativeReceipt | null> | null;
        const bounds = getServerClockBounds();
        if (!bounds) { state.purged = false; return; }
        const cutoff = bounds.lowerMs - NATIVE_RECEIPT_RETENTION_MS - NATIVE_RECEIPT_PURGE_MARGIN_MS;
        const cap = NATIVE_RECEIPT_PURGE_MAX * NATIVE_RECEIPT_PURGE_ROUNDS;
        const expired: string[] = [];
        for (const id of Object.keys(receipts && typeof receipts === 'object' ? receipts : {})) {
            const receipt = (receipts as Record<string, NativeReceipt | null>)[id];
            if (!receipt || receipt.uid !== uid || typeof receipt.at !== 'number' || receipt.at >= cutoff) continue;
            if (expired.push(id) > cap) break;
        }
        const batch = expired.slice(0, cap);
        if (!clockOperation.current()) { state.purged = false; return; }
        safeStoreSet(appLocalStore, purgeStampKey, Date.now());
        for (let at = 0; at < batch.length; at += NATIVE_RECEIPT_PURGE_MAX) {
            if (!current()) return;
            if (!clockOperation.current()) {
                state.purged = false;
                safeStoreRemove(appLocalStore, purgeStampKey);
                return;
            }
            const updates: Record<string, null> = {};
            for (const id of batch.slice(at, at + NATIVE_RECEIPT_PURGE_MAX)) updates[NATIVE_WRITE_RECEIPTS + '/' + id] = null;
            await sdk.update(root, updates);
        }
        if (expired.length > cap && current()) safeStoreRemove(appLocalStore, purgeStampKey);
    };
    const copyRootsReader = () => {
        let roots: Promise<unknown[]> | null = null;
        return () => roots || (roots = Promise.all(NATIVE_COPY_ROOTS.map((path) => read(path, TX_ROOT_READ_TIMEOUT_MS))));
    };
    const companionState = async (companion: LedgerCompanion, copyRoots: CopyRoots) => {
        const held = ledgerCompanionState(await read(String(companion.path)), companion);
        if (held !== 'absent' || !(Number(companion.createdAt) > 0)) return held;
        return ledgerCompanionCopyState(await copyRoots(), companion);
    };
    const replay = async (op: NativeOp, updater: BackendUpdater) => {
        const ref = sdk.ref(db, op.p.join('/'));
        const release = await txHoldServerValue(sdk, ref);
        try { return await sdk.runTransaction(ref, updater); } finally { if (release) release(); }
    };
    const undoAppliedDelta = async (op: NativeOp, intent: LedgerJournalIntent) => {
        const undo: LedgerJournalIntent = { ...intent, token: String(intent.token).replace(/^op_/, 'op_r'), cod: -(Number(intent.cod) || 0), dod: -(Number(intent.dod) || 0), count: -(Number(intent.count) || 0) };
        delete undo.companion;
        const updater: BackendUpdater = Object.assign((latest: unknown) => {
            if (!current() || ledgerJournalWitness(latest, null, undo) === 'applied') return;
            return ledgerJournalUpdate(latest, undo);
        }, { txOutcomeWitness: (server: unknown, prior: unknown) => ledgerJournalWitness(server, prior, undo) });
        await replay(op, updater);
    };
    const rowProof = async (proof: BackendUpdateProof) => {
        const paths = proof.before.map(({ path }) => path);
        const values = await Promise.all(paths.map((path) => read(path)));
        return ledgerRowProof(Object.fromEntries(paths.map((path, index) => [path, values[index] as LedgerBucketView])), proof);
    };
    const settleRow = async (row: NativeRow, canReplay: boolean, copyRoots: CopyRoots) => {
        if (!current()) return;
        if (row.hash) {
            const clockOperation = captureClockOperation();
            if (await payloadHash(row.ops) !== row.hash) { if (current()) state.blocked++; return; }
            if (!current()) return;
            const scan = scanTransportIntent(row.ops);
            if (scan && scanTransportReceipt(scan, await read(SCAN_OPERATIONS_ROOT + '/' + scan.operation.id), uid)) {
                if (current()) remove(row.opId);
                return;
            }
            const purge = boundedRegistryPurgeIntent(row.ops) || registryPurgeIntent(row.ops);
            if (purge && purge.receipts.every(receipt => receipt.releasedBy === uid)) {
                const receipts = await Promise.all(purge.receipts.map(receipt => read(REGISTRY_RELEASES_ROOT + '/' + receipt.id)));
                if (!current()) return;
                if (receipts.every((receipt, index) => registryPurgeReceiptMatches(purge.receipts[index], receipt))) {
                    remove(row.opId);
                    return;
                }
            }
            const receipt = await read(NATIVE_WRITE_RECEIPTS + '/' + row.opId);
            if (!receiptMatches(receipt, row)) {
                if (receipt) { state.blocked++; return; }
                if (row.refused) { if (current()) dropRefused(row); return; }
                if (!clockOperation.current()) { state.deferred = true; return; }
                const bounds = getServerClockBounds();
                if (!clockOperation.current()) { state.deferred = true; return; }
                if (!bounds) { state.deferred = true; return; }
                const youngestAge = bounds.lowerMs - (row.queuedAt as number), oldestAge = bounds.upperMs - (row.queuedAt as number);
                if (!((row.queuedAt as number) > 0) || !Number.isFinite(youngestAge) || !Number.isFinite(oldestAge)
                    || oldestAge < 0 || youngestAge > NATIVE_RECEIPT_RETENTION_MS) {
                    const proven = row.proof ? await rowProof(row.proof) : null;
                    if (proven === 'applied') { if (current()) remove(row.opId); return; }
                    if (proven !== 'not-applied') { holdRow(row); return; }
                    row.queuedAt = clockOperation.current() ? getServerNow() : 0;
                    if (!current() || !clockOperation.current() || !journal.put(row)) { state.deferred = true; return; }
                } else if (youngestAge < 0 || oldestAge > NATIVE_RECEIPT_RETENTION_MS) { state.deferred = true; return; }
                if (await sendAtomic(row, clockOperation) === false) return;
            }
            if (current()) remove(row.opId);
            return;
        }
        let resolved = true;
        for (const op of row.ops) {
            const value = await read(op.p.join('/'));
            if (row.intent) {
                const intent = row.intent;
                const rootName = intent.bucket === 'daily' ? 'zoew_daily_revenue_cod_dod' : 'zoew_monthly_revenue_cod_dod';
                if (op.k !== 'cas' || op.p[0] !== rootName || !['ledger-event', 'revenue-delta'].includes(intent.kind)
                    || !/^op_[0-9a-z_]{5,37}$/.test(intent.token) || ledgerJournalRecord(op.v, intent)?.op !== intent.token) { resolved = false; continue; }
                const witnessed = ledgerJournalWitness(value, op.x, intent);
                if (intent.kind === 'revenue-delta' && intent.companion && typeof intent.companion === 'object') {
                    const held = await companionState(intent.companion, copyRoots);
                    if (witnessed === 'applied') {
                        if (held !== 'prior') continue;
                        if (!canReplay) { resolved = false; continue; }
                        await undoAppliedDelta(op, intent);
                        continue;
                    }
                    if (held !== 'holds') continue;
                }
                if (witnessed === 'applied') continue;
                const prepared = row.stage === 'prepared';
                if (!canReplay || !prepared && witnessed !== 'not-applied' && !txSameValue(value, op.x)) { resolved = false; continue; }
                const updater: BackendUpdater = Object.assign((latest: unknown) => {
                    if (!current() || ledgerJournalWitness(latest, op.x, intent) === 'applied') return;
                    if (!prepared && ledgerJournalWitness(latest, op.x, intent) !== 'not-applied' && !txSameValue(latest, op.x)) return;
                    const before = latest === undefined ? null : JSON.parse(JSON.stringify(latest));
                    const next = ledgerJournalUpdate(latest, intent);
                    if (next !== undefined) {
                        row.stage = 'sent'; row.ops = [{ k: 'cas', p: op.p, x: before, v: next }];
                        if (!journal.put(row)) throw Object.assign(new Error('Write journal unavailable'), { code: 'write_journal_unavailable', noRetry: true });
                    }
                    return next;
                }, { txOutcomeWitness: (server: unknown, prior: unknown) => ledgerJournalWitness(server, prior, intent) });
                const result = await replay(op, updater);
                if (result && (result.committed || ledgerJournalWitness(result.snapshot?.val(), op.x, intent) === 'applied')) continue;
                resolved = false; continue;
            }
            if (txSameValue(value, op.v)) continue;
            const token = (op.v && typeof op.v === 'object' && (op.v as TokenRecord).op) as string | undefined;
            if (token && value && ((value as TokenRecord).op === token || (value as TokenRecord).ops && ((value as TokenRecord).ops as TokenRing)[token])) continue;
            if (canReplay && op.k === 'cas' && token && txSameValue(value, op.x)) {
                const result = await replay(op, latest => {
                    if (!current() || !txSameValue(latest, op.x)) return;
                    return op.v;
                });
                const latest = result && result.snapshot && result.snapshot.val() as TokenRecord | null;
                if (result && result.committed || latest && (latest.op === token || latest.ops && latest.ops[token])) continue;
            }
            if (token && !identityOnlyCas(op)) resolved = false;
        }
        if (current()) { if (resolved) remove(row.opId); else holdRow(row); }
    };
    let recovery: Promise<void> = Promise.resolve();
    let rerun = false;
    let deferredRetry: ReturnType<typeof setTimeout> | null = null;
    const scheduleDeferredRetry = () => {
        if (deferredRetry || !state.deferred || !current()) return;
        deferredRetry = setTimeout(() => {
            deferredRetry = null;
            if (!state.deferred || !current() || state.recovering) return;
            if ((navigator.onLine as boolean) === false) { scheduleDeferredRetry(); return; }
            runRecovery();
        }, NATIVE_RECOVERY_RETRY_GAP_MS);
    };
    const reverify = () => {
        if (state.recovering) { rerun = true; return; }
        runRecovery();
    };
    const runRecovery = () => {
        state.recovering = true;
        state.deferred = false;
        state.blocked = 0;
        state.external = 0;
        externalRows.length = 0;
        recovery = (async () => {
        try {
            if (!journaled) return;
            const rows = journal.list(scope, topic);
            const companion = (row: NativeRow) => !!(row.intent && row.intent.companion);
            const copyRoots = copyRootsReader();
            const identityRow = (row: NativeRow) => !row.hash && !row.intent && row.ops.some(identityOnlyCas);
            for (const row of rows.filter(identityRow).concat(rows.filter(row => !identityRow(row) && !companion(row)), rows.filter(companion))) {
                if (!current()) return;
                const result = await operationLock(row.opId, true, async allowed => { await recoverRow(row, allowed, copyRoots); return true; });
                if (result === null) { externalRows.push(row); state.external++; }
            }
            for (const external of externalRows) {
                await operationLock(external.opId, false, async allowed => {
                    const row = journal.list(scope, topic).find(r => r.opId === external.opId);
                    if (row) await recoverRow(row, allowed, copyRoots);
                });
                state.external = Math.max(0, state.external - 1);
            }
            externalRows.length = 0;
        } catch (e) { if (current()) state.deferred = true; }
        finally {
            state.recovering = false;
            changed();
            if (rerun && current()) { rerun = false; runRecovery(); }
            else if (state.deferred) scheduleDeferredRetry();
            else if (journaled && !state.blocked && current()) purgeReceipts().catch(quietly('native-write-recovery'));
        }
        })();
        return recovery;
    };
    runRecovery();
    const verified = async () => {
        for (;;) {
            const round = recovery;
            await round;
            if (round !== recovery) continue;
            if (!state.deferred || !current()) return;
            await new Promise(resolve => setTimeout(resolve, NATIVE_RECOVERY_RETRY_GAP_MS));
            if (!current()) return;
            if ((navigator.onLine as boolean) === false) continue;
            if (!state.recovering) runRecovery();
        }
    };
    const retry = () => { if (!state.recovering) runRecovery(); return verified(); };
    const discard = async () => {
        const out = { count: 0, paths: [] as string[] };
        if (!journaled) return out;
        let rows: NativeRow[] = [];
        try { rows = journal.list(scope, topic); } catch (e) { rows = []; }
        for (const listed of rows) {
            if (!current()) return out;
            await operationLock(listed.opId, true, async () => {
                const row = journal.list(scope, topic).find(r => r.opId === listed.opId);
                if (!row || !current()) return;
                for (const op of row.ops) out.paths.push(op.p.join('/'));
                remove(row.opId);
                out.count++;
            });
        }
        if (current()) runRecovery();
        return out;
    };
    const mutate = (method: NativeMutation, ref: BackendReference, value: unknown, options?: { applyLocally?: boolean } | BackendUpdateProof, ownedPath?: string): Promise<unknown> => {
        if (!journaled) {
            if (method === 'update' && options) return Promise.reject(Object.assign(new Error('Write journal unavailable'), { code: 'write_journal_unavailable', txOutcome: 'not-applied', noRetry: true }));
            if (method === 'update') {
                const path = ownedPath === undefined ? new URL(String(ref)).pathname.split('/').filter(Boolean).map(decodeURIComponent) : String(ownedPath).split('/').filter(Boolean);
                const ops = Object.keys(value as object).map(key => ({ k: 'set', p: path.concat(key.split('/')), v: (value as Record<string, unknown>)[key] }));
                if (purgeLike(ops)) return Promise.reject(purgeRefused('write_journal_unavailable'));
            }
            return method === 'runTransaction' ? sdk.runTransaction(ref, value as BackendUpdater, options as { applyLocally?: boolean }) : sdk[method](ref, value as Record<string, unknown>);
        }
        const opId = 'native_' + crypto.randomUUID().replace(/-/g, '');
        const source: { promise: Promise<unknown> | null } = { promise: null };
        let verifyAfter = false;
        const startedAt = performance.now();
        pendingStarts.push(startedAt);
        state.pending++;
        state.pendingSince = pendingStarts[0];
        const running = operationLock(opId, false, async () => {
            await verified();
            if (!current() || state.blocked) throw Object.assign(new Error('Write outcome needs verification'), { code: 'write_recovery_pending', noRetry: true, txOutcome: 'not-applied' });
            for (const external of externalRows) {
                await operationLock(external.opId, false, async allowed => {
                    const row = journal.list(scope, topic).find(r => r.opId === external.opId);
                    if (row) await recoverRow(row, allowed);
                });
            }
            state.external = 0;
            if (!current() || state.blocked) throw Object.assign(new Error('Write outcome needs verification'), { code: 'write_recovery_pending', noRetry: true, txOutcome: 'not-applied' });
            const path = ownedPath === undefined ? new URL(String(ref)).pathname.split('/').filter(Boolean).map(decodeURIComponent)
                : String(ownedPath).split('/').filter(Boolean);
            const clockOperation = captureClockOperation();
            const row: NativeRow = { v: 1, scope, topic, opId, sentAfter: 0, stage: 'sent', queuedAt: clockOperation.current() ? getServerNow() : 0, ops: [] };
            if (method === 'runTransaction' && (value as BackendUpdater).connectionIntent) row.intent = (value as BackendUpdater).connectionIntent as LedgerJournalIntent;
            const persist = () => {
                if (!clockOperation.current()) row.queuedAt = 0;
                if (!current() || !journal.put(row)) throw Object.assign(new Error('Write journal unavailable'), { code: 'write_journal_unavailable', noRetry: true });
            };
            try {
                let result: BackendTransactionResult | undefined;
                if (method === 'runTransaction') {
                    let needsAnchor = false;
                    const updater: BackendUpdater = Object.assign((prior: unknown) => {
                        if (!current()) return;
                        const record = row.intent && ledgerJournalRecord(prior, row.intent);
                        if (record && typeof record === 'object' && !ledgerRecordTokens(record).length) {
                            const tagged = { ...record, op: (row.intent as LedgerJournalIntent).token, ops: ledgerOpRing(record, (row.intent as LedgerJournalIntent).token) };
                            row.stage = 'prepared'; row.ops = [{ k: 'cas', p: path, x: JSON.parse(JSON.stringify(prior)),
                                v: (row.intent as LedgerJournalIntent).bucket === 'daily' ? tagged : { ...(prior as object), [(row.intent as LedgerJournalIntent).key]: tagged } }];
                            persist(); needsAnchor = true; return;
                        }
                        const before = prior === undefined ? null : JSON.parse(JSON.stringify(prior));
                        const next = (value as BackendUpdater)(prior);
                        if (next !== undefined && (value as BackendUpdater).txAdvisory !== true) { row.stage = 'sent'; row.ops = [{ k: 'cas', p: path, x: before, v: next }]; persist(); }
                        return next;
                    }, value as BackendUpdater);
                    for (let attempt = 0; attempt < 3; attempt++) {
                        needsAnchor = false;
                        source.promise = sdk.runTransaction(ref, updater, options as { applyLocally?: boolean });
                        result = await source.promise as BackendTransactionResult;
                        if (!needsAnchor) break;
                        const anchor = 'op_a' + crypto.randomUUID().replace(/-/g, '');
                        try {
                            source.promise = sdk.runTransaction(ref, latest => {
                                if (!current()) return;
                                const record = ledgerJournalRecord(latest, row.intent as LedgerJournalIntent);
                                if (!record || typeof record !== 'object' || ledgerRecordTokens(record).length) return;
                                const tagged = { ...record, op: anchor, ops: ledgerOpRing(record, anchor) };
                                return (row.intent as LedgerJournalIntent).bucket === 'daily' ? tagged : { ...(latest as object), [(row.intent as LedgerJournalIntent).key]: tagged };
                            }, options as { applyLocally?: boolean });
                            await source.promise;
                        } catch (e) {
                            if (!current() || (e as NativeFailure).noRetry || /permission[_ ]denied/i.test(String((e as NativeFailure).code || (e as NativeFailure).message))) throw e;
                        }
                    }
                    if (needsAnchor) throw Object.assign(new Error('Ledger identity initialization needs retry'), { code: 'write_recovery_pending', noRetry: true, txOutcome: 'not-applied' });
                    if (!current() && row.stage === 'prepared') throw Object.assign(new Error('Connection session changed'), { code: 'CONNECTION_SCOPE_CHANGED', txOutcome: 'unknown', noRetry: true });
                } else {
                    row.ops = method === 'update' ? Object.keys(value as object).map((key) => ({ k: 'set', p: path.concat(key.split('/')), v: (value as Record<string, unknown>)[key] }))
                        : [{ k: 'set', p: path, v: value }];
                    if (row.ops.some((op) => op.p[0] === NATIVE_WRITE_RECEIPTS)) throw new Error('Write receipt path is reserved');
                    if (method === 'update' && options) row.proof = options as BackendUpdateProof;
                    row.hash = await payloadHash(row.ops);
                    persist();
                    await sendAtomic(row);
                    result = undefined;
                }
                remove(opId);
                return result;
            } catch (e) {
                const sdkAborted = method === 'runTransaction' && !(e as NativeFailure).noRetry && (e as NativeFailure).txOutcome === undefined && e instanceof Error
                    && /^[a-z_]+$/.test(e.message) && e.message !== 'disconnect';
                if (method === 'runTransaction' && ((value as BackendUpdater).txAdvisory === true || plainCasRow(row)) || sdkAborted || (e as NativeFailure).nativeUnsent || (e as NativeFailure).txOutcome === 'not-applied' || /permission[_ ]denied|write_journal_unavailable/i.test(String(e && ((e as NativeFailure).code || (e as NativeFailure).message)))) remove(opId);
                else if (row.ops.length && current()) verifyAfter = true;
                throw e;
            }
        });
        running.finally(() => {
            pendingStarts.splice(pendingStarts.indexOf(startedAt), 1);
            state.pending = Math.max(0, state.pending - 1);
            state.pendingSince = pendingStarts[0] ?? null;
            if (verifyAfter && current()) reverify();
        }).catch(quietly('native-write-recovery'));
        txMutationSources.set(running, source);
        return running;
    };
    return { uid, retry, discard, mutate, current };
}
