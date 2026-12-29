import type { CleanupLedgerPrior, CleanupRevenue, CleanupCurrent, CleanupLedgerNode, CleanupLedgerUpdater, CleanupLedgerMonths, CleanupTrash, CleanupFailure, CleanupJournalRecord } from './cleanup-types';
import { barcodeEntriesOf, normalizeBarcodesOf, stampTrashPolicy } from './barcode';
import type { DeletedParcelRow } from './parcel';
import { firebaseState, dataState } from '../core/state';
import { isActiveRestoreClaim } from './restore-claim';
import { DB_LISTENER_KEY_DELETED, DB_LISTENER_KEY_DAILY_REVENUE } from '../core/text';
import { getServerNow, cleanupClockIsTrustworthy, getServerClockBounds } from '../core/clock';
import type { LedgerBucketView } from './statistics';
import { ledgerRecordTokens, ledgerEventToken, ledgerOpRing, ledgerMonthTrimmed, ledgerTokenSeen, commitLedgerEventStep, ledgerDedOf } from './ledger';
import type { BackendSdk, BackendDatabase, BackendReference } from '../services/backend-types';
import { dbOp, retryAsync, dbOpStalled } from '../services/network';
import { shopScope } from '../core/shop-scope';
import { readRestoreServerNode } from '../services/server-node';
import { patchCleanupJournalEntry, CLEANUP_STAGE_LEDGER, CLEANUP_LEDGER_KEYED, readCleanupJournal, cleanupJournalClaimMatches, CLEANUP_STAGE_UNDO, clearCleanupJournalEntry, noteCleanupLedgerTry, CLEANUP_LEDGER_RETRY_MAX, cleanupJournalLive } from './cleanup-journal';
import type { LedgerAmounts } from './ledger';
import { captureConnectionOperation } from '../services/connection-flow';
import { cleanupHistoryForRecovery } from './cleanup-collected';
import { cleanupTrashLifecycleMatches, cleanupTrashCodes, cleanupBarcodesBackInHistory, cleanupScanDateOf, cleanupEventAt, cleanupEventAmounts, cleanupReadFailureTransient } from './cleanup-row';
import { dbListenerViewIsStale } from '../services/listener-health';
import { quietFailure } from '../core/quiet';
import { fieldsOf } from '../core/check';

export const CLEANUP_NO_PRIOR: CleanupLedgerPrior = { d: [], m: [] };

export function markCleanupTrashDeducted(trashItem: DeletedParcelRow): Promise<'claimed' | 'flipped' | 'gone'> {
    const codes = cleanupTrashCodes(trashItem);
    let claimed = false;
    const flipSdk = firebaseState.fb, flipDb = firebaseState.db;
    if (!flipSdk || !flipDb) throw new TypeError('CLEANUP_FLIP_BACKEND_MISSING');
    return flipSdk.runTransaction(flipSdk.ref<DeletedParcelRow>(flipDb, `zoew_recently_deleted_cod_dod/${trashItem.id}`), (current) => {
        claimed = false;
        if (current === null || current === undefined) return null;
        if (typeof current !== 'object' || !cleanupTrashLifecycleMatches(current, trashItem)) return;
        if (current.restoreClaim && isActiveRestoreClaim(current.restoreClaim)) {
            claimed = true;
            return;
        }
        normalizeBarcodesOf(current);
        if (Array.isArray(current.barcodes)) {
            current.barcodes = current.barcodes.map((b) => (b && codes.has(b.code) ? { ...b, isDeducted: true } : b));
        }
        stampTrashPolicy(current, current.trashMode || 'local');
        return current;
    }).then((result) => {
        if (claimed) return 'claimed';
        const value = result && result.committed && result.snapshot ? result.snapshot.val() : null;
        return value ? 'flipped' : 'gone';
    });
}

function cleanupLedgerUnanchored(record: LedgerBucketView | null | undefined): record is LedgerBucketView {
    return !!record && typeof record === 'object' && !ledgerRecordTokens(record).length;
}

async function anchorCleanupLedger(api: BackendSdk, anchorDb: BackendDatabase, daily: boolean, scanDate: string, current: CleanupCurrent) {
    const ymKey = String(scanDate).substring(0, 7);
    const anchor = 'op_a' + ledgerEventToken(scanDate, getServerNow() + '|' + Math.random(), daily ? 'd' : 'm').slice(4);
    const ref: BackendReference<CleanupLedgerNode> = api.ref(anchorDb, daily ? `zoew_daily_revenue_cod_dod/${scanDate}` : 'zoew_monthly_revenue_cod_dod');
    const update: CleanupLedgerUpdater = (latest) => {
        if (!current()) return undefined;
        if (daily) return cleanupLedgerUnanchored(latest) ? { ...latest, op: anchor, ops: ledgerOpRing(latest, anchor) } : undefined;
        const months = latest && typeof latest === 'object' ? latest as CleanupLedgerMonths : null;
        if (!months || ledgerMonthTrimmed(months, ymKey) || !cleanupLedgerUnanchored(months[ymKey])) return undefined;
        return { ...months, [ymKey]: { ...months[ymKey], op: anchor, ops: ledgerOpRing(months[ymKey], anchor) } };
    };
    update.txOutcomeWitness = (server) => {
        const record = daily ? server : server && typeof server === 'object' ? fieldsOf(server)[ymKey] : null;
        if (!record || typeof record !== 'object') return null;
        return ledgerTokenSeen(record, anchor) ? 'applied' : 'not-applied';
    };
    try {
        await dbOp(api.runTransaction(ref, update));
    } catch (e) { quietFailure('cleanup-ledger', e); }
}

export async function cleanupLedgerPrior(scanDate: string): Promise<CleanupLedgerPrior> {
    const priorDb = firebaseState.db;
    const priorGeneration = firebaseState.authGeneration;
    const priorScope = shopScope();
    const api = firebaseState.fb;
    const current = () => firebaseState.db === priorDb && firebaseState.authGeneration === priorGeneration && shopScope() === priorScope;
    if (!api || !priorDb) throw new TypeError('CLEANUP_PRIOR_BACKEND_MISSING');
    const read = () => Promise.all([
        readRestoreServerNode(api, priorDb, `zoew_daily_revenue_cod_dod/${scanDate}`),
        readRestoreServerNode(api, priorDb, `zoew_monthly_revenue_cod_dod/${String(scanDate).substring(0, 7)}`)
    ]);
    let records = await read();
    if (!current()) throw new Error('CLEANUP_SESSION_CHANGED');
    const anchors = [0, 1].filter(index => cleanupLedgerUnanchored(records[index]));
    if (anchors.length) {
        await Promise.all(anchors.map(index => anchorCleanupLedger(api, priorDb, index === 0, scanDate, current)));
        if (!current()) throw new Error('CLEANUP_SESSION_CHANGED');
        records = await read();
        if (!current()) throw new Error('CLEANUP_SESSION_CHANGED');
    }
    return { d: ledgerRecordTokens(records[0]), m: ledgerRecordTokens(records[1]) };
}

export async function deductCleanupLedgerKeyed(trashItem: CleanupTrash, rev: CleanupRevenue | null | undefined, prior: CleanupLedgerPrior | null | undefined): Promise<string> {
    const ledgerDb = firebaseState.db;
    const ledgerGeneration = firebaseState.authGeneration;
    const at = cleanupEventAt(trashItem);
    if (!at || !rev || !/^[a-zA-Z0-9_-]{1,64}$/.test(trashItem.id)) return 'refused';
    const amounts = cleanupEventAmounts(rev);
    const monthly = await commitLedgerEventStep('monthly', rev.scanDate, trashItem.id, at, 'deduct', amounts, prior ? prior.m : null);
    if (firebaseState.db !== ledgerDb || firebaseState.authGeneration !== ledgerGeneration) return 'stale';
    if (monthly.state === 'restored') return 'deducted';
    if (monthly.state !== 'applied' && monthly.state !== 'already') return monthly.state;
    const daily = await commitLedgerEventStep('daily', rev.scanDate, trashItem.id, at, 'deduct', amounts, prior ? prior.d : null);
    if (daily.state === 'applied' || daily.state === 'already' || daily.state === 'restored') return 'deducted';
    return (daily.state as string) === 'refused' ? 'failed' : daily.state;
}

export async function deductCleanupRevenue(itemId: string, trashItem: CleanupTrash, rev: CleanupRevenue): Promise<string> {
    const priorDb = firebaseState.db;
    const priorGeneration = firebaseState.authGeneration;
    let prior;
    try {
        prior = await cleanupLedgerPrior(rev.scanDate);
        if (firebaseState.db !== priorDb || firebaseState.authGeneration !== priorGeneration) return 'stale';
        if (!patchCleanupJournalEntry(trashItem.id, { stage: CLEANUP_STAGE_LEDGER, ledger: CLEANUP_LEDGER_KEYED, prior }, trashItem)) return 'failed';
        const stored = readCleanupJournal().find(entry => entry.trashItem.id === trashItem.id && cleanupJournalClaimMatches(entry, trashItem));
        if (!stored || stored.stage !== CLEANUP_STAGE_LEDGER || stored.ledger !== CLEANUP_LEDGER_KEYED || JSON.stringify(stored.prior) !== JSON.stringify(prior)) return 'failed';
    } catch (priorError) {
        if (firebaseState.db !== priorDb || firebaseState.authGeneration !== priorGeneration) return 'stale';
        return cleanupReadFailureTransient(priorError as CleanupFailure) && readCleanupJournal().some(entry => entry.trashItem.id === trashItem.id && cleanupJournalClaimMatches(entry, trashItem)) ? 'unread' : 'failed';
    }
    return deductCleanupLedgerKeyed(trashItem, rev, null);
}

export async function undoCleanupLedgerKeyed(trashItem: CleanupTrash, rev: CleanupRevenue | null | undefined, prior: CleanupLedgerPrior, uprior: CleanupLedgerPrior | null | undefined): Promise<string> {
    const at = cleanupEventAt(trashItem);
    if (!at || !rev) return 'unknown';
    const daily = await commitLedgerEventStep('daily', rev.scanDate, trashItem.id, at, 'undo', null, prior.d);
    let amounts: LedgerAmounts | null = null;
    let evidence: string[] | null = null;
    if (daily.state === 'applied') {
        amounts = daily.entry;
    } else if (daily.state === 'already') {
        if (!daily.undo) return 'done';
        amounts = daily.entry || cleanupEventAmounts(rev);
    } else if (daily.state === 'absent') {
        amounts = cleanupEventAmounts(rev);
        evidence = prior.m;
    } else {
        return (daily.state as string) === 'refused' ? 'failed' : daily.state;
    }
    const monthly = await commitLedgerEventStep('monthly', rev.scanDate, trashItem.id, at, 'undo', amounts, uprior ? uprior.m : null, evidence);
    if (monthly.state === 'applied' || monthly.state === 'already' || monthly.state === 'absent') return 'done';
    return (monthly.state as string) === 'refused' ? 'failed' : monthly.state;
}

export async function undoCleanupRevenue(entry: CleanupJournalRecord): Promise<string> {
    const trashItem = entry.trashItem;
    const rev = entry.revenue;
    const rerun = entry.stage === CLEANUP_STAGE_UNDO;
    let uprior = entry.uprior || CLEANUP_NO_PRIOR;
    if (!rerun) {
        const priorDb = firebaseState.db;
        const priorGeneration = firebaseState.authGeneration;
        try {
            if (!rev) throw new TypeError('CLEANUP_REVENUE_MISSING');
            uprior = await cleanupLedgerPrior(rev.scanDate);
            if (firebaseState.db !== priorDb || firebaseState.authGeneration !== priorGeneration) return 'stale';
            if (!patchCleanupJournalEntry(trashItem.id, { stage: CLEANUP_STAGE_UNDO, uprior }, trashItem)) return 'failed';
            const stored = readCleanupJournal().find(candidate => candidate.trashItem.id === trashItem.id && cleanupJournalClaimMatches(candidate, trashItem));
            if (!stored || stored.stage !== CLEANUP_STAGE_UNDO || JSON.stringify(stored.uprior) !== JSON.stringify(uprior)) return 'failed';
        } catch (priorError) {
            return firebaseState.db !== priorDb || firebaseState.authGeneration !== priorGeneration ? 'stale' : 'failed';
        }
    }
    return undoCleanupLedgerKeyed(trashItem, rev, entry.prior || CLEANUP_NO_PRIOR, rerun ? uprior : null);
}

export function cleanupLedgerResult(trashId: string, state: string, expectedTrash?: DeletedParcelRow | null, expectedScope?: string) {
    if (state === 'done' || state === 'deducted') {
        clearCleanupJournalEntry(trashId, expectedTrash, expectedScope);
        return '';
    }
    if (state === 'stale') return '';
    if (state !== 'unknown' && state !== 'refused' && noteCleanupLedgerTry(trashId, expectedTrash, expectedScope) < CLEANUP_LEDGER_RETRY_MAX) return '';
    const entry = readCleanupJournal().find(candidate => candidate.trashItem.id === trashId && cleanupJournalClaimMatches(candidate, expectedTrash, expectedScope));
    if (entry && entry.unverifiedReported === true) return '';
    patchCleanupJournalEntry(trashId, { unverifiedReported: true }, expectedTrash, expectedScope);
    return 'unverified';
}

export async function settleCleanupDeduction(itemId: string, trashItem: CleanupTrash, rev: CleanupRevenue | null | undefined, decideGone: boolean, entry?: CleanupJournalRecord): Promise<boolean | string> {
    const settleDb = firebaseState.db;
    const settleGeneration = firebaseState.authGeneration;
    const settleIsCurrent = () => firebaseState.db === settleDb && firebaseState.authGeneration === settleGeneration;
    let verdict;
    try {
        verdict = await retryAsync(() => (settleIsCurrent() ? dbOp(markCleanupTrashDeducted(trashItem)) : Promise.reject(Object.assign(new Error('Cleanup session changed'), { noRetry: true }))), 3, 1500, captureConnectionOperation());
    } catch (flipErr) {
        return false;
    }
    if (!settleIsCurrent()) return false;
    if (verdict === 'flipped') return true;
    if (verdict === 'claimed' || !decideGone) return false;
    if (dataState.deletedItems.some((t) => t && t.id === trashItem.id)) return false;
    const history = entry ? await cleanupHistoryForRecovery(entry.id, trashItem) : dataState.scanHistory;
    if (!history || !settleIsCurrent()) return false;
    const back = cleanupBarcodesBackInHistory(trashItem, history);
    if (back === null) return false;
    if (back && rev && entry) return undoCleanupRevenue(entry);
    return true;
}

export const CLEANUP_KEY_SWEEP_GRACE_MS = 10 * 60 * 1000;

export const CLEANUP_KEY_SWEEP_BATCH = 4;

export const cleanupKeySweepInFlight = new Set<string | undefined>();

export function runCleanupLedgerKeySweep() {
    if (!firebaseState.db || !firebaseState.fb || !cleanupClockIsTrustworthy()) return;
    if (dbListenerViewIsStale(DB_LISTENER_KEY_DELETED) || dbListenerViewIsStale(DB_LISTENER_KEY_DAILY_REVENUE)) return;
    const bounds = getServerClockBounds();
    if (!bounds) return;
    const now = bounds.lowerMs;
    const days = dataState.dailyRevenueData && typeof dataState.dailyRevenueData === 'object' ? dataState.dailyRevenueData : {};
    let journaled: string[] = [];
    try { journaled = readCleanupJournal().map((e) => e.trashItem.id); } catch (journalErr) { quietFailure('cleanup-ledger', journalErr); }
    let started = 0;
    for (const item of dataState.deletedItems) {
        if (started >= CLEANUP_KEY_SWEEP_BATCH) return;
        if (!item || typeof item.id !== 'string' || (item.trashReason !== 'returned' && item.trashReason !== 'remove')) continue;
        const at = cleanupEventAt(item);
        if (!at || now - at < CLEANUP_KEY_SWEEP_GRACE_MS) continue;
        if (journaled.indexOf(item.id) !== -1 || cleanupJournalLive.has(item.id) || cleanupKeySweepInFlight.has(item.id)) continue;
        if (item.restoreClaim && isActiveRestoreClaim(item.restoreClaim)) continue;
        if (!barcodeEntriesOf(item.barcodes).some(({ barcode }) => barcode && barcode.isDeducted !== true)) continue;
        const entry = ledgerDedOf(days[cleanupScanDateOf(item)], item.id);
        if (!entry || entry.at !== at || entry.back) continue;
        started++;
        cleanupKeySweepInFlight.add(item.id);
        const done = () => { cleanupKeySweepInFlight.delete(item.id); };
        dbOp(markCleanupTrashDeducted(item)).then(done, (flipErr) => {
            done();
            if (dbOpStalled(flipErr)) return;
            if (window.ZoeErrors) window.ZoeErrors.capture(flipErr, { zone: 'money', context: 'runCleanupLedgerKeySweep flip', itemId: item.id });
        });
    }
}
