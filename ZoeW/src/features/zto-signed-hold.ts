import { memoBarcodeHold } from '../domain/cleanup';
import { elapsedSince } from '../core/elapsed';
import { ztoState } from '../core/state';
import { barcodeAbandonIsRipe, barcodeSignBasis } from '../domain/barcode';
import { pickupBarcodeKey } from '../domain/pickup-marks';
import { ZTO_STATUS_TTL_MS, loadZtoPickupStatusOnce, getZtoPickupVerdict, ztoVerdictCandidate } from '../services/zto-verdicts';
import { ztoPalmWaitOf } from './zto-palm-waits';
import { ZTO_ABANDON_HOLD_MAX_MS } from './zto-signed-sweep';
import { ztoAutoCloseEnabled } from './zto-switches';
import type { ParcelRow } from '../domain/parcel';
import type { CleanupHoldOf } from '../domain/cleanup-types';

export function abandonZtoSignedHolds(item: ParcelRow | null | undefined, itemTimestamp: number, currentTime: number, holdOf?: CleanupHoldOf | null) {
    const held = new Set<string | undefined>();
    if (!item || item.isClosed || !Array.isArray(item.barcodes)) return held;
    const holdFor = holdOf || memoBarcodeHold(item);
    loadZtoPickupStatusOnce();
    item.barcodes.forEach((b) => {
        if (!b || !barcodeAbandonIsRipe(b, itemTimestamp, currentTime, holdFor(b))) return;
        const wait = ztoPalmWaitOf(pickupBarcodeKey(b.code));
        if (wait && (wait.signed || !ztoState.ztoSignedOff && wait.waited <= ZTO_ABANDON_HOLD_MAX_MS)) held.add(b.code);
        const verdict = getZtoPickupVerdict(b.code, ztoVerdictCandidate(item, b));
        if (verdict && verdict.closed === true && elapsedSince(verdict.at) <= ZTO_STATUS_TTL_MS
            && (Number(verdict.signedAt) || 0) >= barcodeSignBasis(b, item)) held.add(b.code);
    });
    return held.size && ztoAutoCloseEnabled() ? held : new Set();
}
