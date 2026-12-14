import { acceptServerClockOffset, resetServerClock } from '../../../../ZoeW/src/core/clock';
/**
 * Guard (list, failed before the fix) — an arrival row whose barcode ZoeW already picked up (key in the day's
 * `pickedUpBarcodes`) but which is gone from history AND trash (its «យករួច» trash copy was permanently
 * deleted with ✖️, which also releases the registry key) is classified «🆕 ថ្មី» and imported born
 * closed ➜ its COD/DOD enter the ledger a second time. The same evidence already stops a signed-only
 * row (`too-old-purged`, "ការបញ្ចូល = ហានិភ័យលុយបូកស្ទួន"); the arrival-row door does not look at it.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import { pickupBarcodeKey } from '../../../../ZoeW/src/domain/pickup';
import { classifyZtoListRows, importZtoListRows, renderZtoListSyncPreview, ztoListSignedEvidence } from '../../../../ZoeW/src/features/zto-list-sync';
import { DB_LISTENER_KEY_DAILY_PICKUP, VIEW_NOT_MEASURABLE_TEXT, dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { uiState, ztoState } from '../../../../ZoeW/src/core/state';

const NOW = Date.UTC(2026, 9, 6, 3, 0, 0);
beforeEach(() => {
    resetServerClock();
    acceptServerClockOffset(NOW - Date.now(), { epochMs: NOW, wallMs: Date.now(), monotonicMs: performance.now() }, false);
    ztoListSignedEvidence.clear();
});
afterEach(() => { resetServerClock(); ztoListSignedEvidence.clear(); });

describe('guard ៖ arrival row of a parcel already picked up whose trash copy was permanently deleted', () => {
    it('is never offered as 🆕 new (import would count its money twice)', () => {
        const CODE = 'ZTPICKED0001';
        const arrivedAt = '2026-10-03 09:00:00';
        ztoListSignedEvidence.add(pickupBarcodeKey(CODE)); // ZTO signed it (born-closed verdict)
        const pickup = { [getZoneDateKey(NOW - 2 * 86400000, 0)]: { pickedUpBarcodes: { [pickupBarcodeKey(CODE)]: '0960007345' } } };
        const groups: any = classifyZtoListRows(
            [{ barcode: CODE, phone: '0960007345', cod: 5, dod: 1, at: arrivedAt, ztoClosed: null, skip: '' }],
            [], [], [], { from: '2026-10-03', to: '2026-10-06', returned: [] }, pickup);
        // control: the same evidence on the signed-only door is honoured
        const signedOnly: any = classifyZtoListRows([], [], [],
            [{ barcode: CODE, phone: '0960007345', cod: 5, dod: 1, at: '2026-10-04 10:00:00' }], { from: '2026-10-03', to: '2026-10-06', returned: [] }, pickup);
        expect(signedOnly.fresh.map((r: any) => r.barcode), 'control: signed-only row with the same pickup key is held').toEqual([]);
        expect(groups.fresh.map((r: any) => r.barcode), 'arrival row with a pickup key but no history/trash copy').toEqual([]);
    });
});

describe('guard ៖ the pickup view the purged-pickup check reads must be fresh', () => {
    afterEach(() => { dbListenerPendingPaths.clear(); dbListenerFailedPaths.clear(); ztoState.ztoListSyncResult = null; ztoState.ztoListPreview = null; uiState.toasts = []; });
    it('a pending daily-pickup listener makes the preview unmeasurable and refuses the import', async () => {
        dbListenerPendingPaths.clear(); dbListenerFailedPaths.clear(); uiState.toasts = [];
        ztoState.ztoListSyncInFlight = false;
        ztoState.ztoListSyncResult = { rows: [{ barcode: 'ZTPICKED0002', phone: '0960007345', cod: 5, dod: 1, at: '2026-10-05 09:00:00', ztoClosed: null }],
            signedRows: [], from: '2026-10-03', to: '2026-10-06', returned: [] } as any;
        dbListenerPendingPaths.add(DB_LISTENER_KEY_DAILY_PICKUP);
        renderZtoListSyncPreview();
        const titles = JSON.stringify((ztoState.ztoListPreview as any)?.groups?.map((g: any) => g.title));
        expect(titles, 'preview titles while the pickup view is stale').toContain(VIEW_NOT_MEASURABLE_TEXT);
        await importZtoListRows();
        expect(JSON.stringify(uiState.toasts), 'import refused while the pickup view is stale').toContain('មិនអាចបញ្ចូលបានទេ');
    });
});
