import { getServerClockBounds } from '../core/clock';
import { dataState } from '../core/state';
import { DB_LISTENER_KEY_HISTORY, DB_LISTENER_KEY_DELETED } from '../core/text';
import { dbListenerViewIsStale } from '../services/listener-health';
import { rowOperationActive } from '../services/row-operation-lock';
import { readRestoreServerNode } from '../services/server-node';
import { trashGenerationOwnerCurrent, readTrashConsumption } from '../services/trash-generation';
import type { TrashGenerationOwner } from '../services/trash-generation';
import { barcodeEntriesOf } from './barcode';
import { canonicalBarcodeRegistryKey } from './barcode-key';
import { cleanupHistoryForRecovery } from './cleanup-collected';
import { patchCleanupJournalEntry } from './cleanup-journal';
import { cleanupTrashCodes, trashSlotSharesClaim, cleanupTrashLifecycleMatches } from './cleanup-row';
import { prepareCleanupTrashGeneration } from './cleanup-trash-slot';
import type { CleanupJournalEntry, CleanupRow, CleanupTrash, CleanupStanding, CleanupSlotPlan, CleanupBarcode } from './cleanup-types';
import { CLEANUP_NOWHERE_BREAK_MS, CLEANUP_NOWHERE_HOLD_MS } from './time-limits';
import { forgetTrashClaim, trashClaimOnlyOurs, dropTrashClaim } from './trash-claim';
import { trashConsumptionSame, trashGenerationOf, trashSourceUnconsumed } from './trash-generation';
import type { TrashConsumption } from './trash-generation';

export async function cleanupMoveLanding(entry: CleanupJournalEntry, owner: TrashGenerationOwner): Promise<'never' | 'landed' | 'unsure' | 'wait'> {
    const { claim, trashItem, scope } = entry;
    if (!claim || !cleanupTrashCodes(trashItem).size) return 'unsure';
    let row: CleanupRow;
    try {
        row = await readRestoreServerNode(owner.sdk, owner.db, `zoew_scan_history_cod_dod/${entry.id}`);
    } catch (readErr) {
        return 'wait';
    }
    if (!trashGenerationOwnerCurrent(owner)) return 'wait';
    if (!barcodeEntriesOf(row?.barcodes).some(({ barcode }) => barcode?.trashClaim === claim)) {
        forgetTrashClaim(claim);
        return entry.fenced !== true && trashClaimOnlyOurs(claim) ? 'landed' : 'unsure';
    }
    if (!patchCleanupJournalEntry(trashItem.id, { fenced: true }, trashItem, scope)) return 'wait';
    const dropped = await dropTrashClaim(entry.id, claim);
    if (dropped === 'stripped') return 'never';
    if (dropped === 'absent' && entry.fenced !== true && trashGenerationOwnerCurrent(owner)) patchCleanupJournalEntry(trashItem.id, { fenced: false }, trashItem, scope);
    return 'wait';
}

export async function cleanupTrashStanding(trashItem: CleanupTrash, owner: TrashGenerationOwner): Promise<CleanupStanding> {
    const before = await readTrashConsumption(trashItem.id, owner);
    if (!before.ok) return { state: 'wait' };
    let occupant: CleanupRow;
    try {
        occupant = await readRestoreServerNode(owner.sdk, owner.db, `zoew_recently_deleted_cod_dod/${trashItem.id}`);
    } catch (readErr) {
        return { state: 'wait' };
    }
    const after = await readTrashConsumption(trashItem.id, owner);
    if (!after.ok || !trashGenerationOwnerCurrent(owner) || before.value !== after.value && !trashConsumptionSame(before.value, after.value)) return { state: 'wait' };
    const receipt = after.value, generation = trashGenerationOf(trashItem);
    if (receipt && receipt.generation === generation && receipt.deletedAt === trashItem.deletedAt) {
        if (receipt.kind === 'purge') return occupant && trashSlotSharesClaim(occupant, trashItem) ? { state: 'replaced', occupant } : { state: 'purged', receipt };
        if (receipt.rowBirth === (trashItem.createdAt ?? 0)) return { state: 'restored', receipt };
    }
    const unconsumed = trashSourceUnconsumed(trashItem, receipt);
    if (!occupant) return { state: !generation ? 'wait' : unconsumed ? 'empty' : 'replaced' };
    if (!cleanupTrashLifecycleMatches(occupant, trashItem)) return { state: !generation || occupant.deletedAt === trashItem.deletedAt ? 'wait' : 'replaced', occupant };
    const busy = rowOperationActive(occupant) || (['restoreClaim', 'restoreClaimId', 'restoreClaimToken'] as const).some((key) => occupant[key] !== undefined && occupant[key] !== null);
    return { state: unconsumed && !busy ? 'ours' : 'wait' };
}

export async function cleanupWhereabouts(entry: CleanupJournalEntry, occupant: CleanupRow, landed: boolean, owner: TrashGenerationOwner): Promise<'wait' | 'elsewhere' | 'nowhere'> {
    const trashItem = entry.trashItem;
    if (dbListenerViewIsStale(DB_LISTENER_KEY_HISTORY) || dbListenerViewIsStale(DB_LISTENER_KEY_DELETED)) return 'wait';
    const history = await cleanupHistoryForRecovery(entry.id, trashItem, owner.db);
    if (!history || !trashGenerationOwnerCurrent(owner)) return 'wait';
    const copies = dataState.deletedItems.filter((item) => item && item.id !== trashItem.id);
    if ([occupant, ...history, ...copies].some((item) => item && trashSlotSharesClaim(item, trashItem))) return 'elsewhere';
    if (landed) return 'nowhere';
    try {
        const lives = await Promise.all(barcodeEntriesOf(trashItem.barcodes).filter(({ barcode }) => barcode?.code).map(async ({ barcode }) => {
            const held = await readRestoreServerNode<{ intent?: unknown } | true>(owner.sdk, owner.db, `zoew_barcode_registry/${canonicalBarcodeRegistryKey(barcode.code)}`);
            return barcode.scanIntent ? !!held && held !== true && held.intent === barcode.scanIntent : held === true;
        }));
        if (!trashGenerationOwnerCurrent(owner)) return 'wait';
        return lives.includes(false) ? 'elsewhere' : 'nowhere';
    } catch (readErr) {
        return 'wait';
    }
}

export function cleanupNowhereHeld(entry: CleanupJournalEntry) {
    const bounds = getServerClockBounds();
    if (!bounds) return true;
    const seen = entry.nowhere, now = Math.ceil(bounds.upperMs);
    const kept = !!seen && seen.since > 0 && seen.since <= seen.seen && seen.seen <= now && now - seen.seen <= CLEANUP_NOWHERE_BREAK_MS;
    if (kept && bounds.lowerMs - seen.since >= CLEANUP_NOWHERE_HOLD_MS) return false;
    patchCleanupJournalEntry(entry.trashItem.id, { nowhere: { since: kept ? seen.since : now, seen: now } }, entry.trashItem, entry.scope);
    return true;
}

export async function rekeyCleanupEntry(entry: CleanupJournalEntry, owner: TrashGenerationOwner) {
    const trashItem = entry.trashItem;
    const plan: CleanupSlotPlan = { deletedAt: 0, trashGeneration: null, trashTargetId: null };
    if (!await prepareCleanupTrashGeneration(trashItem, plan, owner) || !plan.trashTargetId || plan.trashGeneration === null) return;
    patchCleanupJournalEntry(trashItem.id, { trashItem: { ...trashItem, id: plan.trashTargetId, trashGeneration: plan.trashGeneration, deletedAt: plan.deletedAt } }, trashItem, entry.scope);
}

export async function cleanupRestoreMovedOn(trashItem: CleanupTrash, receipt: TrashConsumption, owner: TrashGenerationOwner) {
    try {
        const target = await readRestoreServerNode(owner.sdk, owner.db, `zoew_scan_history_cod_dod/${receipt.targetId}`);
        const identity = (barcode: CleanupBarcode) => barcode?.code + '|' + (barcode?.createdAt ?? 0);
        const held = new Set(barcodeEntriesOf(target?.barcodes).map(({ barcode }) => identity(barcode)));
        return trashGenerationOwnerCurrent(owner) && barcodeEntriesOf(trashItem.barcodes).some(({ barcode }) => !held.has(identity(barcode)));
    } catch (readErr) {
        return false;
    }
}
