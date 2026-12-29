import { reportUnsavedRate } from '../features/exchange-rate';
import type { BackendRecoveryNote } from './backend-types';
import { renderConnectionStatus } from './connection';
import { reportUnsavedAdjustment } from './manual-adjust';

export function noteWriteRecovery(note?: BackendRecoveryNote) {
    renderConnectionStatus();
    ((note && note.retired) || []).forEach(({ owner, ops }) => {
        if (owner === 'rate') void reportUnsavedRate((ops[0] as { v?: unknown }).v);
        if (owner === 'adjust') void reportUnsavedAdjustment(ops);
    });
}
