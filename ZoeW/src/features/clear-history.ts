import { allocateTrashGeneration, captureTrashGenerationOwner, readTrashConsumption, trashGenerationOwnerCurrent, type TrashGenerationOwner } from '../services/trash-generation';
import { TRASH_GENERATION_MAX, trashSourceUnconsumed } from '../domain/trash-generation';
import { cleanupAdmissionMatches, cleanupTrashLifecycleMatches } from '../domain/cleanup';
import { rowOperationActive } from '../services/row-operation-lock';
import { appLocalStore, safeStoreGet, safeStoreSet } from '../core/storage';
import { liveShopScope } from '../core/shop-scope';
import { dataState, firebaseState } from '../core/state';
import { captureClockOperation, getServerClockBounds, getServerNow } from '../core/clock';
import { TRASH_FINAL_CONFIRM_NOTE } from '../core/text';
import { cloneRestoreItem, generateUniqueId, rowCodes, stampTrashPolicy, stripHistoryOnlyMarkers, trashEntryIsFinal } from '../domain/barcode';
import { getManualZtoTrashMode } from './lookup-config';
import { deleteSingleItem } from './entry-ops';
import { getCurrentFilterLabel } from './export';
import { requestPinBeforeConfig } from './pin';
import { activeRestoreClaims, readRestoreServerNode } from './restore';
import { updateRecentPhonesList } from '../services/db-listeners';
import { dbOp, dbOpStalled } from '../services/network';
import { refreshCurrentHistoryView } from '../ui/history-refresh';
import { CLEAR_HISTORY_CLAIM_LEASE_MS, activeClearHistoryClaims } from '../ui/history-render';
import { getFilteredDataByDate } from '../ui/more-menu';
import { askInApp } from '../ui/ask';
import { showToast, startJobToast } from '../ui/toast';
import { itemHasLiveTrashClaim } from '../domain/trash-claim';
import type { DeletedParcelRow, ParcelRow } from '../domain/parcel';
import type { BackendFinalization, CaughtFailure } from '../services/backend-types';
type ClearClaim = { token: string; claimedAt: number; deletedAt: number; trashGeneration: number };
type ClearClaimView = Partial<ClearClaim> | null | undefined;
type ClearFailure = CaughtFailure & { clearFinalUnknown?: unknown };
type ClearReceipts = Record<string, { token?: unknown; scope?: unknown }>;

export const CLEAR_FINAL_UNKNOWN_TEXT = 'App មិនទាន់បានចម្លើយថាលុបចប់ឬនៅ។ សូមរង់ចាំ Sync ៖ បើទិន្នន័យនៅក្នុងបញ្ជី សូមលុបម្តងទៀត។';
const CLEAR_RECEIPTS_KEY = 'zoew_clear_receipts_v1';

export function storedClearReceipts(): ClearReceipts {
    try {
        const parsed = JSON.parse(safeStoreGet(appLocalStore, CLEAR_RECEIPTS_KEY) || '{}');
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (e) { return {}; }
}

export function noteClearReceipt(id: string, token: string | null) {
    const receipts = storedClearReceipts();
    if (token) receipts[id] = { token, scope: liveShopScope() };
    else delete receipts[id];
    safeStoreSet(appLocalStore, CLEAR_RECEIPTS_KEY, JSON.stringify(receipts));
}

let clearHistoryRun: TrashGenerationOwner | null = null;
const clearTokenOwners = new Map<string, { token: string; owner: TrashGenerationOwner }>();

function forgetClearToken(id: string, token: string, owner: TrashGenerationOwner | null) {
    const held = clearTokenOwners.get(id);
    if (held?.token !== token || held.owner !== owner) return;
    clearTokenOwners.delete(id);
    if (activeClearHistoryClaims.get(id) === token) activeClearHistoryClaims.delete(id);
}

export function resetClearHistoryOperationState() {
    dataState.clearHistoryInFlight = false;
    clearHistoryRun = null;
    clearTokenOwners.clear();
    dataState.pickupResetInFlight = false;
    activeRestoreClaims.clear();
    activeClearHistoryClaims.clear();
}

export function clearHistoryClaimValid(claim: ClearClaimView): claim is ClearClaim {
    return !!claim && typeof claim === 'object' && !Array.isArray(claim) && Object.keys(claim).length === 4
        && typeof claim.token === 'string' && claim.token.length > 0 && claim.token.length <= 2048
        && (['claimedAt', 'deletedAt', 'trashGeneration'] as const).every(key => Number.isSafeInteger(claim[key]) && claim[key] > 0 && claim[key] <= TRASH_GENERATION_MAX);
}

export function isActiveClearHistoryClaim(claim: ClearClaimView) {
    const claimedAt = claim && parseFloat(claim.claimedAt);
    const bounds = getServerClockBounds();
    if (claim && !bounds) return true;
    return !!(claim && bounds && typeof claim.token === 'string' && claim.token && isFinite(claimedAt as number) && (claimedAt as number) <= bounds.upperMs && (bounds.lowerMs - (claimedAt as number)) < CLEAR_HISTORY_CLAIM_LEASE_MS);
}

export const staleClearClaimSweeps = new Set();

export function releaseStaleClearHistoryClaim(item: ParcelRow | null | undefined) {
    if (!firebaseState.db || !firebaseState.fb || !item || !item.id || !/^[a-zA-Z0-9_-]+$/.test(item.id)) return;
    const owner = captureTrashGenerationOwner();
    const clock = captureClockOperation();
    if (!owner || !clock.current()) return;
    if (!clearHistoryClaimValid(item.clearClaim) || isActiveClearHistoryClaim(item.clearClaim)) return;
    if (activeClearHistoryClaims.has(item.id)) return;
    if (staleClearClaimSweeps.has(item.id)) return;
    staleClearClaimSweeps.add(item.id);
    const release = () => { staleClearClaimSweeps.delete((item as ParcelRow).id); };
    dbOp(owner.sdk.runTransaction(owner.sdk.ref<ParcelRow>(owner.db, `zoew_scan_history_cod_dod/${item.id}`), (currentItem) => {
        if (!trashGenerationOwnerCurrent(owner) || !clock.current() || activeClearHistoryClaims.has(item.id)) return;
        if (rowOperationActive(currentItem)) return;
        if (!currentItem || !clearHistoryClaimValid(currentItem.clearClaim)) return;
        if (isActiveClearHistoryClaim(currentItem.clearClaim)) return;
        delete currentItem.clearClaim;
        return currentItem;
    })).then(release, (error) => {
        release();
        if (dbOpStalled(error)) return;
        console.error('Failed to release stale clear-history claim for', item.id, error);
        if (window.ZoeErrors) ZoeErrors.capture(error, { zone: 'money', context: 'releaseStaleClearHistoryClaim', itemId: item.id });
    });
}

export function generateClearHistoryClaimToken() {
    return 'clear_' + generateUniqueId() + '_' + Math.random().toString(36).slice(2);
}

export function buildClearHistoryTrashItem(item: DeletedParcelRow, id: string, mode = getManualZtoTrashMode()) {
    const trashItem = cloneRestoreItem(item);
    if (!trashItem || !clearHistoryClaimValid(item.clearClaim)) return null;
    trashItem.id = id;
    stripHistoryOnlyMarkers(trashItem);
    trashItem.deletedAt = item.clearClaim.deletedAt;
    trashItem.trashGeneration = item.clearClaim.trashGeneration;
    trashItem.isFromDeletion = true;
    trashItem.trashReason = 'delete';
    if (Array.isArray(trashItem.barcodes)) {
        trashItem.barcodes = trashItem.barcodes.map((barcode) => ({ ...barcode, isFromDeletion: true }));
    }
    return stampTrashPolicy(trashItem, mode);
}

export async function claimHistoryItemForClear(id: string, token: string, owner = captureTrashGenerationOwner()) {
    const clock = captureClockOperation();
    if (!owner) throw new Error('CLEAR_HISTORY_SESSION_SWITCHED');
    const path = `zoew_scan_history_cod_dod/${id}`;
    const expected = await readRestoreServerNode<ParcelRow>(owner.sdk, owner.db, path);
    if (!trashGenerationOwnerCurrent(owner)) throw new Error('CLEAR_HISTORY_SESSION_SWITCHED');
    if (!expected) throw new Error('CLEAR_HISTORY_MISSING');
    if (rowOperationActive(expected)) throw new Error('ROW_OPERATION_BUSY');
    const existing = expected.clearClaim;
    const resume = existing?.token === token;
    if (!resume && !clock.current()) throw new Error('CLEAR_HISTORY_CLOCK_CHANGED');
    if (existing && !clearHistoryClaimValid(existing)) throw new Error('CLEAR_HISTORY_GENERATION_HOLD');
    if (existing && existing.token !== token && isActiveClearHistoryClaim(existing)) throw new Error('CLEAR_HISTORY_IN_PROGRESS');
    const deletedAt = resume ? existing.deletedAt : getServerNow();
    const generation = resume ? existing.trashGeneration : await allocateTrashGeneration(id, owner, deletedAt);
    if (generation === null || !trashGenerationOwnerCurrent(owner)) throw new Error('CLEAR_HISTORY_GENERATION_HOLD');
    if (!resume && !clock.current()) throw new Error('CLEAR_HISTORY_CLOCK_CHANGED');
    const planned = resume ? existing : { token, claimedAt: getServerNow(), trashGeneration: generation, deletedAt };
    if (!clearHistoryClaimValid(planned)) throw new Error('CLEAR_HISTORY_GENERATION_HOLD');
    let status = 'CLEAR_HISTORY_MISSING';
    clearTokenOwners.set(id, { token, owner });
    activeClearHistoryClaims.set(id, token);
    let result;
    try { result = await dbOp(owner.sdk.runTransaction(owner.sdk.ref<ParcelRow>(owner.db, path), currentItem => {
        if (!resume && !clock.current()) { status = 'CLEAR_HISTORY_CLOCK_CHANGED'; return; }
        if (!trashGenerationOwnerCurrent(owner) || !currentItem || !cleanupAdmissionMatches(expected, currentItem)) return;
        if (rowOperationActive(currentItem)) { status = 'ROW_OPERATION_BUSY'; return; }
        if (currentItem.restoreClaimId || currentItem.restoreClaimToken) { status = 'RESTORE_IN_PROGRESS'; return; }
        if (itemHasLiveTrashClaim(currentItem, getServerNow())) { status = 'CLEAR_HISTORY_IN_PROGRESS'; return; }
        currentItem.clearClaim = planned;
        status = 'CLEAR_HISTORY_CLAIMED';
        return currentItem;
    })); } catch (error) {
        if ((error as CaughtFailure | null | undefined)?.txOutcome === 'not-applied') forgetClearToken(id, token, owner);
        throw error;
    }
    if (result?.committed === false) forgetClearToken(id, token, owner);
    const acknowledged = result?.committed === true ? result.snapshot?.val() : null;
    if (!trashGenerationOwnerCurrent(owner) || !acknowledged || !clearHistoryClaimValid(acknowledged.clearClaim)
        || !Object.keys(planned).every(key => (acknowledged.clearClaim as Record<string, unknown>)[key] === (planned as Record<string, unknown>)[key])) throw new Error(status);
    return cloneRestoreItem(acknowledged);
}

export async function clearClearHistoryFinalization(id: string, token: string, owner = captureTrashGenerationOwner()) {
    if (!trashGenerationOwnerCurrent(owner)) throw new Error('CLEAR_HISTORY_SESSION_SWITCHED');
    await dbOp(owner.sdk.runTransaction(owner.sdk.ref<BackendFinalization>(owner.db, `zoew_clear_history_finalizations/${id}`), (currentFinalization) => {
        if (!trashGenerationOwnerCurrent(owner)) return;
        if (currentFinalization === null) return null;
        if (!currentFinalization || currentFinalization.token !== token) return;
        return null;
    }));
}

export async function finalizeClaimedHistoryClear(id: string, token: string, trashItem: DeletedParcelRow, owner = captureTrashGenerationOwner()) {
    const finalizeDb = firebaseState.db;
    const finalizeGeneration = firebaseState.authGeneration;
    const finalizeIsCurrent = () => trashGenerationOwnerCurrent(owner) && firebaseState.db === finalizeDb && firebaseState.authGeneration === finalizeGeneration;
    const updates = {
        [`zoew_clear_history_finalizations/${id}`]: { token, finalizedAt: getServerNow() },
        [`zoew_recently_deleted_cod_dod/${id}`]: trashItem,
        [`zoew_scan_history_cod_dod/${id}`]: null
    };
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt++) {
        if (!finalizeIsCurrent()) throw new Error('CLEAR_HISTORY_SESSION_SWITCHED');
        const consumption = await readTrashConsumption(id, owner as TrashGenerationOwner);
        if (!consumption.ok || !trashSourceUnconsumed(trashItem, consumption.value) || !finalizeIsCurrent()) throw new Error('CLEAR_HISTORY_GENERATION_HOLD');
        try {
            await dbOp((owner as TrashGenerationOwner).sdk.update((owner as TrashGenerationOwner).sdk.ref((owner as TrashGenerationOwner).db), updates));
            if (!finalizeIsCurrent()) throw new Error('CLEAR_HISTORY_SESSION_SWITCHED');
            return;
        } catch (error) {
            if (!finalizeIsCurrent()) throw new Error('CLEAR_HISTORY_SESSION_SWITCHED');
            lastError = error;
            let historySnapshot;
            let trashSnapshot;
            let finalizationSnapshot;
            try {
                [historySnapshot, trashSnapshot, finalizationSnapshot] = await dbOp(Promise.all([
                    (owner as TrashGenerationOwner).sdk.get((owner as TrashGenerationOwner).sdk.ref((owner as TrashGenerationOwner).db, `zoew_scan_history_cod_dod/${id}`)),
                    (owner as TrashGenerationOwner).sdk.get((owner as TrashGenerationOwner).sdk.ref((owner as TrashGenerationOwner).db, `zoew_recently_deleted_cod_dod/${id}`)),
                    (owner as TrashGenerationOwner).sdk.get((owner as TrashGenerationOwner).sdk.ref((owner as TrashGenerationOwner).db, `zoew_clear_history_finalizations/${id}`))
                ]));
            } catch (readError) {
                throw Object.assign(error as Error, { clearFinalUnknown: true });
            }
            if (!finalizeIsCurrent()) throw new Error('CLEAR_HISTORY_SESSION_SWITCHED');
            const finalization = finalizationSnapshot.exists() ? finalizationSnapshot.val() : null;
            if (!historySnapshot.exists() && trashSnapshot.exists() && cleanupTrashLifecycleMatches(trashSnapshot.val(), trashItem) && finalization && finalization.token === token) return;
            const currentHistory = historySnapshot.exists() ? historySnapshot.val() : null;
            if (!currentHistory || !currentHistory.clearClaim || currentHistory.clearClaim.token !== token) {
                throw new Error('CLEAR_HISTORY_CLAIM_LOST');
            }
            if (trashSnapshot.exists()) throw new Error('CLEAR_HISTORY_SLOT_TAKEN');
            if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 1500 * (attempt + 1)));
        }
    }
    throw lastError || new Error('CLEAR_HISTORY_FINAL_WRITE_FAILED');
}

export async function releaseOwnClearHistoryClaim(id: string, token: string, owner = captureTrashGenerationOwner()) {
    if (!trashGenerationOwnerCurrent(owner)) throw new Error('CLEAR_HISTORY_SESSION_SWITCHED');
    let released = false;
    const result = await dbOp(owner.sdk.runTransaction(owner.sdk.ref<ParcelRow>(owner.db, `zoew_scan_history_cod_dod/${id}`), (currentItem) => {
        released = false;
        if (!trashGenerationOwnerCurrent(owner)) return;
        if (rowOperationActive(currentItem)) return;
        if (!currentItem || !currentItem.clearClaim || currentItem.clearClaim.token !== token) return;
        delete currentItem.clearClaim;
        released = true;
        return currentItem;
    }));
    if (!result || !result.committed || !released) throw new Error('CLEAR_HISTORY_CLAIM_LOST');
}

export async function deleteBesideTakenTrashSlot(id: string, token: string, mode = getManualZtoTrashMode(), owner = captureTrashGenerationOwner()) {
    await releaseOwnClearHistoryClaim(id, token, owner);
    if (!trashGenerationOwnerCurrent(owner)) throw new Error('CLEAR_HISTORY_SESSION_SWITCHED');
    forgetClearToken(id, token, owner);
    if (!trashGenerationOwnerCurrent(owner)) throw new Error('CLEAR_HISTORY_SESSION_SWITCHED');
    const outcome = await deleteSingleItem(id, { confirmed: true, quiet: true, trashMode: mode });
    if (!trashGenerationOwnerCurrent(owner)) throw new Error('CLEAR_HISTORY_SESSION_SWITCHED');
    if (outcome === 'deleted') return;
    if (outcome === 'pending') throw new Error('CLEAR_HISTORY_DELETE_PENDING');
    if (outcome === 'blocked' || outcome === 'missing') throw new Error('CLEAR_HISTORY_IN_PROGRESS');
    throw new Error('CLEAR_HISTORY_DELETE_FAILED');
}

function toldClearHistoryRuns() {
    if (dataState.clearHistoryInFlight) showToast('⏳ ការលុបមុនកំពុងដំណើរការ — សូមរង់ចាំវាចប់សិន។');
    return dataState.clearHistoryInFlight;
}

export function requestPinBeforeClearHistory() {
    if (toldClearHistoryRuns()) return;
    requestPinBeforeConfig(clearHistory, 'clearHistory');
}

export async function clearHistory() {
    if (toldClearHistoryRuns()) return;
    const filterLabel = getCurrentFilterLabel();
    const clearedItems = getFilteredDataByDate();
    const clearedIds = clearedItems.map(item => item.id).filter(Boolean) as string[];
    if (clearedIds.length === 0) {
        showToast(`⚠️ គ្មានទិន្នន័យក្នុងតម្រង «${filterLabel}» ដើម្បីលុបទេ។`);
        return;
    }
    const finalNoteOf = (rows: ParcelRow[]) => trashEntryIsFinal(getManualZtoTrashMode(), rows) ? TRASH_FINAL_CONFIRM_NOTE : '';
    const finalNote = finalNoteOf(clearedItems);
    const asked = new Set<string | undefined>(clearedIds);
    const askedCodes = new Set(clearedItems.flatMap(rowCodes));
    const askedRowsHold = () => {
        const rows = dataState.scanHistory.filter(row => asked.has(row.id));
        return finalNoteOf(rows) === finalNote && rows.every(row => rowCodes(row).every(code => askedCodes.has(code)));
    };
    if (!await askInApp(`តើអ្នកពិតជាចង់លុបទិន្នន័យក្នុងតម្រង «${filterLabel}» ចំនួន ${clearedIds.length} ធាតុមែនទេ? (ទិន្នន័យថ្ងៃផ្សេងមិនប៉ះពាល់ទេ)${finalNote}`,
        '🗑️ លុប', () => !dataState.clearHistoryInFlight && askedRowsHold())) return;
    const safeIdPattern = /^[a-zA-Z0-9_-]+$/;
    if (!firebaseState.dbRefHistory || !firebaseState.dbRefDeleted || !firebaseState.db || !firebaseState.fb || clearedIds.some(id => !safeIdPattern.test(id))) {
        showToast("⚠️ មិនអាចលុបប្រវត្តិបានទេ! សូមពិនិត្យការតភ្ជាប់ Firebase ហើយសាកល្បងម្តងទៀត។");
        return;
    }

    const clearOwner = captureTrashGenerationOwner();
    if (!clearOwner) return;
    dataState.clearHistoryInFlight = true;
    clearHistoryRun = clearOwner;
    const clearMode = getManualZtoTrashMode();
    const clearIsCurrent = () => clearHistoryRun === clearOwner && trashGenerationOwnerCurrent(clearOwner);
    let clearedCount = 0;
    let blockedCount = 0;
    let failedCount = 0;
    let stalled = false;
    let unsure = false;
    const progress = () => `⏳ កំពុងលុប ${clearedCount + blockedCount + failedCount}/${clearedIds.length} ធាតុ...`;
    const job = startJobToast(progress());
    try {
        for (const id of clearedIds) {
            if (!clearIsCurrent()) return;
            job.step(progress());
            const previous = activeClearHistoryClaims.get(id);
            const retained = clearTokenOwners.get(id);
            const token = previous && retained?.token === previous && trashGenerationOwnerCurrent((retained as { owner: TrashGenerationOwner | null }).owner) ? previous : generateClearHistoryClaimToken();
            try {
                const claimedItem = await claimHistoryItemForClear(id, token, clearOwner);
                if (!clearIsCurrent()) return;
                const trashItem = buildClearHistoryTrashItem(claimedItem, id, clearMode);
                if (!trashItem) throw new Error('CLEAR_HISTORY_SOURCE_INVALID');
                noteClearReceipt(id, token);
                try {
                    await finalizeClaimedHistoryClear(id, token, trashItem, clearOwner);
                } catch (finalErr) {
                    if (dbOpStalled(finalErr) || (finalErr as ClearFailure | null | undefined)?.clearFinalUnknown) unsure = true;
                    if (!finalErr || (finalErr as ClearFailure).message !== 'CLEAR_HISTORY_SLOT_TAKEN') throw finalErr;
                    await deleteBesideTakenTrashSlot(id, token, clearMode, clearOwner);
                    clearedCount++;
                    continue;
                }
                if (!clearIsCurrent()) return;
                forgetClearToken(id, token, clearOwner);
                await clearClearHistoryFinalization(id, token, clearOwner).then(() => noteClearReceipt(id, null), () => {});
                clearedCount++;
            } catch (error) {
                if (!clearIsCurrent()) return;
                const code = error && (error as ClearFailure).message;
                if (code === 'CLEAR_HISTORY_DELETE_PENDING') { unsure = true; break; }
                if (code === 'ROW_OPERATION_BUSY' || code === 'CLEAR_HISTORY_MISSING' || code === 'CLEAR_HISTORY_IN_PROGRESS' || code === 'RESTORE_IN_PROGRESS' || code === 'CLEAR_HISTORY_CLAIM_LOST') {
                    blockedCount++;
                } else {
                    failedCount++;
                    console.error('Error clearing history item:', id, error);
                    if (window.ZoeErrors) ZoeErrors.capture(error, { zone: 'data', context: 'Error clearing history item', itemId: id });
                    if (dbOpStalled(error)) { stalled = true; break; }
                }
            }
        }
        refreshCurrentHistoryView();
        updateRecentPhonesList();
        if (unsure) {
            showToast(`⏳ ${clearedCount ? `បានលុប ${clearedCount} ធាតុ។ ` : ''}${CLEAR_FINAL_UNKNOWN_TEXT}`);
        } else if (stalled) {
            showToast(clearedCount
                ? `⚠️ បណ្តាញឆ្លើយមិនចេញ — លុបបានតែ ${clearedCount} ធាតុ។ សូមពិនិត្យអ៊ីនធឺណិត ហើយសាកល្បងម្តងទៀត។`
                : "⚠️ បណ្តាញឆ្លើយមិនចេញ — លុបមិនបានទេ។ ទិន្នន័យនៅរក្សាទុកដោយសុវត្ថិភាព។");
        } else if (clearedCount && !blockedCount && !failedCount) {
            showToast(`✅ បានលុបទិន្នន័យក្នុងតម្រង «${filterLabel}» ចំនួន ${clearedCount} ធាតុ!`);
        } else if (clearedCount) {
            showToast(`⚠️ បានលុប ${clearedCount} ធាតុ។ ធាតុខ្លះកំពុងត្រូវបានកែពីឧបករណ៍ផ្សេង ឬអាចសាកល្បងម្ដងទៀតបាន។`);
        } else if (blockedCount) {
            showToast("⚠️ ធាតុខ្លះត្រូវបានកែ ឬស្តារពីឧបករណ៍ផ្សេង។ សូមរង់ចាំបន្តិច ហើយសាកល្បងម្ដងទៀត។");
        } else {
            showToast(`⚠️ លុបទិន្នន័យក្នុងតម្រង «${filterLabel}» មិនបានជោគជ័យ! ទិន្នន័យនៅរក្សាទុកដោយសុវត្ថិភាព ហើយអាចសាកល្បងម្តងទៀតបាន។`);
        }
    } finally {
        job.end();
        if (clearHistoryRun === clearOwner) { clearHistoryRun = null; dataState.clearHistoryInFlight = false; }
    }
}
