import type { BackendRecoveryNote } from './backend-types';
import { renderConnectionStatus } from '../core/app-calls';
import { reportUnsavedAdjustment } from './manual-adjust';
import { reportUnsavedRate } from '../core/app-calls';
import { fieldsOf } from '../core/check';

export function noteWriteRecovery(note?: BackendRecoveryNote) {
    renderConnectionStatus();
    ((note && note.retired) || []).forEach(({ owner, ops }) => {
        if (owner === 'rate') void reportUnsavedRate(fieldsOf(ops[0]).v);
        if (owner === 'adjust') void reportUnsavedAdjustment(ops);
    });
}
