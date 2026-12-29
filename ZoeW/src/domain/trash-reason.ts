import type { DeletedParcelRow } from './parcel';
import { RETURNED_TRASH_RETENTION_MS, TRASH_RETENTION_MS } from './time-limits';

export const TRASH_REASON_META = {
    remove: { label: 'ដក', cls: 'trash-tag-remove', deducted: true },
    returned: { label: 'ត្រឡប់', cls: 'trash-tag-returned', deducted: true },
    misplaced: { label: 'ខុសទីតាំង', cls: 'trash-tag-returned', deducted: true },
    sent: { label: 'បញ្ជូនចេញ', cls: 'trash-tag-returned', deducted: true },
    pickup: { label: 'យករួច', cls: 'trash-tag-pickup', deducted: false },
    delete: { label: 'លុប', cls: 'trash-tag-delete', deducted: false }
};

export type TrashReason = keyof typeof TRASH_REASON_META;
type TrashReasonSource = Pick<DeletedParcelRow, 'trashReason' | 'isFromDeletion' | 'isClosed'> | null | undefined;

export function trashReasonOf(item: TrashReasonSource): TrashReason {
    if (!item) return 'delete';
    if (typeof item.trashReason === 'string' && TRASH_REASON_META[item.trashReason as TrashReason] && item.trashReason !== 'misplaced' && item.trashReason !== 'sent') return item.trashReason as TrashReason;
    if (item.isFromDeletion) return item.isClosed ? 'pickup' : 'delete';
    return 'remove';
}

export function trashReasonDeducted(item: TrashReasonSource) {
    return TRASH_REASON_META[trashReasonOf(item)].deducted;
}

export function trashRetentionMs(item: Pick<DeletedParcelRow, 'trashReason'> | null | undefined) {
    return item && item.trashReason === 'returned' ? RETURNED_TRASH_RETENTION_MS : TRASH_RETENTION_MS;
}
