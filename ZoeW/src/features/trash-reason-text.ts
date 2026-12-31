import { trashReasonOf } from '../domain/trash-reason';
import { trashItemMisplaced, trashItemSentOut } from './zto-final-marks';
import type { DeletedParcelRow } from '../domain/parcel';
import type { TrashReason } from '../domain/trash-reason';

export function trashDisplayReasonOf(item: DeletedParcelRow): TrashReason {
    const reason = trashReasonOf(item);
    if (reason !== 'returned') return reason;
    if (trashItemMisplaced(item)) return 'misplaced';
    return trashItemSentOut(item) ? 'sent' : reason;
}
