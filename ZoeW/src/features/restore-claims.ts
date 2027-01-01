import { failureOf, fieldsOf, must } from '../core/check';
import { captureClockOperation, cleanupClockIsTrustworthy, getServerNow } from '../core/clock';
import { quietlyAs } from '../core/quiet';
import { createRetryPace } from '../core/retry-pace';
import { liveShopScope, shopScope } from '../core/shop-scope';
import { dataState, firebaseState } from '../core/state';
import { appLocalStore, safeStoreGet, safeStoreSet } from '../core/storage';
import { DB_LISTENER_KEY_DELETED } from '../core/text';
import { barcodeEntriesOf, barcodeZtoSigned, cloneRestoreItem, generateUniqueId, restoreAddedCodesOf } from '../domain/barcode';
import { activeRestoreClaims, isActiveRestoreClaim } from '../domain/restore-claim';
import { trashGenerationOf } from '../domain/trash-generation';
import { dbListenerViewIsStale } from '../services/listener-health';
import { dbOp } from '../services/network';
import { rowOperationActive } from '../services/row-operation-lock';
import { showToast } from '../ui/toast';
import { restoreRowWithout } from './restore-merge';
import { trashRestoreBlockOf } from './zto-final-marks';
import { requestRestoreAuthorization } from './zto-restore-status';
import type { DeletedParcelRow, ParcelRow } from '../domain/parcel';
import type { RestoreClaimTarget } from '../domain/restore-claim';
import type { BackendTransactionResult } from '../services/backend-types';

type StoredRestoreClaim = RestoreClaimTarget & { scope?: string; spent?: boolean; finals?: number[] };
export const RESTORE_CLAIM_FUTURE_MS = 10 * 60 * 1000;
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

export const restoreCancellationInFlight = new Set<string>();
export const restoreRecoveryHolds = new Set<string>();
export const RESTORE_RECOVERY_REQUIRED_TEXT = '⚠️ ការស្តារនេះជាប់ (ទិន្នន័យការស្តារមិនត្រូវគ្នា) — បានរាយការណ៍ទៅអ្នកថែទាំ · កញ្ចប់នៅក្នុងធុងសំរាម មិនបូកប្រាក់វិញ។';

export async function cancelBlockedRestore(id: string, expectedToken?: string | null, opts?: { evidenceOnly?: boolean }) {
    if (!/^[a-zA-Z0-9_-]+$/.test(id) || restoreCancellationInFlight.has(id)) return 'pending';
    const api = firebaseState.fb, cancelDb = firebaseState.db, generation = firebaseState.authGeneration, scope = shopScope();
    if (!api || !cancelDb) return 'pending';
    const current = () => firebaseState.db === cancelDb && firebaseState.authGeneration === generation && shopScope() === scope;
    let frozen: DeletedParcelRow | null = null, alreadyFrozen = false, rowWritten = false;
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
                if (failureOf(error).message !== 'RESTORE_ZTO_FINAL' || !failureOf(error).source || !failureOf(error).attestedTerminal) return 'pending';
                frozen = cloneRestoreItem(failureOf(error).source as DeletedParcelRow);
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
                return restoreRowWithout(item, (b) => b.code !== undefined && inserted.has(b.code));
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

let restoreRecoveryHoldScope = '';
const restoreCancelPace = createRetryPace(3);

function restoreCancelTurnOf(item: DeletedParcelRow) {
    return [shopScope(), firebaseState.authGeneration, item.id, item.restoreClaim?.token, item.restoreBlocked === true, trashRestoreBlockOf(item, true)].join('|');
}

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
    restoreCancelPace.keepOnly(rows.map(restoreCancelTurnOf));
    for (const item of rows) {
        if (!current()) return;
        const itemId = item.id;
        const turn = restoreCancelTurnOf(item);
        if (!itemId || restoreCancelPace.resting(turn) || !restoreAwaitsCancellation(dataState.deletedItems.find(entry => entry?.id === itemId))) continue;
        restoreCancelPace.tried(turn);
        const outcome = await cancelBlockedRestore(itemId, typeof item.restoreClaim === 'string' ? undefined : must(item.restoreClaim, 'restoreClaim').token, { evidenceOnly: true });
        if (!current()) return;
        if (outcome === 'recovery-required' && !restoreRecoveryHolds.has(itemId)) {
            restoreRecoveryHolds.add(itemId);
            if (window.ZoeErrors) ZoeErrors.capture(new Error('Restore held: prepared row cannot be cancelled'), { zone: 'money', context: 'resumeBlockedRestoreCancellations', itemId: item.id, targetId: typeof item.restoreClaim === 'string' ? '' : fieldsOf(item.restoreClaim).targetId || '' });
            showToast(RESTORE_RECOVERY_REQUIRED_TEXT);
        }
    }
}

export async function rejectBlockedRestore(item: DeletedParcelRow, expectedToken?: string, attestedTerminal: boolean | undefined = false) {
    const block = trashRestoreBlockOf(item);
    if (!block && !attestedTerminal) return;
    if (block === 'returned' && !expectedToken && !item.restoreClaim && item.restoreBlocked !== true) throw new Error('RESTORE_ZTO_FINAL');
    const outcome = await cancelBlockedRestore(must(item.id, 'trash id'), expectedToken);
    if (outcome === 'recovery-required') throw new Error('RESTORE_RECOVERY_REQUIRED');
    if (outcome !== 'cancelled') throw new Error('RESTORE_CANCEL_PENDING');
    throw new Error('RESTORE_ZTO_FINAL');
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
    let claimedItem: DeletedParcelRow | null = null;
    let replacedClaim: { token?: string | undefined; targetId?: string | undefined } | null = null;
    let claimStatus = 'ALREADY_RESTORED';
    let claimedTargetId = targetId;
    const trashRef = must(firebaseState.fb, 'fb').ref<DeletedParcelRow>(must(firebaseState.db, 'db'), `zoew_recently_deleted_cod_dod/${id}`);
    const result = await dbOp(must(firebaseState.fb, 'fb').runTransaction(trashRef, (currentItem) => {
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
    const result = await dbOp(must(firebaseState.fb, 'fb').runTransaction(must(firebaseState.fb, 'fb').ref<DeletedParcelRow>(must(firebaseState.db, 'db'), `zoew_recently_deleted_cod_dod/${id}`), (currentItem) => {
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

export const RESTORE_SAFE_ID = /^[a-zA-Z0-9_-]+$/;

export function knownRestoreClaimOf(restoredId: string) {
    const stored = storedRestoreClaims()[restoredId];
    const savedClaim = stored && !stored.spent && stored.scope === liveShopScope() && typeof stored.token === 'string' && typeof stored.targetId === 'string' && RESTORE_SAFE_ID.test(stored.targetId) ? stored : null;
    return activeRestoreClaims.get(restoredId) || savedClaim;
}

export function expiredRestoreClaimOf(previewItem: DeletedParcelRow): RestoreClaimTarget | null {
    const claim = previewItem.restoreClaim;
    return claim && !isActiveRestoreClaim(claim) && typeof claim.token === 'string' && claim.token
        && typeof claim.targetId === 'string' && RESTORE_SAFE_ID.test(claim.targetId) ? { token: claim.token, targetId: claim.targetId } : null;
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
        }).catch(quietlyAs('restore', null));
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
