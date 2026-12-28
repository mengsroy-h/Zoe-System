export const TRASH_REASON_META = {
    remove: { label: 'ដក', cls: 'trash-tag-remove', deducted: true },
    returned: { label: 'ត្រឡប់', cls: 'trash-tag-returned', deducted: true },
    misplaced: { label: 'ខុសទីតាំង', cls: 'trash-tag-returned', deducted: true },
    sent: { label: 'បញ្ជូនចេញ', cls: 'trash-tag-returned', deducted: true },
    pickup: { label: 'យករួច', cls: 'trash-tag-pickup', deducted: false },
    delete: { label: 'លុប', cls: 'trash-tag-delete', deducted: false }
};

export function trashReasonOf(item) {
    if (!item) return 'delete';
    if (typeof item.trashReason === 'string' && TRASH_REASON_META[item.trashReason] && item.trashReason !== 'misplaced' && item.trashReason !== 'sent') return item.trashReason;
    if (item.isFromDeletion) return item.isClosed ? 'pickup' : 'delete';
    return 'remove';
}

export function trashReasonDeducted(item) {
    return TRASH_REASON_META[trashReasonOf(item)].deducted;
}
