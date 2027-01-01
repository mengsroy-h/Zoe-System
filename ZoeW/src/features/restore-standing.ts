import { trashZtoTerminalDecision } from './zto-final-marks';
import type { DeletedParcelRow } from '../domain/parcel';

export const restoreInFlight = new Set<string | null | undefined>();
export const purgeInFlight = new Set<string | null | undefined>();

export function trashRowBusy(id: string | null | undefined) {
    return restoreInFlight.has(id) || purgeInFlight.has(id);
}

export function trashRestoreHalf(item: DeletedParcelRow | null | undefined) {
    return !!item && item.restoreBlocked !== true && !trashZtoTerminalDecision(item) && !!item.restoreClaim;
}
