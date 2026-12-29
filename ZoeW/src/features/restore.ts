import { TRASH_CONSUMPTIONS_ROOT, trashConsumptionOf, trashConsumptionSame, trashConsumptionValid, trashGenerationOf, trashSourceUnconsumed, type TrashConsumption } from '../domain/trash-generation';
import { captureTrashGenerationOwner, readTrashConsumption, trashGenerationOwnerCurrent, type TrashGenerationOwner } from '../services/trash-generation';
import { rowOperationActive } from '../services/row-operation-lock';
import type { DeletedParcelRow, ParcelBarcode, ParcelRestoreClaimView, ParcelRow } from '../domain/parcel';
import type { BackendDatabase, BackendFinalization, BackendKnownPath, BackendPathValue, BackendSdk, BackendSnapshot, BackendTransactionResult } from '../services/backend-types';
import { modalIsOpen, setModalDisplay } from '../core/modals';
import { STORAGE_FULL_TEXT, appLocalStore, safeStoreGet, safeStoreSet, storageRefused } from '../core/storage';
import { liveShopScope, shopScope } from '../core/shop-scope';
import { dataState, firebaseState, uiState } from '../core/state';
import { captureClockOperation, cleanupClockIsTrustworthy, getServerNow, getServerClockBounds } from '../core/clock';
import { DB_LISTENER_KEY_DAILY_REVENUE, DB_LISTENER_KEY_DELETED, ZTO_RESTORE_FINAL_TEXT } from '../core/text';
import { getFormattedDate } from '../core/timezone';
import { canonicalBarcodeRegistryKey } from '../domain/barcode-key';
import { barcodeEntriesOf, barcodeZtoSigned, cloneRestoreItem, generateUniqueId, normalizeBarcodesOf, recalcItemMoneyFromBarcodes, restoreAddedCodesOf } from '../domain/barcode';
import { healPickupKeysLeftRow, reconcileCollectedHistory } from '../domain/collected';
import { capturePickupContext, getPickupPhoneKey, markPickupBarcodes, pickupBarcodeKey, pickupIntentTracker } from '../domain/pickup';
import { ledgerDedOf, ledgerMonthTrimmed } from '../domain/ledger';
import { TRASH_WRITE_SLOW_NOTICE_MS } from '../domain/time-limits';
import { openRecentlyDeletedModal, renderRecentlyDeleted } from './trash';
import { trashReasonDeducted } from '../domain/trash-reason';
import { dbListenerViewIsStale, updateRecentPhonesList } from '../services/db-listeners';
import { purgeTrashWithRegistry } from '../services/registry-purge';
import { connectionFlowSnapshot } from '../services/connection-flow';
import { dbOp, notifyIfSlow } from '../services/network';
import { refreshCurrentHistoryView } from '../ui/history-refresh';
import { closeModal, openModalHelper } from '../ui/modal';
import { rawSnapshotToItemList } from '../ui/modal-stack';
import { showToast } from '../ui/toast';
import { trashRestoreBlockOf, trashZtoTerminalDecision } from './zto-final-marks';
import { requestRestoreAuthorization, verifyZtoRestoreStatus } from './zto-restore-status';
import { txReadServerValue, txRestUrl } from '../services/tx-outcome';
import type { LedgerBucketView, LedgerDeduction, PickupContext, PickupMark } from '../domain/statistics';

type RestoreClaimTarget = { token: string; targetId: string };
type StoredRestoreClaim = RestoreClaimTarget & { scope?: string; spent?: boolean; finals?: number[] };
type ActiveRestoreClaim = RestoreClaimTarget & { interrupted?: boolean; finished?: boolean; finalUnknown?: boolean };
type RestoreFailure = { message?: string; code?: unknown; txOutcome?: unknown; source?: DeletedParcelRow; attestedTerminal?: boolean };
type RestoreRow = DeletedParcelRow & { id: string };
type RestoreClock = ReturnType<typeof captureClockOperation>;
type RestoreRevenueDelta = { scanDate: string; bucket?: string; cod?: number; dod?: number; count?: number };
type RestoreLedgerKey = { path: string; value: { at: number; cod: number; dod: number; count: number; back: true; undo?: true } };
type RestoreLedgerEntry = LedgerDeduction & { trimmed?: boolean };
type RestoreFinalization = RestoreClaimTarget & { finalizedAt: number };
type RestoreCallPatch = { isCalled: boolean; callMark: string | null; callMarkTime: number };
type RestoreMerge = (target: ParcelRow, addedCodes: string[], insertMissing?: boolean) => ParcelRow;
type RestoreTotals = Record<string, { cod: number; dod: number; count: number }>;
type RestorePickupJournal = ReturnType<typeof pickupIntentTracker>;
type RestorePickupPlan = {
    targetId: string;
    revenueScanDate: string;
    consumption: TrashConsumption | null;
    finalization: RestoreFinalization;
    preparedItem: ParcelRow;
    moneyKept: boolean;
    closedMarks: PickupMark[];
    pickupMarks: PickupMark[];
};

export const RESTORE_CLAIM_LEASE_MS = 2 * 60 * 1000;
export const RESTORE_CLAIM_FUTURE_MS = 10 * 60 * 1000;

export const activeRestoreClaims = new Map<string | undefined, ActiveRestoreClaim>();
export const restoreInFlight = new Set<string | null | undefined>();
export const purgeInFlight = new Set<string | null | undefined>();

export function trashRowBusy(id: string | null | undefined) {
    return restoreInFlight.has(id) || purgeInFlight.has(id);
}

export function trashRestoreHalf(item: DeletedParcelRow | null | undefined) {
    return !!item && item.restoreBlocked !== true && !trashZtoTerminalDecision(item) && !!item.restoreClaim;
}

export const RESTORE_INTENTS_KEY = 'zoew_restore_intents_v1';

export function storedRestoreClaims(): Record<string, StoredRestoreClaim> {
    try {
        const parsed = JSON.parse(safeStoreGet(appLocalStore, RESTORE_INTENTS_KEY) || '{}');
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (e) { return {}; }
}

export function saveRestoreClaim(id: string, claim: StoredRestoreClaim | null) {
    const claims = storedRestoreClaims();
    if (claim) claims[id] = { ...(claims[id]?.token === claim.token ? claims[id] : null), ...claim, scope: liveShopScope() };
    else delete claims[id];
    if (!safeStoreSet(appLocalStore, RESTORE_INTENTS_KEY, JSON.stringify(claims))) throw new Error('write_journal_unavailable');
}

export function restoreMergeInto(target: ParcelRow, itemToRestore: ParcelRow, restoredId: string, addedCodes: readonly string[] | null | undefined, insertMissing = true) {
    if (!target.barcodes || !Array.isArray(target.barcodes)) target.barcodes = [];
    if (itemToRestore.barcodes && Array.isArray(itemToRestore.barcodes)) {
        itemToRestore.barcodes.forEach(restoredBc => {
            const existing = (target.barcodes as ParcelBarcode[]).find(b => b && b.code === restoredBc.code);
            if (!existing) {
                if (insertMissing) {
                    (target.barcodes as ParcelBarcode[]).push({ ...restoredBc });
                    copyRestoredOrigin(target, itemToRestore, restoredBc && restoredBc.code);
                }
            }
            else if (target.restoreClaimId === restoredId && addedCodes?.includes(restoredBc.code as string) && !restoredBc.isClosed) existing.restoredAt = restoredBc.restoredAt;
        });
    }
    target.count = target.barcodes.length;
    recalcItemMoneyFromBarcodes(target);
    return target;
}

function originsOf(item: ParcelRow | null | undefined) {
    return item && item.origins && typeof item.origins === 'object' && !Array.isArray(item.origins) ? item.origins : null;
}

function copyRestoredOrigin(target: ParcelRow, source: ParcelRow, code: string | undefined) {
    const key = canonicalBarcodeRegistryKey(code);
    const from = key && originsOf(source) ? (originsOf(source) as Record<string, string>)[key] : undefined;
    if (typeof from !== 'string' || !from) return;
    const origins = originsOf(target) || {};
    if (origins[key]) return;
    target.origins = { ...origins, [key]: from };
}

export function isRestoreMergeTarget(target: ParcelRow | null | undefined, itemToRestore: ParcelRow | null | undefined) {
    return !!(target && !target.clearClaim && itemToRestore && (!target.restoreClaimId || target.restoreClaimId === itemToRestore.id) && itemToRestore.phone !== "គ្មានលេខ" && target.phone === itemToRestore.phone && Array.isArray(target.barcodes) && Array.isArray(itemToRestore.barcodes) && target.scanDate === itemToRestore.scanDate && !target.isClosed);
}

export async function findRestoreTargetId(itemToRestore: DeletedParcelRow) {
    if (!itemToRestore || !itemToRestore.id || !firebaseState.dbRefHistory || !firebaseState.fb) return itemToRestore && itemToRestore.id;
    const historySnap = await dbOp(firebaseState.fb.get(firebaseState.dbRefHistory));
    const history = historySnap && historySnap.val();
    if (!history || typeof history !== 'object') return itemToRestore.id;
    const existingClaim = itemToRestore.restoreClaim;
    const preparedTarget = existingClaim && history[existingClaim.targetId as string];
    if (preparedTarget && preparedTarget.restoreClaimId === itemToRestore.id && preparedTarget.restoreClaimToken === (existingClaim as RestoreClaimTarget).token) {
        if (rowOperationActive(preparedTarget)) throw new Error('ROW_OPERATION_BUSY');
        return (existingClaim as RestoreClaimTarget).targetId;
    }
    const matchingId = Object.keys(history).find((id) => {
        const candidate = cloneRestoreItem(history[id]);
        const matches = candidate && isRestoreMergeTarget(candidate, itemToRestore);
        if (matches && rowOperationActive(candidate)) throw new Error('ROW_OPERATION_BUSY');
        return matches;
    });
    return matchingId || itemToRestore.id;
}

export const restoreCancellationInFlight = new Set<string>();
export const restoreRecoveryHolds = new Set<string>();
export const RESTORE_ZTO_NEEDS_LOOKUP_TEXT = '⚠️ ហាងនេះប្រើ ZTO ៖ ស្តារពីឧបករណ៍ដែលភ្ជាប់ ZTO Lookup ដើម្បីផ្ទៀងស្ថានភាព Sign មុន។';
export const RESTORE_ZTO_UNCONFIRMED_TEXT = '⚠️ ZTO មិនអាចបញ្ជាក់ថាកញ្ចប់នេះមិនទាន់ Sign (ឧ. កញ្ចប់សាខាផ្សេង ឬ Function មិនទាន់កំណត់ស្ថានភាព Sign) — មិនស្តារដើម្បីការពារប្រាក់។';
export const RESTORE_SHOP_MODE_UNSYNCED_TEXT = '⏳ ការកំណត់ ZTO របស់ហាងមិនទាន់ Sync — សូមរង់ចាំបន្តិច ហើយស្តារម្តងទៀត។';
export const RESTORE_AUTHORITY_UNSET_TEXT = '🔒 សិទ្ធិស្តារ ZTO លើ server (Netlify) មិនទាន់កំណត់ — ការរង់ចាំមិនជួយទេ។ សូមឱ្យអ្នកគ្រប់គ្រងកំណត់វាជាមុន; កញ្ចប់នៅក្នុងធុងសំរាម មិនប៉ះប្រាក់។';
export const RESTORE_PROJECT_MISMATCH_TEXT = '🔒 Server ស្តារ (Netlify SUPABASE_URL) ភ្ជាប់ Supabase project ផ្សេងពី App នេះ — ការរង់ចាំមិនជួយទេ។ សូមឱ្យអ្នកគ្រប់គ្រងកែ SUPABASE_URL ឱ្យដូច URL ក្នុង Config របស់ App ហើយ deploy ម្តងទៀត; កញ្ចប់នៅក្នុងធុងសំរាម មិនប៉ះប្រាក់។';
export const RESTORE_FINAL_UNKNOWN_TEXT = '⏳ App មិនទាន់បានចម្លើយថាស្តារចប់ឬនៅ។ សូមរង់ចាំ Sync ៖ បើនៅឃើញ ⏳🔄 ក្នុង 🗑️ សូមចុចវា — ប្រាក់មិនបូកពីរដងទេ។';
export const RESTORE_POLICY_UNSET_TEXT = '🔒 ហាងនេះមិនទាន់មានការកំណត់ស្តារ (zoew_restore_policy) ត្រឹមត្រូវ — ការរង់ចាំមិនជួយទេ។ សូមឱ្យអ្នកគ្រប់គ្រងកំណត់វាជាមុន; កញ្ចប់នៅក្នុងធុងសំរាម មិនប៉ះប្រាក់។';
export function restoreLostCodesText(codes: string[]) {
    return '✅ បានស្តាររួច · Barcode ' + codes.length + ' (' + codes.slice(0, 5).join(', ') + (codes.length > 5 ? ' …' : '') + ') បានចេញពីជួរអតិថិជនមុនការស្តារចប់ ហើយមិនដាក់ចូលម្តងទៀតទេ។';
}
export const RESTORE_RECOVERY_REQUIRED_TEXT = '⚠️ ការស្តារនេះជាប់ (ទិន្នន័យការស្តារមិនត្រូវគ្នា) — បានរាយការណ៍ទៅអ្នកថែទាំ · កញ្ចប់នៅក្នុងធុងសំរាម មិនបូកប្រាក់វិញ។';

export async function cancelBlockedRestore(id: string, expectedToken?: string | null, opts?: { evidenceOnly?: boolean }) {
    if (!/^[a-zA-Z0-9_-]+$/.test(id) || restoreCancellationInFlight.has(id)) return 'pending';
    const api = firebaseState.fb, cancelDb = firebaseState.db, generation = firebaseState.authGeneration, scope = shopScope();
    if (!api || !cancelDb) return 'pending';
    const current = () => firebaseState.db === cancelDb && firebaseState.authGeneration === generation && shopScope() === scope;
    let frozen = null as DeletedParcelRow | null, alreadyFrozen = false, rowWritten = false;
    restoreCancellationInFlight.add(id);
    try {
        const observed = (await dbOp(api.get(api.ref(cancelDb, `zoew_recently_deleted_cod_dod/${id}`)))).val();
        if (!current()) return 'pending';
        let freeze: BackendTransactionResult<DeletedParcelRow> | undefined;
        if (observed?.restoreAttestationId) {
            const claim = observed.restoreClaim;
            if (!claim || expectedToken && claim.token !== expectedToken) return 'pending';
            try {
                await requestRestoreAuthorization({ ...observed, id }, { token: claim.token as string, targetId: claim.targetId as string, current, action: 'refresh' });
                return 'pending';
            } catch (error) {
                if ((error as RestoreFailure | null | undefined)?.message !== 'RESTORE_ZTO_FINAL' || !(error as RestoreFailure).source || !(error as RestoreFailure).attestedTerminal) return 'pending';
                frozen = cloneRestoreItem((error as RestoreFailure).source as DeletedParcelRow);
                alreadyFrozen = true;
            }
        } else freeze = await dbOp(api.runTransaction(api.ref<DeletedParcelRow>(cancelDb, `zoew_recently_deleted_cod_dod/${id}`), (item) => {
            frozen = null; alreadyFrozen = false;
            if (!current() || !item || expectedToken && item.restoreClaim?.token !== expectedToken) return;
            if (item.restoreBlocked !== true && !trashRestoreBlockOf(item, !!opts?.evidenceOnly)) return;
            if (opts?.evidenceOnly && item.restoreBlocked !== true && isActiveRestoreClaim(item.restoreClaim, RESTORE_CLAIM_FUTURE_MS)) return;
            frozen = cloneRestoreItem(item);
            if (item.restoreBlocked === true) { alreadyFrozen = true; return; }
            item.restoreBlocked = true;
            frozen = cloneRestoreItem(item);
            return item;
        }));
        if (!current() || !freeze?.committed && !alreadyFrozen || !frozen) return 'pending';
        const claim = frozen.restoreClaim;
        if (claim) {
            if (typeof claim.token !== 'string' || typeof claim.targetId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(claim.targetId)) return 'recovery-required';
            let settled = false, unproven = false, untouched = false;
            const cancelled = await dbOp(api.runTransaction(api.ref<ParcelRow>(cancelDb, `zoew_scan_history_cod_dod/${claim.targetId}`), (item) => {
                settled = false; unproven = false; untouched = false;
                if (!current()) return;
                if (rowOperationActive(item)) return;
                if (!item || item.restoreClaimId !== id) { settled = true; untouched = true; return; }
                const added = typeof item.restoreClaimToken === 'string' ? restoreAddedCodesOf(item) : null;
                if (!added) { unproven = true; return; }
                const inserted = new Set(added);
                settled = true;
                return restoreRowWithout(item, (b) => inserted.has(b.code as string));
            }));
            rowWritten = !!cancelled?.committed;
            if (!current()) return 'pending';
            if (unproven) return 'recovery-required';
            if (!settled || !cancelled?.committed && !untouched) return 'pending';
            let released = false, release;
            if (frozen.restoreAttestationId) {
                const result = await requestRestoreAuthorization(frozen, { token: claim.token, targetId: claim.targetId, current, action: 'release' });
                released = result.kind === 'released';
                release = { committed: released };
            } else release = await dbOp(api.runTransaction(api.ref<DeletedParcelRow>(cancelDb, `zoew_recently_deleted_cod_dod/${id}`), (item) => {
                released = false;
                if (!current() || !item || item.restoreBlocked !== true) return;
                if (!item.restoreClaim) { released = true; return item; }
                if (item.restoreClaim.token !== claim.token || item.restoreClaim.targetId !== claim.targetId) return;
                delete item.restoreClaim;
                released = true;
                return item;
            }));
            if (!current() || !release?.committed || !released) return 'pending';
        }
        const active = activeRestoreClaims.get(id);
        if (!active || !claim || active.token === claim.token) activeRestoreClaims.delete(id);
        const saved = storedRestoreClaims()[id];
        if (!saved || !claim || saved.token === claim.token) saveRestoreClaim(id, null);
        restoreRecoveryHolds.delete(id);
        return 'cancelled';
    } catch (error) {
        if (current() && window.ZoeErrors) ZoeErrors.capture(error, { zone: 'money', context: 'cancelBlockedRestore', itemId: id });
        return 'pending';
    } finally {
        restoreCancellationInFlight.delete(id);
        if (rowWritten && !current() && window.ZoeErrors) ZoeErrors.capture(new Error('Restore cancellation stopped after a session switch'), { zone: 'money', context: 'cancelBlockedRestore session switch', itemId: id });
    }
}

type RestoreServerNode<T, Path extends string> = [T] extends [never] ? Path extends BackendKnownPath ? BackendPathValue<Path> : unknown : T;

export async function readRestoreServerNode<T = never, Path extends string = string>(api: BackendSdk, readDb: BackendDatabase, path: Path, budgetMs?: number): Promise<RestoreServerNode<T, Path> | null> {
    const nodeRef = api.ref(readDb, path);
    const url = txRestUrl(nodeRef);
    if (url) return txReadServerValue(url, budgetMs) as Promise<RestoreServerNode<T, Path> | null>;
    return (await dbOp(api.get(nodeRef))).val() as RestoreServerNode<T, Path> | null;
}

export function restoreRowWithout(item: ParcelRow, drop: (barcode: ParcelBarcode) => unknown): ParcelRow | null {
    const next: ParcelRow & { barcodes?: ParcelBarcode[] } = cloneRestoreItem(item);
    next.barcodes = (Array.isArray(next.barcodes) ? next.barcodes : []).filter(b => b && !drop(b));
    delete next.restoreClaimId;
    delete next.restoreClaimToken;
    delete next.restoreAddedCodes;
    if (!next.barcodes.length) return null;
    next.count = next.barcodes.length;
    recalcItemMoneyFromBarcodes(next);
    next.barcode = next.barcodes[0].code;
    const closedStamps = next.barcodes.map(b => b.closedAt).filter((stamp): stamp is number => typeof stamp === 'number' && isFinite(stamp));
    next.isClosed = next.barcodes.every(b => !!b.isClosed);
    if (!next.isClosed) delete next.closedAt;
    else if (closedStamps.length) next.closedAt = Math.max(...closedStamps);
    return next;
}

let restoreRecoveryHoldScope = '';

export function restoreAwaitsCancellation(item: DeletedParcelRow | null | undefined) {
    if (!item?.restoreClaim) return false;
    if (item.restoreBlocked === true) return true;
    return cleanupClockIsTrustworthy() && !dbListenerViewIsStale(DB_LISTENER_KEY_DELETED) && !activeRestoreClaims.has(item.id)
        && !isActiveRestoreClaim(item.restoreClaim, RESTORE_CLAIM_FUTURE_MS) && (!!item.restoreAttestationId || !!trashRestoreBlockOf(item, true));
}

export async function resumeBlockedRestoreCancellations() {
    const recoveryDb = firebaseState.db, generation = firebaseState.authGeneration, scope = shopScope();
    const current = () => firebaseState.db === recoveryDb && firebaseState.authGeneration === generation && shopScope() === scope;
    const rows = dataState.deletedItems.filter(restoreAwaitsCancellation);
    if (restoreRecoveryHoldScope !== scope) {
        restoreRecoveryHolds.clear();
        restoreRecoveryHoldScope = scope;
    }
    const ids = new Set(rows.map(item => item.id));
    for (const id of restoreRecoveryHolds) if (!ids.has(id)) restoreRecoveryHolds.delete(id);
    for (const item of rows) {
        if (!current()) return;
        if (!restoreAwaitsCancellation(dataState.deletedItems.find(entry => entry?.id === item.id))) continue;
        const outcome = await cancelBlockedRestore(item.id as string, typeof item.restoreClaim === 'string' ? undefined : (item.restoreClaim as RestoreClaimTarget).token, { evidenceOnly: true });
        if (!current()) return;
        if (outcome === 'recovery-required' && !restoreRecoveryHolds.has(item.id as string)) {
            restoreRecoveryHolds.add(item.id as string);
            if (window.ZoeErrors) ZoeErrors.capture(new Error('Restore held: prepared row cannot be cancelled'), { zone: 'money', context: 'resumeBlockedRestoreCancellations', itemId: item.id, targetId: typeof item.restoreClaim === 'string' ? '' : (item.restoreClaim as RestoreClaimTarget).targetId || '' });
            showToast(RESTORE_RECOVERY_REQUIRED_TEXT);
        }
    }
}

let unfinishedRestoreNotice = '';

function noteInterruptedRestore(restoredId: string, finalUnknown = false) {
    const claim = activeRestoreClaims.get(restoredId);
    if (claim) Object.assign(claim, { interrupted: true, finished: finalUnknown && claim.finished === true, finalUnknown: finalUnknown || claim.finalUnknown === true });
    unfinishedRestoreNotice = '';
}

function interruptedRestoreMayFinish(claims: ActiveRestoreClaim[]) {
    const flow = connectionFlowSnapshot();
    return flow.phase !== 'ready' || flow.pendingWrites > 0 && claims.some((claim) => claim.finalUnknown);
}

export function warnUnfinishedRestores() {
    if (dbListenerViewIsStale(DB_LISTENER_KEY_DELETED)) return;
    const half = dataState.deletedItems.filter((item) => trashRestoreHalf(item) && !restoreInFlight.has(item.id)
        && (!activeRestoreClaims.has(item.id) || (activeRestoreClaims.get(item.id) as ActiveRestoreClaim).interrupted && !(activeRestoreClaims.get(item.id) as ActiveRestoreClaim).finished));
    const interrupted = half.map((item) => activeRestoreClaims.get(item.id)).filter(Boolean) as ActiveRestoreClaim[];
    if (interrupted.length && interruptedRestoreMayFinish(interrupted)) return;
    const claims = half.length ? storedRestoreClaims() : {}, scope = liveShopScope();
    const mine = half.filter((item) => claims[item.id as string]?.scope === scope && !claims[item.id as string].spent && claims[item.id as string].token === (item.restoreClaim as RestoreClaimTarget).token);
    const signature = mine.length ? [firebaseState.authGeneration, scope, ...mine.map((item) => item.id).sort()].join('|') : '';
    if (signature === unfinishedRestoreNotice) return;
    unfinishedRestoreNotice = signature;
    if (!mine.length) return;
    const codes = mine.flatMap((item) => barcodeEntriesOf(item.barcodes).map(({ barcode }) => barcode?.code)).filter(Boolean);
    showToast(`⏳ ការស្តារ ${mine.length} មិនទាន់ចប់៖ ${codes.slice(0, 3).join(', ')}${codes.length > 3 ? ' …' : ''}។ សូមបញ្ចប់ការស្តារ (⏳🔄 ក្នុង 🗑️)។`);
}

export async function rejectBlockedRestore(item: DeletedParcelRow, expectedToken?: string, attestedTerminal: boolean | undefined = false) {
    const block = trashRestoreBlockOf(item);
    if (!block && !attestedTerminal) return;
    if (block === 'returned' && !expectedToken && !item.restoreClaim && item.restoreBlocked !== true) throw new Error('RESTORE_ZTO_FINAL');
    const outcome = await cancelBlockedRestore(item.id as string, expectedToken);
    if (outcome === 'recovery-required') throw new Error('RESTORE_RECOVERY_REQUIRED');
    if (outcome !== 'cancelled') throw new Error('RESTORE_CANCEL_PENDING');
    throw new Error('RESTORE_ZTO_FINAL');
}

export function isActiveRestoreClaim(claim: ParcelRestoreClaimView | null | undefined, futureMs = 0) {
    const bounds = getServerClockBounds();
    if (claim && !bounds) return true;
    const claimedAt = claim && parseFloat(claim.claimedAt);
    return !!(claim && bounds && typeof claim.token === 'string' && claim.token && isFinite(claimedAt as number) && (claimedAt as number) <= bounds.upperMs + futureMs && (bounds.lowerMs - (claimedAt as number)) < RESTORE_CLAIM_LEASE_MS);
}

export function generateRestoreClaimToken() {
    return 'restore_' + generateUniqueId() + '_' + Math.random().toString(36).slice(2);
}

export async function claimDeletedItemForRestore(id: string, token: string, targetId: string, expectedSource?: DeletedParcelRow | null, isCurrent?: () => boolean) {
    if (isCurrent && !isCurrent()) throw new Error('RESTORE_SESSION_SWITCHED');
    const clockOperation = captureClockOperation();
    if (!clockOperation.current()) throw new Error('RESTORE_CLOCK_UNTRUSTED');
    const lifecycle = (item: DeletedParcelRow | null | undefined) => JSON.stringify([trashGenerationOf(item), item?.deletedAt, item?.createdAt ?? 0, item?.scanDate,
        barcodeEntriesOf(item?.barcodes).map(({ barcode }) => [barcode?.code, barcode?.createdAt ?? 0, barcode?.scanIntent ?? null, barcode?.restoredAt ?? null])
            .sort((left, right) => String(left[0]).localeCompare(String(right[0])))]);
    let claimedItem = null as DeletedParcelRow | null;
    let replacedClaim = null as { token?: string; targetId?: string } | null;
    let claimStatus = 'ALREADY_RESTORED';
    let claimedTargetId = targetId;
    const trashRef = (firebaseState.fb as BackendSdk).ref<DeletedParcelRow>(firebaseState.db as BackendDatabase, `zoew_recently_deleted_cod_dod/${id}`);
    const result = await dbOp((firebaseState.fb as BackendSdk).runTransaction(trashRef, (currentItem) => {
        claimedItem = null;
        replacedClaim = null;
        claimStatus = 'ALREADY_RESTORED';
        if (isCurrent && !isCurrent()) { claimStatus = 'RESTORE_SESSION_SWITCHED'; return; }
        if (!clockOperation.current()) return;
        if (!currentItem || typeof currentItem !== 'object') return;
        if (trashGenerationOf(currentItem) === null || expectedSource && lifecycle(currentItem) !== lifecycle(expectedSource)) {
            claimStatus = 'RESTORE_GENERATION_HOLD'; return;
        }
        if (trashRestoreBlockOf(currentItem)) { claimStatus = 'RESTORE_ZTO_FINAL'; return; }
        const existingClaim = currentItem.restoreClaim;
        if (existingClaim && existingClaim.token !== token && isActiveRestoreClaim(existingClaim)) {
            claimStatus = 'RESTORE_IN_PROGRESS';
            return;
        }
        if (existingClaim && existingClaim.token !== token) {
            replacedClaim = { token: existingClaim.token, targetId: existingClaim.targetId };
        }
        claimedItem = cloneRestoreItem(currentItem);
        delete claimedItem.restoreClaim;
        delete claimedItem.restoreClaimId;
        delete claimedItem.restoreClaimToken;
        claimedItem.id = id;
        claimedTargetId = existingClaim?.targetId || targetId;
        if (typeof claimedTargetId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(claimedTargetId)) { claimStatus = 'RESTORE_RECOVERY_REQUIRED'; return; }
        currentItem.restoreClaim = { token, claimedAt: getServerNow(), targetId: claimedTargetId };
        claimStatus = 'CLAIMED';
        return currentItem;
    }));
    if (!clockOperation.current()) throw new Error('RESTORE_CLOCK_UNTRUSTED');
    if (isCurrent && !isCurrent()) throw new Error('RESTORE_SESSION_SWITCHED');
    if (!result || !result.committed || !claimedItem) throw new Error(claimStatus);
    return { item: claimedItem, replacedClaim, targetId: claimedTargetId };
}

export async function bindRestoreClaimTarget(id: string, token: string, targetId: string, isCurrent?: () => boolean) {
    if (isCurrent && !isCurrent()) throw new Error('RESTORE_SESSION_SWITCHED');
    const clockOperation = captureClockOperation();
    if (!clockOperation.current()) throw new Error('RESTORE_CLOCK_UNTRUSTED');
    let bound = false;
    const result = await dbOp((firebaseState.fb as BackendSdk).runTransaction((firebaseState.fb as BackendSdk).ref<DeletedParcelRow>(firebaseState.db as BackendDatabase, `zoew_recently_deleted_cod_dod/${id}`), (currentItem) => {
        bound = false;
        if (isCurrent && !isCurrent()) return;
        if (!clockOperation.current()) return;
        if (!currentItem || !currentItem.restoreClaim || currentItem.restoreClaim.token !== token) return;
        currentItem.restoreClaim = { token, claimedAt: getServerNow(), targetId };
        bound = true;
        return currentItem;
    }));
    if (!clockOperation.current()) throw new Error('RESTORE_CLOCK_UNTRUSTED');
    if (isCurrent && !isCurrent()) throw new Error('RESTORE_SESSION_SWITCHED');
    if (!bound || !result || !result.committed) throw new Error('RESTORE_CLAIM_LOST');
}

export async function clearRestoreFinalization(sourceId: string, token: string, isCurrent?: () => boolean) {
    if (isCurrent && !isCurrent()) throw new Error('RESTORE_SESSION_SWITCHED');
    if (!sourceId || !token) return;
    await dbOp((firebaseState.fb as BackendSdk).runTransaction((firebaseState.fb as BackendSdk).ref<BackendFinalization>(firebaseState.db as BackendDatabase, `zoew_restore_finalizations/${sourceId}`), (currentFinalization) => {
        if (isCurrent && !isCurrent()) return;
        if (currentFinalization === null) return null;
        if (!currentFinalization || currentFinalization.token !== token) return;
        return null;
    }));
    if (isCurrent && !isCurrent()) throw new Error('RESTORE_SESSION_SWITCHED');
}

export async function applyClaimedRestoreToHistory(targetId: string, sourceId: string, token: string, itemToRestore: ParcelRow, applyRestoreMergeInto: RestoreMerge, isCurrent?: () => boolean, clockOperation = captureClockOperation()) {
    if (isCurrent && !isCurrent()) throw new Error('RESTORE_SESSION_SWITCHED');
    if (!clockOperation.current()) throw new Error('RESTORE_CLOCK_UNTRUSTED');
    let targetChanged = false;
    let targetBusy = false;
    let committedItem = null as ParcelRow | null;
    let lost: string[] = [];
    const result = await dbOp((firebaseState.fb as BackendSdk).runTransaction((firebaseState.fb as BackendSdk).ref<ParcelRow>(firebaseState.db as BackendDatabase, `zoew_scan_history_cod_dod/${targetId}`), (currentItem) => {
        targetChanged = false;
        if (!clockOperation.current()) return;
        if (isCurrent && !isCurrent()) return;
        targetBusy = rowOperationActive(currentItem);
        if (targetBusy) return;
        committedItem = null;
        lost = [];
        if (currentItem) normalizeBarcodesOf(currentItem);
        if (currentItem && currentItem.clearClaim) {
            targetChanged = true;
            return;
        }
        const alreadyPrepared = currentItem && currentItem.restoreClaimId === sourceId;
        if (!alreadyPrepared && currentItem && !isRestoreMergeTarget(currentItem, itemToRestore)) {
            targetChanged = true;
            return;
        }
        const existingCodes = new Set((currentItem?.barcodes || []).map(b => b?.code));
        const newCodes = [...new Set((itemToRestore.barcodes || []).map(b => b?.code).filter((code): code is string => typeof code === 'string' && !existingCodes.has(code)))];
        if (alreadyPrepared) lost = newCodes;
        const added = alreadyPrepared ? restoreAddedCodesOf(currentItem) || [] : newCodes;
        const target = currentItem ? applyRestoreMergeInto(currentItem, added, !alreadyPrepared) : cloneRestoreItem(itemToRestore);
        if (!target) return;
        target.id = targetId;
        target.restoreClaimId = sourceId;
        target.restoreClaimToken = token;
        if (!alreadyPrepared) target.restoreAddedCodes = JSON.stringify(added);
        committedItem = target;
        return target;
    }));
    if (isCurrent && !isCurrent()) throw new Error('RESTORE_SESSION_SWITCHED');
    if (!clockOperation.current()) throw new Error('RESTORE_CLOCK_UNTRUSTED');
    if (targetBusy) throw new Error('ROW_OPERATION_BUSY');
    if (targetChanged) return { targetChanged: true, item: null, lost: [] };
    if (!result || !result.committed || !committedItem) throw new Error('RESTORE_HISTORY_WRITE_FAILED');
    const snapshotItem = result.snapshot ? cloneRestoreItem(result.snapshot.val()) : committedItem;
    return { targetChanged: false, item: snapshotItem, lost };
}

export function appendRestoreRevenueIncrements(updates: Record<string, unknown>, deltas: readonly RestoreRevenueDelta[]) {
    const daily: RestoreTotals = {};
    const monthly: RestoreTotals = {};
    deltas.forEach((delta) => {
        const scanDate = delta.scanDate || getFormattedDate();
        const month = scanDate.substring(0, 7);
        if (!daily[scanDate]) daily[scanDate] = { cod: 0, dod: 0, count: 0 };
        if (!monthly[month]) monthly[month] = { cod: 0, dod: 0, count: 0 };
        if (delta.bucket !== 'monthly') {
            daily[scanDate].cod += parseFloat(delta.cod) || 0;
            daily[scanDate].dod += parseFloat(delta.dod) || 0;
            daily[scanDate].count += parseFloat(delta.count) || 0;
        }
        if (delta.bucket !== 'daily') {
            monthly[month].cod += parseFloat(delta.cod) || 0;
            monthly[month].dod += parseFloat(delta.dod) || 0;
            monthly[month].count += parseFloat(delta.count) || 0;
        }
    });
    const append = (path: string, amount: number) => {
        const value = Math.round((parseFloat(amount) || 0) * 100) / 100;
        if (value) updates[path] = (firebaseState.fb as BackendSdk).increment(value);
    };
    Object.keys(daily).forEach((scanDate) => {
        const delta = daily[scanDate];
        append(`zoew_daily_revenue_cod_dod/${scanDate}/codDollar`, delta.cod);
        append(`zoew_daily_revenue_cod_dod/${scanDate}/dodDollar`, delta.dod);
        append(`zoew_daily_revenue_cod_dod/${scanDate}/totalCount`, delta.count);
    });
    Object.keys(monthly).forEach((month) => {
        const delta = monthly[month];
        append(`zoew_monthly_revenue_cod_dod/${month}/codDollar`, delta.cod);
        append(`zoew_monthly_revenue_cod_dod/${month}/dodDollar`, delta.dod);
        append(`zoew_monthly_revenue_cod_dod/${month}/totalCount`, delta.count);
    });
}

export function restoreAwaitsLedgerView(item: DeletedParcelRow | null | undefined) {
    return !!item && (item.trashReason === 'returned' || item.trashReason === 'remove') && Array.isArray(item.barcodes) && item.barcodes.length > 0
        && !item.barcodes.some((b) => b && b.isDeducted) && dbListenerViewIsStale(DB_LISTENER_KEY_DAILY_REVENUE);
}

export async function restoreLedgerKeyFor(item: DeletedParcelRow | null | undefined, trashId: string, revenueDeltas: RestoreRevenueDelta[]) {
    const at = item ? item.deletedAt : null;
    const needsProof = !!item && (['returned', 'remove'].includes(item.trashReason as string) || item.isFromDeletion === false || (item as { deducted?: unknown }).deducted === true || barcodeEntriesOf(item.barcodes).some(({ barcode }) => barcode?.isDeducted));
    if (!item || !needsProof && !['returned', 'remove'].includes(item.trashReason as string)) return null;
    if (typeof at !== 'number' || !isFinite(at) || at <= 0) {
        if (needsProof) throw new Error('RESTORE_LEDGER_PROOF_REQUIRED');
        return null;
    }
    const scanDate = item.scanDate || getFormattedDate(new Date(at));
    if (typeof scanDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(scanDate) || !/^[a-zA-Z0-9_-]{1,64}$/.test(trashId)) {
        if (needsProof) throw new Error('RESTORE_LEDGER_PROOF_REQUIRED');
        return null;
    }
    const readDb = firebaseState.db;
    const generation = firebaseState.authGeneration;
    const api = firebaseState.fb;
    const paths = [`zoew_daily_revenue_cod_dod/${scanDate}`, `zoew_monthly_revenue_cod_dod/${scanDate.substring(0, 7)}`];
    const records = await Promise.all(paths.map(path => readRestoreServerNode<LedgerBucketView>(api as BackendSdk, readDb as BackendDatabase, path)));
    if (firebaseState.db !== readDb || firebaseState.authGeneration !== generation) throw new Error('RESTORE_SESSION_SWITCHED');
    const monthTrimmed = records[1] === null && ledgerMonthTrimmed(await readRestoreServerNode(api as BackendSdk, readDb as BackendDatabase, 'zoew_monthly_revenue_cod_dod'), scanDate.substring(0, 7));
    if (firebaseState.db !== readDb || firebaseState.authGeneration !== generation) throw new Error('RESTORE_SESSION_SWITCHED');
    const entries: (RestoreLedgerEntry | null)[] = records.map(record => {
        const entry = ledgerDedOf(record, trashId);
        return entry && entry.at === at ? entry : null;
    });
    if (monthTrimmed && entries[0]) entries[1] = { ...entries[0], trimmed: true };
    if (needsProof && entries.some(entry => !entry)) {
        const listed = barcodeEntriesOf(item.barcodes);
        const pending = listed.length > 0 && !listed.some(({ barcode }) => barcode?.isDeducted) && entries.every(entry => !entry);
        throw new Error(pending ? 'RESTORE_LEDGER_PENDING' : 'RESTORE_LEDGER_PROOF_REQUIRED');
    }
    if (!revenueDeltas.length && entries[0] && !entries[0].back) {
        revenueDeltas.push({ scanDate, cod: entries[0].cod, dod: entries[0].dod, count: entries[0].count });
    }
    const fallback = revenueDeltas.map(delta => ({ ...delta }));
    revenueDeltas.length = 0;
    const keys: RestoreLedgerKey[] = [];
    ['daily', 'monthly'].forEach((bucket, i) => {
        const entry = entries[i];
        if (entry?.trimmed || bucket === 'monthly' && monthTrimmed) return;
        if (!entry) {
            fallback.forEach(delta => revenueDeltas.push({ ...delta, bucket }));
            return;
        }
        revenueDeltas.push({ scanDate, bucket, cod: entry.back ? 0 : entry.cod, dod: entry.back ? 0 : entry.dod, count: entry.back ? 0 : entry.count });
        keys.push({ path: `${paths[i]}/ded/${trashId}`, value: { at, cod: entry.cod, dod: entry.dod, count: entry.count, back: true, ...(entry.undo ? { undo: true } : {}) } });
    });
    return keys;
}

function followFinalWrite(restoredId: string, token: string, write: Promise<void>) {
    write.then(() => {
        const claim = activeRestoreClaims.get(restoredId);
        if (claim?.token === token) Object.assign(claim, { finished: true, finalUnknown: false });
    }, () => {});
    return write;
}

function finalWriteRefused(error: unknown) {
    return (error as RestoreFailure | null | undefined)?.txOutcome === 'not-applied' || /permission[_ ]denied/i.test(String((error as RestoreFailure | null | undefined)?.code || (error as RestoreFailure | null | undefined)?.message || ''));
}

function finalWriteUnknown(cause: unknown) {
    return Object.assign(new Error('RESTORE_FINAL_UNKNOWN'), { cause });
}

export async function finalizeClaimedRestore(sourceId: string, token: string, targetId: string, revenueDeltas: readonly RestoreRevenueDelta[], ledgerKey?: RestoreLedgerKey | RestoreLedgerKey[] | null, callPatch?: RestoreCallPatch | null, dropTarget?: boolean, consumption?: TrashConsumption | null, finalization?: RestoreFinalization, attestedSource?: DeletedParcelRow | null) {
    const owner = captureTrashGenerationOwner();
    if (!owner || !trashConsumptionValid(consumption) || consumption.kind !== 'restore' || consumption.sourceId !== sourceId
        || consumption.token !== token || consumption.targetId !== targetId || consumption.actorUid !== owner.uid || consumption.scope !== owner.scope) throw new Error('RESTORE_GENERATION_HOLD');
    const clockOperation = captureClockOperation();
    if (!clockOperation.current()) throw new Error('RESTORE_CLOCK_UNTRUSTED');
    const target = `zoew_scan_history_cod_dod/${targetId}`;
    finalization = finalization || { token, targetId, finalizedAt: getServerNow() };
    if (typeof finalization !== 'object' || Array.isArray(finalization) || Object.keys(finalization).length !== 3 || finalization.token !== token || finalization.targetId !== targetId
        || !Number.isSafeInteger(finalization.finalizedAt) || finalization.finalizedAt <= 0) throw new Error('RESTORE_GENERATION_HOLD');
    const updates: Record<string, unknown> = {
        [`${TRASH_CONSUMPTIONS_ROOT}/${sourceId}`]: consumption,
        [`zoew_restore_finalizations/${sourceId}`]: finalization,
        [`zoew_recently_deleted_cod_dod/${sourceId}`]: null,
        ...(dropTarget ? { [target]: null } : { [`${target}/restoreClaimId`]: null, [`${target}/restoreClaimToken`]: null, [`${target}/restoreAddedCodes`]: null })
    };
    if (callPatch && !dropTarget) {
        for (const field of ['isCalled', 'callMark', 'callMarkTime'] as const) {
            updates[`zoew_scan_history_cod_dod/${targetId}/${field}`] = callPatch[field];
        }
    }
    appendRestoreRevenueIncrements(updates, revenueDeltas);
    if (ledgerKey) (Array.isArray(ledgerKey) ? ledgerKey : [ledgerKey]).forEach(key => { updates[key.path] = key.value; });
    const finalizeDb = firebaseState.db;
    const finalizeGeneration = firebaseState.authGeneration;
    const stopIfSwitched = () => {
        if (firebaseState.db !== finalizeDb || firebaseState.authGeneration !== finalizeGeneration || !trashGenerationOwnerCurrent(owner)) throw new Error('RESTORE_SESSION_SWITCHED');
    };
    let lastError: unknown = null;
    let retrySource: DeletedParcelRow | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
        stopIfSwitched();
        if (retrySource) {
            await rejectBlockedRestore(retrySource, token);
            stopIfSwitched();
        }
        const proofSource = retrySource || attestedSource;
        if (proofSource?.restoreAttestationId) {
            try {
                const proof = await requestRestoreAuthorization(proofSource, { token, targetId, current: () => {
                    stopIfSwitched(); return true;
                }, action: 'refresh' });
                if (proof.kind !== 'allow') throw new Error('RESTORE_FINAL_UNKNOWN');
            } catch (error) {
                if ((error as RestoreFailure | null | undefined)?.message === 'RESTORE_ZTO_FINAL' && (error as RestoreFailure).source) await rejectBlockedRestore((error as RestoreFailure).source as DeletedParcelRow, token, (error as RestoreFailure).attestedTerminal);
                throw error;
            }
            stopIfSwitched();
        }
        if (!clockOperation.current()) throw new Error('RESTORE_CLOCK_UNTRUSTED');
        try {
            await dbOp(followFinalWrite(sourceId, token, (firebaseState.fb as BackendSdk).update((firebaseState.fb as BackendSdk).ref(finalizeDb as BackendDatabase), updates)));
            return;
        } catch (error) {
            const unanswered = !finalWriteRefused(error) || !!lastError && !finalWriteRefused(lastError);
            lastError = error;
            stopIfSwitched();
            let trashSnapshot;
            try {
                trashSnapshot = await dbOp((firebaseState.fb as BackendSdk).get((firebaseState.fb as BackendSdk).ref(finalizeDb as BackendDatabase, `zoew_recently_deleted_cod_dod/${sourceId}`)));
            } catch (readError) {
                throw unanswered ? finalWriteUnknown(error) : error;
            }
            stopIfSwitched();
            if (!trashSnapshot.exists()) {
                try {
                    const [receipt, settled] = await Promise.all([
                        readRestoreServerNode<Record<string, unknown>>(owner.sdk, finalizeDb as BackendDatabase, `zoew_restore_finalizations/${sourceId}`),
                        readTrashConsumption(sourceId, owner)
                    ]);
                    stopIfSwitched();
                    if (receipt && typeof receipt === 'object' && !Array.isArray(receipt) && Object.keys(receipt).length === 3
                        && Object.keys(finalization).every(key => receipt[key] === (finalization as Record<string, unknown>)[key])
                        && settled.ok && trashConsumptionSame(consumption, settled.value)) return;
                } catch (proofError) { stopIfSwitched(); }
                throw finalWriteUnknown(error);
            }
            const currentTrash = trashSnapshot.val();
            const currentClaim = currentTrash && currentTrash.restoreClaim;
            if (!currentClaim || currentClaim.token !== token || currentClaim.targetId !== targetId) throw new Error('RESTORE_CLAIM_LOST');
            retrySource = { ...currentTrash, id: sourceId };
            if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 1500 * (attempt + 1)));
        }
    }
    throw finalWriteRefused(lastError) ? lastError : finalWriteUnknown(lastError);
}

const RESTORE_SAFE_ID = /^[a-zA-Z0-9_-]+$/;

function captureRestoreSession() {
    const restoreDb = firebaseState.db;
    const restoreGeneration = firebaseState.authGeneration;
    const restoreOwner = captureTrashGenerationOwner();
    const restoreIsCurrent = () => !!restoreOwner && trashGenerationOwnerCurrent(restoreOwner)
        && firebaseState.db === restoreDb && firebaseState.authGeneration === restoreGeneration;
    return { restoreOwner, restoreIsCurrent };
}

function knownRestoreClaimOf(restoredId: string) {
    const stored = storedRestoreClaims()[restoredId];
    const savedClaim = stored && !stored.spent && stored.scope === liveShopScope() && typeof stored.token === 'string' && typeof stored.targetId === 'string' && RESTORE_SAFE_ID.test(stored.targetId) ? stored : null;
    return activeRestoreClaims.get(restoredId) || savedClaim;
}

function restoreSourceOf(previewSnap: BackendSnapshot<DeletedParcelRow>, restoredId: string): RestoreRow {
    if (!previewSnap.exists()) throw new Error('ALREADY_RESTORED');
    const previewItem = cloneRestoreItem(previewSnap.val());
    if (!previewItem) throw new Error('ALREADY_RESTORED');
    previewItem.id = restoredId;
    return previewItem as RestoreRow;
}

function expiredRestoreClaimOf(previewItem: DeletedParcelRow): RestoreClaimTarget | null {
    const claim = previewItem.restoreClaim;
    return claim && !isActiveRestoreClaim(claim) && typeof claim.token === 'string' && claim.token
        && typeof claim.targetId === 'string' && RESTORE_SAFE_ID.test(claim.targetId) ? claim as RestoreClaimTarget : null;
}

async function rejectAppliedRestore(previewItem: DeletedParcelRow, restoredId: string, restoreOwner: TrashGenerationOwner, { token, targetId }: RestoreClaimTarget, stopIfSwitched: () => void) {
    const settled = await readTrashConsumption(restoredId, restoreOwner);
    stopIfSwitched();
    if (!settled.ok || !trashConsumptionSame(trashConsumptionOf(previewItem, 'restore', restoreOwner, token, targetId), settled.value)) {
        throw new Error('RESTORE_GENERATION_HOLD');
    }
    throw new Error('ALREADY_RESTORED');
}

async function moveRestoreTarget(claimedSource: DeletedParcelRow, restoredId: string, { token, targetId }: RestoreClaimTarget, restoreIsCurrent: () => boolean) {
    if (claimedSource.restoreAttestationId) {
        const rebound = await requestRestoreAuthorization(claimedSource, { token, targetId, current: restoreIsCurrent, action: 'rebind' });
        if (rebound.kind !== 'allow') throw new Error('RESTORE_GENERATION_HOLD');
        Object.assign(claimedSource, rebound.source);
    } else await bindRestoreClaimTarget(restoredId, token, targetId, restoreIsCurrent);
}

function closedPickupKeysOf(item: DeletedParcelRow) {
    return barcodeEntriesOf(item.barcodes)
        .filter(({ barcode }) => barcode?.isClosed).map(({ barcode }) => pickupBarcodeKey(barcode.code)).filter(Boolean);
}

function refreshRestoredItem(itemToRestore: DeletedParcelRow, restoreClock: RestoreClock) {
    delete itemToRestore.trashGeneration;
    delete itemToRestore.deletedAt;
    delete itemToRestore.isFromDeletion;
    delete itemToRestore.trashReason;
    delete itemToRestore.trashMode;
    delete itemToRestore.restoreBlocked;
    delete itemToRestore.restoreClaim;
    delete itemToRestore.restoreClaimId;
    delete itemToRestore.restoreClaimToken;
    delete itemToRestore.restoreAddedCodes;
    delete itemToRestore.restoreAttestationId;
    delete itemToRestore.restorePublication;
    delete itemToRestore.ztoTerminalDecision;
    if (!restoreClock.current()) throw new Error('RESTORE_CLOCK_UNTRUSTED');
    if (itemToRestore.isClosed) {
        itemToRestore.closedAt = getServerNow();
    } else {
        itemToRestore.createdAt = getServerNow();
    }

    const appliedRevenueDeltas: RestoreRevenueDelta[] = [];
    const revenueScanDate = itemToRestore.scanDate || getFormattedDate();
    if (itemToRestore.barcodes && Array.isArray(itemToRestore.barcodes)) {
        itemToRestore.barcodes.forEach((restoredBc) => {
            if (restoredBc.isDeducted) {
                const targetCod = parseFloat(restoredBc.cod) || 0;
                const targetDod = parseFloat(restoredBc.dod) || 0;
                appliedRevenueDeltas.push({ scanDate: revenueScanDate, cod: targetCod, dod: targetDod, count: 1 });
                restoredBc.isDeducted = false;
            }
            restoredBc.isFromDeletion = false;
            delete restoredBc.pickupTransition;
            delete restoredBc.ztoReturnedAt;
            delete restoredBc.ztoMisplacedAt;
            delete restoredBc.ztoSentOutAt;
            if (restoredBc.isClosed) restoredBc.closedAt = getServerNow();
            else {
                delete restoredBc.closedAt;
                restoredBc.restoredAt = getServerNow();
            }
        });
    }
    return { appliedRevenueDeltas, revenueScanDate };
}

function newerCallMarkOf(itemToRestore: ParcelRow, preparedItem: ParcelRow): RestoreCallPatch | null {
    return itemToRestore.callMarkTime && (!preparedItem.callMarkTime || itemToRestore.callMarkTime > preparedItem.callMarkTime)
        ? { isCalled: itemToRestore.isCalled === true, callMark: itemToRestore.callMark || null, callMarkTime: itemToRestore.callMarkTime }
        : null;
}

function restoredPickupMarksOf(itemToRestore: ParcelRow, preparedItem: ParcelRow, lostCodes: Set<string>) {
    return barcodeEntriesOf(itemToRestore.barcodes).map(({ barcode }) => barcode)
        .filter((barcode) => barcode && barcode.isClosed && !lostCodes.has(barcode.code as string) && pickupBarcodeKey(barcode.code))
        .map((barcode) => ({ key: pickupBarcodeKey(barcode.code), phoneKey: getPickupPhoneKey(preparedItem), closed: true }));
}

function bindRestorePickup(pickupJournal: RestorePickupJournal | null, plan: RestorePickupPlan) {
    const { targetId, revenueScanDate, consumption, finalization, preparedItem, moneyKept, closedMarks, pickupMarks } = plan;
    const journalKeys = (moneyKept ? closedMarks : pickupMarks).map((mark) => mark.key);
    if (pickupMarks.length && (moneyKept || !pickupJournal)) throw new Error('PICKUP_ADMISSION_FAILED');
    if (pickupJournal && !(pickupJournal.setItem(targetId) && (!journalKeys.length || pickupJournal.add(revenueScanDate, journalKeys))
        && pickupJournal.bindRestore(consumption, finalization, preparedItem, journalKeys))) {
        if (!moneyKept) throw new Error('PICKUP_ADMISSION_FAILED');
        pickupJournal.release();
        return null;
    }
    return pickupJournal;
}

function settleRestorePickup(pickupJournal: RestorePickupJournal | null, pickupContext: PickupContext | null, plan: RestorePickupPlan) {
    const { targetId, revenueScanDate, moneyKept, closedMarks, pickupMarks } = plan;
    const restoredCollectedKeys = closedMarks.map((mark) => mark.key);
    if (pickupJournal && !pickupJournal.confirm(pickupMarks.map((mark) => mark.key)) && !moneyKept) throw new Error('PICKUP_ADMISSION_FAILED');
    const pickupApplied = pickupMarks.length ? markPickupBarcodes(revenueScanDate, pickupMarks, false, pickupContext) : null;
    if (pickupApplied) (pickupJournal as RestorePickupJournal).note(pickupApplied);
    if (moneyKept && closedMarks.length) {
        const phoneFollowed = healPickupKeysLeftRow(targetId, { scanDate: revenueScanDate, marks: closedMarks, existingOnly: true, commit: Promise.resolve(true),
            context: pickupJournal ? pickupContext : capturePickupContext(revenueScanDate) });
        if (pickupJournal) pickupJournal.note(phoneFollowed);
    }
    const collectedSync = restoredCollectedKeys.length
        ? Promise.resolve(pickupApplied?.commit).catch(() => null).then(() => reconcileCollectedHistory(targetId, restoredCollectedKeys).catch(() => null))
        : Promise.resolve(true);
    return pickupJournal ? pickupJournal.finish(collectedSync) : collectedSync.then(() => true);
}

function showRestoreResult(restoredId: string, targetId: string, lostCodes: Set<string>, pickupSaved: unknown) {
    refreshCurrentHistoryView();
    updateRecentPhonesList();
    if (lostCodes.size) {
        const lostList = [...lostCodes];
        if (window.ZoeErrors) ZoeErrors.capture(new Error('Restore finished without codes that left the prepared row'), { zone: 'money', context: 'executeRestoreItem lost codes', itemId: restoredId, targetId, lostCount: lostList.length, lostBarcodes: lostList.slice(0, 20).join(' · ') });
        showToast(restoreLostCodesText(lostList));
    } else showToast(pickupSaved ? "✅ បានស្តារទិន្នន័យមកទីតាំងដើមវិញដោយសុវត្ថិភាព!" : "⏳ ស្តារបញ្ជីរួច — ស្ថិតិយកនៅរង់ចាំផ្ទៀងផ្ទាត់។");
}

function restoreRefusalShown(restoredId: string, error: RestoreFailure | null | undefined, restoreIsCurrent: () => boolean) {
    if (!restoreIsCurrent()) {
        if (window.ZoeErrors) ZoeErrors.capture(new Error('Restore stopped after a database switch'), { zone: 'money', context: 'executeRestoreItem session switch', itemId: restoredId });
        return true;
    }
    if (error?.message === 'RESTORE_CLOCK_UNTRUSTED') {
        showToast('⏳ នាឡិកាមិនទាន់បានផ្ទៀងផ្ទាត់។ សូមរង់ចាំ Sync ហើយសាកស្តារម្ដងទៀត។');
        return true;
    }
    if (error?.message === 'RESTORE_FINAL_UNKNOWN') {
        noteInterruptedRestore(restoredId, true);
        if (window.ZoeErrors) ZoeErrors.capture(error, { zone: 'money', context: 'executeRestoreItem final result unknown', itemId: restoredId });
        showToast(RESTORE_FINAL_UNKNOWN_TEXT);
        return true;
    }
    if (error?.message === 'RESTORE_GENERATION_HOLD') {
        showToast('⏳ វដ្តធុងសំរាមនេះមិនទាន់បានផ្ទៀងផ្ទាត់។ ការស្តារត្រូវបានរក្សាទុករង់ចាំ Sync ដោយមិនសន្មតទិន្នន័យថ្មី។');
        return true;
    }
    if (error && (error.message === 'RESTORE_RECOVERY_REQUIRED' || error.message === 'RESTORE_CANCEL_PENDING')) {
        if (error.message === 'RESTORE_RECOVERY_REQUIRED' && window.ZoeErrors) ZoeErrors.capture(new Error('Restore held: prepared row cannot be completed'), { zone: 'money', context: 'executeRestoreItem held', itemId: restoredId });
        showToast(error.message === 'RESTORE_RECOVERY_REQUIRED' ? RESTORE_RECOVERY_REQUIRED_TEXT : '⏳ កំពុងបញ្ចប់ការបោះបង់ស្តារ។ សូមរង់ចាំ Sync។');
        return true;
    }
    if (error && error.message === 'RESTORE_ZTO_FINAL') {
        showToast(ZTO_RESTORE_FINAL_TEXT);
        return true;
    }
    if (error && error.message === 'RESTORE_ZTO_UNVERIFIED') {
        showToast('⚠️ មិនទាន់អាចផ្ទៀងផ្ទាត់ស្ថានភាព ZTO បាន។ សូមភ្ជាប់បណ្តាញ ហើយសាកស្តារម្តងទៀត។');
        return true;
    }
    if (error && error.message === 'RESTORE_ZTO_UNCONFIRMED') {
        showToast(RESTORE_ZTO_UNCONFIRMED_TEXT);
        return true;
    }
    if (error && error.message === 'RESTORE_ZTO_NEEDS_LOOKUP') {
        showToast(RESTORE_ZTO_NEEDS_LOOKUP_TEXT);
        return true;
    }
    if (error && error.message === 'RESTORE_SHOP_MODE_UNSYNCED') {
        showToast(RESTORE_SHOP_MODE_UNSYNCED_TEXT);
        return true;
    }
    if (error && error.message === 'RESTORE_POLICY_UNSET') {
        showToast(RESTORE_POLICY_UNSET_TEXT);
        return true;
    }
    if (error && error.message === 'RESTORE_AUTHORITY_UNSET') {
        showToast(RESTORE_AUTHORITY_UNSET_TEXT);
        return true;
    }
    if (error && error.message === 'RESTORE_PROJECT_MISMATCH') {
        showToast(RESTORE_PROJECT_MISMATCH_TEXT);
        return true;
    }
    if (error && error.message === 'RESTORE_LEDGER_PROOF_REQUIRED') {
        showToast('⚠️ មិនទាន់អាចស្តារបាន៖ ខ្វះភស្តុតាងប្រាក់ដែលបានដកតាមថ្ងៃ ឬខែ។ សូមឱ្យអ្នកថែទាំពិនិត្យទិន្នន័យ មិនបូកប្រាក់តាមការសន្មតទេ។');
        return true;
    }
    if (error && error.message === 'RESTORE_LEDGER_PENDING') {
        showToast('⏳ ការដកប្រាក់នៃកញ្ចប់នេះមិនទាន់បញ្ចប់នៅឧបករណ៍ដែលដក ឬសម្អាត — បើកឧបករណ៍នោះពេលមានបណ្តាញ រួចស្តារម្តងទៀត');
        return true;
    }
    if (error && error.message === 'RESTORE_LEDGER_UNSYNCED') {
        showToast('⏳ ស្ថិតិចំណូលមិនទាន់ Sync — សូមរង់ចាំបន្តិច ហើយស្តារម្តងទៀត');
        return true;
    }
    return false;
}

async function resyncAfterFailedRestore(restoredId: string, error: RestoreFailure | null | undefined, restoreIsCurrent: () => boolean) {
    const alreadyRestored = !!(error && (error.message === 'ALREADY_RESTORED' || error.message === 'RESTORE_CLAIM_LOST'));
    const waitText = error && ({
        RESTORE_IN_PROGRESS: '⏳ ឧបករណ៍ផ្សេងកំពុងស្តារកញ្ចប់នេះ — សូមរង់ចាំ។ ក្រោយ 2 នាទីនៅមិនទាន់ចប់ ➜ សូមចុច ⏳🔄 ក្នុង 🗑️ ម្តងទៀត។',
        ROW_OPERATION_BUSY: '⏳ បញ្ជីរបស់លេខទូរស័ព្ទនេះកំពុងបញ្ចូលកញ្ចប់ ឬផ្ទៀងប្រាក់ — សូមរង់ចាំបន្តិច រួចស្តារម្តងទៀត។',
        RESTORE_TARGET_CHANGED: '⏳ បញ្ជីរបស់លេខទូរស័ព្ទនេះទើបប្តូរពីឧបករណ៍ផ្សេង — សូមស្តារម្តងទៀត។'
    } as Record<string, string>)[error.message as string];
    if (alreadyRestored || error && error.message === 'RESTORE_IN_PROGRESS') {
        dropRestoreClaim(restoredId, (error as RestoreFailure).message === 'ALREADY_RESTORED');
    }
    if (!alreadyRestored && !waitText) {
        noteInterruptedRestore(restoredId);
        console.error("Restore failed: ", restoredId, error);
        if (window.ZoeErrors) ZoeErrors.capture(error, { zone: 'money', context: "Restore failed: " });
    }
    try {
        const historyBeforeRead = dataState.scanHistory;
        const deletedBeforeRead = dataState.deletedItems;
        const [histSnap, delSnap] = await dbOp(Promise.all([(firebaseState.fb as BackendSdk).get(firebaseState.dbRefHistory as NonNullable<typeof firebaseState.dbRefHistory>), (firebaseState.fb as BackendSdk).get(firebaseState.dbRefDeleted as NonNullable<typeof firebaseState.dbRefDeleted>)]));
        if (!restoreIsCurrent()) return;
        if (dataState.scanHistory === historyBeforeRead) dataState.scanHistory = rawSnapshotToItemList(histSnap.val(), 'history').map(normalizeBarcodesOf);
        if (dataState.deletedItems === deletedBeforeRead) dataState.deletedItems = rawSnapshotToItemList(delSnap.val(), 'deleted').map(normalizeBarcodesOf);
    } catch (resyncError) {
        if (!restoreIsCurrent()) return;
        console.error("Resync after failed restore also failed: ", resyncError);
        if (window.ZoeErrors) ZoeErrors.capture(resyncError, { zone: 'money', context: "Resync after failed restore also failed: " });
    }
    if (alreadyRestored) {
        showToast("⚠️ ទិន្នន័យនេះត្រូវបានស្តារ ឬលុបចោលរួចហើយពី device ផ្សេង! ស្ថានភាពត្រូវបានធ្វើបច្ចុប្បន្នភាពវិញ។");
    } else if (waitText) {
        showToast(waitText);
    } else if (activeRestoreClaims.get(restoredId)?.finalUnknown) {
        showToast(RESTORE_FINAL_UNKNOWN_TEXT);
    } else {
        showToast("❌ ស្តារទិន្នន័យបរាជ័យ! ទិន្នន័យនៅរក្សាទុកដោយសុវត្ថិភាព ហើយអាចសាកល្បងម្តងទៀតបាន។\n\nមូលហេតុ: " + (storageRefused(error) ? STORAGE_FULL_TEXT : error && error.message ? error.message : error));
    }
    refreshCurrentHistoryView();
}

function noteRestoreFinal(restoredId: string, { token, targetId, finalizedAt }: RestoreFinalization) {
    const stored = storedRestoreClaims()[restoredId];
    const finals = stored?.token === token && Array.isArray(stored.finals) ? stored.finals : [];
    try { saveRestoreClaim(restoredId, { token, targetId, finals: [...finals, finalizedAt] }); } catch (e) {}
}

function dropRestoreClaim(restoredId: string, receiptMayRemain: boolean) {
    activeRestoreClaims.delete(restoredId);
    const stored = storedRestoreClaims()[restoredId];
    const owed = receiptMayRemain && stored?.scope === liveShopScope() && stored.finals?.length;
    try { saveRestoreClaim(restoredId, owed ? { ...stored, spent: true } : null); } catch (e) {}
}

export async function executeRestoreItem() {
    const restoredId = uiState.pendingRestoreId;
    if (!restoredId || !firebaseState.db || !firebaseState.fb || !firebaseState.dbRefDeleted) return;
    if (restoreInFlight.has(restoredId)) return;
    restoreInFlight.add(restoredId);
    closeModal('restoreWarningModal');
    uiState.pendingRestoreId = null;
    openRecentlyDeletedModal();
    const { restoreOwner, restoreIsCurrent } = captureRestoreSession();
    const stopIfSwitched = () => {
        if (!restoreIsCurrent()) throw new Error('RESTORE_SESSION_SWITCHED');
    };
    let pickupJournal: RestorePickupJournal | null = null;
    let pickupContext: PickupContext | null = null;
    let restoreBound = false;
    try {
        stopIfSwitched();
        if (!RESTORE_SAFE_ID.test(restoredId)) throw new Error('Unsafe id during restore');
        const existingClaim = knownRestoreClaimOf(restoredId);
        let token = existingClaim ? existingClaim.token : generateRestoreClaimToken();
        let targetId = (existingClaim ? existingClaim.targetId : null) as string;
        const previewSnap = await dbOp(firebaseState.fb.get(firebaseState.fb.ref(firebaseState.db, `zoew_recently_deleted_cod_dod/${restoredId}`)));
        const previewItem = restoreSourceOf(previewSnap, restoredId);
        const expiredClaim = existingClaim ? null : expiredRestoreClaimOf(previewItem);
        if (expiredClaim) {
            let adoptExpired = !previewItem.restoreAttestationId;
            if (!adoptExpired) {
                const oldTargetSnap = await dbOp(firebaseState.fb.get(firebaseState.fb.ref(firebaseState.db, `zoew_scan_history_cod_dod/${expiredClaim.targetId}`)));
                stopIfSwitched();
                adoptExpired = oldTargetSnap.exists() && (oldTargetSnap.val() as ParcelRow | null)?.restoreClaimId === restoredId;
            }
            if (adoptExpired) {
                token = expiredClaim.token;
                targetId = expiredClaim.targetId;
            }
        }
        stopIfSwitched();
        const consumed = await readTrashConsumption(restoredId, restoreOwner as TrashGenerationOwner);
        if (!consumed.ok || !trashSourceUnconsumed(previewItem, consumed.value)
            || !trashConsumptionOf(previewItem, 'restore', restoreOwner as TrashGenerationOwner, token, targetId || restoredId)) throw new Error('RESTORE_GENERATION_HOLD');
        stopIfSwitched();
        if (restoreAwaitsLedgerView(previewItem)) throw new Error('RESTORE_LEDGER_UNSYNCED');
        await rejectBlockedRestore(previewItem);
        if (!targetId) {
            targetId = await findRestoreTargetId(previewItem) as string;
            stopIfSwitched();
        }
        saveRestoreClaim(restoredId, { token, targetId });
        if (Array.isArray(previewItem.barcodes)) {
            await restoreLedgerKeyFor(previewItem, restoredId, []);
            stopIfSwitched();
        }
        let authorization;
        try {
            authorization = await verifyZtoRestoreStatus(previewItem, { token, targetId, current: restoreIsCurrent });
        } catch (error) {
            stopIfSwitched();
            if ((error as RestoreFailure | null | undefined)?.message === 'RESTORE_ZTO_FINAL') {
                const source = (error as RestoreFailure).source || previewItem;
                await rejectBlockedRestore(source, source.restoreClaim ? token : undefined, (error as RestoreFailure).attestedTerminal);
            }
            throw error;
        }
        if (authorization.kind === 'already_applied') await rejectAppliedRestore(previewItem, restoredId, restoreOwner as TrashGenerationOwner, { token, targetId }, stopIfSwitched);
        stopIfSwitched();
        await rejectBlockedRestore(previewItem);
        if (Array.isArray(previewItem.barcodes)) {
            await restoreLedgerKeyFor(previewItem, restoredId, []);
            stopIfSwitched();
        }
        const moneyKept = !trashReasonDeducted(previewItem);
        const previewPickupKeys = closedPickupKeysOf(previewItem);
        if (previewPickupKeys.length) {
            pickupJournal = pickupIntentTracker(restoreIsCurrent, targetId, 'restore');
            pickupContext = await pickupJournal.prepare(previewItem.scanDate || getFormattedDate(), previewPickupKeys, moneyKept);
            if (!pickupContext || !pickupJournal.start()) {
                if (!moneyKept) throw new Error('PICKUP_ADMISSION_FAILED');
                pickupJournal.release();
                pickupJournal = null;
            }
            stopIfSwitched();
        }
        const restoreClock = captureClockOperation();
        if (!restoreClock.current()) throw new Error('RESTORE_CLOCK_UNTRUSTED');
        saveRestoreClaim(restoredId, { token, targetId });
        const claimed = authorization.kind === 'allow'
            ? { item: cloneRestoreItem(authorization.source as DeletedParcelRow), targetId }
            : await claimDeletedItemForRestore(restoredId, token, targetId, previewItem, restoreIsCurrent);
        stopIfSwitched();
        targetId = claimed.targetId;
        saveRestoreClaim(restoredId, { token, targetId });
        activeRestoreClaims.set(restoredId, { token, targetId });

        const claimedSource = cloneRestoreItem(claimed.item);
        if (!trashConsumptionOf(claimedSource, 'restore', restoreOwner as TrashGenerationOwner, token, targetId)) throw new Error('RESTORE_GENERATION_HOLD');
        const itemToRestore = claimed.item;
        await rejectBlockedRestore(itemToRestore, token);
        if (restoreAwaitsLedgerView(itemToRestore)) throw new Error('RESTORE_LEDGER_UNSYNCED');
        const restoredTrash = { trashReason: itemToRestore.trashReason, deletedAt: itemToRestore.deletedAt, scanDate: itemToRestore.scanDate, isFromDeletion: itemToRestore.isFromDeletion, barcodes: cloneRestoreItem(itemToRestore)?.barcodes, deducted: barcodeEntriesOf(itemToRestore.barcodes).some(({ barcode }) => barcode?.isDeducted) };
        const { appliedRevenueDeltas, revenueScanDate } = refreshRestoredItem(itemToRestore, restoreClock);
        const restoredLedgerKey = await restoreLedgerKeyFor(restoredTrash, restoredId, appliedRevenueDeltas);
        stopIfSwitched();
        const applyRestoreMergeInto: RestoreMerge = (target, addedCodes, insertMissing = true) => restoreMergeInto(target, itemToRestore, restoredId, addedCodes, insertMissing);

        let prepared = await applyClaimedRestoreToHistory(targetId, restoredId, token, itemToRestore, applyRestoreMergeInto, restoreIsCurrent, restoreClock);
        stopIfSwitched();
        if (prepared.targetChanged) {
            targetId = generateUniqueId();
            saveRestoreClaim(restoredId, { token, targetId });
            await moveRestoreTarget(claimedSource, restoredId, { token, targetId }, restoreIsCurrent);
            stopIfSwitched();
            activeRestoreClaims.set(restoredId, { token, targetId });
            prepared = await applyClaimedRestoreToHistory(targetId, restoredId, token, itemToRestore, applyRestoreMergeInto, restoreIsCurrent, restoreClock);
            stopIfSwitched();
        }
        if (prepared.targetChanged || !prepared.item) throw new Error('RESTORE_TARGET_CHANGED');
        await rejectBlockedRestore(claimedSource, token);
        stopIfSwitched();
        const callPatch = newerCallMarkOf(itemToRestore, prepared.item);
        const lostCodes = new Set(prepared.lost || []);
        const closedMarks = restoredPickupMarksOf(itemToRestore, prepared.item, lostCodes);
        const pickupMarks = trashReasonDeducted(claimedSource) ? closedMarks : [];
        const consumption = trashConsumptionOf(claimedSource, 'restore', restoreOwner as TrashGenerationOwner, token, targetId);
        const finalization = { token, targetId, finalizedAt: getServerNow() };
        const pickupPlan = { targetId, revenueScanDate, consumption, finalization, preparedItem: prepared.item, moneyKept, closedMarks, pickupMarks };
        pickupJournal = bindRestorePickup(pickupJournal, pickupPlan);
        restoreBound = true;
        noteRestoreFinal(restoredId, finalization);
        await finalizeClaimedRestore(restoredId, token, targetId, appliedRevenueDeltas, restoredLedgerKey, callPatch, lostCodes.size > 0 && !barcodeEntriesOf(prepared.item.barcodes).length,
            consumption, finalization, claimedSource);
        stopIfSwitched();
        const pickupSaved = await settleRestorePickup(pickupJournal, pickupContext, pickupPlan);
        stopIfSwitched();
        dropRestoreClaim(restoredId, true);
        if (!pickupJournal || pickupSaved) await clearRestoreFinalization(restoredId, token, restoreIsCurrent).then(() => dropRestoreClaim(restoredId, false), () => {});
        stopIfSwitched();
        showRestoreResult(restoredId, targetId, lostCodes, pickupSaved);
    } catch (error) {
        if (pickupJournal && !restoreBound && restoreIsCurrent()) pickupJournal.abort();
        if (!restoreRefusalShown(restoredId, error as RestoreFailure | null | undefined, restoreIsCurrent)) await resyncAfterFailedRestore(restoredId, error as RestoreFailure | null | undefined, restoreIsCurrent);
    } finally {
        if (pickupJournal) pickupJournal.release();
        restoreInFlight.delete(restoredId);
        if (restoreIsCurrent() && modalIsOpen('recentlyDeletedModal')) renderRecentlyDeleted();
    }
}

export function promptPermanentDelete(id?: string) {
    uiState.pendingPermanentDeleteId = id as string;
    setModalDisplay('recentlyDeletedModal', 'none');
    openModalHelper('permanentDeleteWarningModal');
}

export function cancelPermanentDelete() {
    uiState.pendingPermanentDeleteId = null;
    closeModal('permanentDeleteWarningModal');
    openRecentlyDeletedModal();
}

export async function releaseStaleRestoreClaimForPurge(id: string | null | undefined, isCurrent = () => true) {
    const purgeDb = firebaseState.db, api = firebaseState.fb, generation = firebaseState.authGeneration;
    if (!purgeDb || !api || !id || !/^[a-zA-Z0-9_-]+$/.test(id)) return false;
    const current = () => isCurrent() && firebaseState.db === purgeDb && firebaseState.fb === api && firebaseState.authGeneration === generation;
    if (!current()) return false;
    const source = (await dbOp(api.get(api.ref(purgeDb, `zoew_recently_deleted_cod_dod/${id}`)))).val();
    if (!current()) return false;
    if (!source?.restoreClaim) return true;
    const clockOperation = captureClockOperation();
    if (!clockOperation.current()) return false;
    if (source.restoreBlocked === true || isActiveRestoreClaim(source.restoreClaim)) return false;
    const claim = source.restoreClaim;
    if (typeof claim.targetId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(claim.targetId)) return false;
    const target = (await dbOp(api.get(api.ref(purgeDb, `zoew_scan_history_cod_dod/${claim.targetId}`)))).val();
    if (!current() || !clockOperation.current() || target?.restoreClaimId === id) return false;
    if (source.restoreAttestationId) {
        const result = await requestRestoreAuthorization({ ...source, id }, {
            token: claim.token as string, targetId: claim.targetId, current: () => current() && clockOperation.current(), action: 'release'
        }).catch(() => null);
        return current() && result?.kind === 'released';
    }
    let released = false;
    await dbOp(api.runTransaction(api.ref<DeletedParcelRow>(purgeDb, `zoew_recently_deleted_cod_dod/${id}`), (currentItem) => {
        released = false;
        if (!current()) return;
        if (!clockOperation.current()) return;
        if (!currentItem?.restoreClaim) { released = true; return; }
        if (currentItem.restoreBlocked === true || isActiveRestoreClaim(currentItem.restoreClaim)) return;
        if (currentItem.restoreClaim.token !== claim.token || currentItem.restoreClaim.targetId !== claim.targetId) return;
        delete currentItem.restoreClaim;
        if (barcodeEntriesOf(currentItem.barcodes).some(({ barcode }) => barcodeZtoSigned(barcode))) currentItem.restoreBlocked = true;
        released = true;
        return currentItem;
    }));
    return current() && released;
}

export async function executePermanentDelete() {
    const id = uiState.pendingPermanentDeleteId;
    uiState.pendingPermanentDeleteId = null;
    closeModal('permanentDeleteWarningModal');
    if (!id) { openRecentlyDeletedModal(); return; }
    const item = dataState.deletedItems.find(candidate => candidate.id === id);
    if (!item || trashRowBusy(id)) { openRecentlyDeletedModal(); return; }
    const source = JSON.parse(JSON.stringify(item));
    const owner = { db: firebaseState.db, sdk: firebaseState.fb, generation: firebaseState.authGeneration,
        uid: firebaseState.auth?.currentUser?.uid, scope: liveShopScope() };
    const current = () => owner.db === firebaseState.db && owner.sdk === firebaseState.fb && owner.generation === firebaseState.authGeneration
        && owner.uid === firebaseState.auth?.currentUser?.uid && owner.scope === liveShopScope();
    const refresh = async () => {
        const displayed = dataState.deletedItems;
        const fresh = await readRestoreServerNode<DeletedParcelRow>(owner.sdk as BackendSdk, owner.db as BackendDatabase, 'zoew_recently_deleted_cod_dod/' + id);
        if (!current() || dataState.deletedItems !== displayed) return;
        const visible = rawSnapshotToItemList(fresh === null ? {} : { [id]: fresh && typeof fresh === 'object' && !Array.isArray(fresh) ? { ...fresh, id } : fresh }, 'deleted')
            .map(normalizeBarcodesOf)[0];
        const index = dataState.deletedItems.findIndex(candidate => candidate.id === id);
        if (!visible) { if (index !== -1) dataState.deletedItems.splice(index, 1); }
        else if (index === -1) dataState.deletedItems.push(visible);
        else dataState.deletedItems.splice(index, 1, visible);
        renderRecentlyDeleted();
    };
    try {
        purgeInFlight.add(id);
        openRecentlyDeletedModal();
        const released = await releaseStaleRestoreClaimForPurge(id, current);
        if (!current()) return;
        if (!released) throw new Error('REGISTRY_PURGE_HOLD');
        const done = await notifyIfSlow(purgeTrashWithRegistry(source), TRASH_WRITE_SLOW_NOTICE_MS,
            '⏳ កំពុងផ្ទៀងការលុប និងសិទ្ធិ Barcode… ទិន្នន័យនៅរង់ចាំរហូតដល់មានភស្តុតាង។');
        if (!current()) return;
        if (!done) throw new Error(done === null ? 'REGISTRY_PURGE_DEDUCTION_PENDING' : 'REGISTRY_PURGE_HOLD');
        await refresh();
    } catch (error) {
        if (!current()) return;
        try { await refresh(); } catch (readError) {}
        if (current()) showToast((error as RestoreFailure | null | undefined)?.message === 'REGISTRY_PURGE_DEDUCTION_PENDING'
            ? '⏳ ការដកប្រាក់នៃកញ្ចប់នេះមិនទាន់បញ្ចប់នៅឧបករណ៍ដែលដក ឬសម្អាត — បើកឧបករណ៍នោះពេលមានបណ្តាញ ឬរង់ចាំ ៖ ពេលផុតរយៈរក្សាទុកក្នុងធុងសំរាម App ដកប្រាក់ និងលុបដោយខ្លួនឯង'
            : '⏳ ការលុបមិនទាន់បានផ្ទៀងបញ្ចប់។ សូមរង់ចាំ Sync ហើយពិនិត្យធុងសំរាមម្ដងទៀត។');
    } finally {
        purgeInFlight.delete(id);
        if (current() && modalIsOpen('recentlyDeletedModal')) renderRecentlyDeleted();
    }
}
