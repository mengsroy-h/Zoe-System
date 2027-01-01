import { DB_LISTENER_KEY_DELETED, DB_LISTENER_KEY_HISTORY } from '../core/text';
import { liveShopScope } from '../core/shop-scope';
import { sessionVerificationRequired } from '../core/session-verification';
import { dataState } from '../core/state';
import { pickupPendingSummary, readPickupJournal } from '../domain/pickup-journal';
import { connectionFlowSnapshot } from '../services/connection-flow';
import { captureTrashGenerationOwner, trashGenerationOwnerCurrent, type TrashGenerationOwner } from '../services/trash-generation';
import { clearClearHistoryFinalization, noteClearReceipt, storedClearReceipts } from './clear-history';
import { saveRestoreClaim, storedRestoreClaims } from './restore-claims';
import { restoreInFlight } from './restore-standing';
import { readRestoreServerNode } from '../services/server-node';
import { activeRestoreClaims, clearRestoreFinalization } from '../domain/restore-claim';
import type { BackendFinalization } from '../services/backend-types';
import type { ParcelRow } from '../domain/parcel';
import { dbListenerViewIsStale } from '../services/listener-health';
import { quietly } from '../core/quiet';
import { must } from '../core/check';

type StoredReceipt = { token?: unknown; scope?: unknown; finals?: unknown[] };
type OwedReceipt = StoredReceipt & { token: string };

const ROW_ID = /^[a-zA-Z0-9_-]+$/;
let landedReceiptsSettling = false;

function owedHere(claims: Record<string, StoredReceipt | null>, view: ReadonlyArray<ParcelRow | null>, listenerKey: string, scope: string): Array<[string, OwedReceipt]> {
    const owed = Object.entries(claims).filter(([id, claim]) => ROW_ID.test(id) && claim?.scope === scope && typeof claim.token === 'string' && claim.token);
    if (!owed.length || dbListenerViewIsStale(listenerKey)) return [];
    const shown = new Set(view.map((item) => item?.id));
    return (owed as Array<[string, OwedReceipt]>).filter(([id]) => !shown.has(id));
}

async function settleRestore(id: string, claim: OwedReceipt, owner: TrashGenerationOwner, current: () => boolean) {
    if (restoreInFlight.has(id) || readPickupJournal().some((entry) => entry.restorePlan?.consumption?.sourceId === id)
        || pickupPendingSummary().reasons.includes('storage-unavailable')) return;
    if (await readRestoreServerNode(owner.sdk, owner.db, 'zoew_recently_deleted_cod_dod/' + id) !== null) return;
    const receipt = claim.finals?.length ? await readRestoreServerNode<{ token?: unknown; finalizedAt?: unknown }>(owner.sdk, owner.db, 'zoew_restore_finalizations/' + id) : null;
    if (receipt?.token === claim.token && must(claim.finals, 'finals').includes(receipt.finalizedAt)) await clearRestoreFinalization(id, claim.token, current);
    if (!current() || restoreInFlight.has(id) || storedRestoreClaims()[id]?.token !== claim.token) return;
    saveRestoreClaim(id, null);
    if (activeRestoreClaims.get(id)?.token === claim.token) activeRestoreClaims.delete(id);
}

async function settleClear(id: string, { token }: OwedReceipt, owner: TrashGenerationOwner, current: () => boolean) {
    if (dataState.clearHistoryInFlight || await readRestoreServerNode(owner.sdk, owner.db, 'zoew_scan_history_cod_dod/' + id) !== null) return;
    const receipt = await readRestoreServerNode<BackendFinalization>(owner.sdk, owner.db, 'zoew_clear_history_finalizations/' + id);
    if (receipt?.token === token) await clearClearHistoryFinalization(id, token, owner);
    if (current() && storedClearReceipts()[id]?.token === token) noteClearReceipt(id, null);
}

export async function settleLandedReceipts() {
    if (landedReceiptsSettling || sessionVerificationRequired()) return;
    const scope = liveShopScope();
    const restores = owedHere(storedRestoreClaims(), dataState.deletedItems, DB_LISTENER_KEY_DELETED, scope);
    const clears = owedHere(storedClearReceipts(), dataState.scanHistory, DB_LISTENER_KEY_HISTORY, scope);
    const owner = restores.length || clears.length ? captureTrashGenerationOwner() : null;
    if (!owner) return;
    const current = () => trashGenerationOwnerCurrent(owner);
    const quiet = () => {
        const flow = connectionFlowSnapshot();
        return current() && flow.phase === 'ready' && flow.pendingWrites === 0;
    };
    landedReceiptsSettling = true;
    try {
        for (const [settle, owed] of [[settleRestore, restores], [settleClear, clears]] as const) for (const [id, claim] of owed) {
            if (!quiet()) return;
            await settle(id, claim, owner, current).catch(quietly('landed-receipts'));
        }
    } finally { landedReceiptsSettling = false; }
}
